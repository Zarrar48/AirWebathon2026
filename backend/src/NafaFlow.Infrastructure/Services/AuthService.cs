using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

public sealed class AuthService(NafaFlowDbContext db, ICurrentUserAccessor current, TimeProvider clock) : IAuthService
{
    private readonly PasswordHasher<User> _hasher = new();

    // Registration creates the business and its owner atomically (one SaveChanges = one transaction)
    public async Task<SessionDto> RegisterAsync(RegisterIn input, CancellationToken ct)
    {
        var errors = new ErrorBag();
        var businessName = Validate.Name(errors, "businessName", input.BusinessName);
        var name = Validate.Name(errors, "name", input.Name);
        var email = Validate.Email(errors, "email", input.Email, required: true);
        ValidatePassword(errors, input.Password);
        errors.ThrowIfAny();

        var normalized = Normalize(email!);
        if (await db.Users.AnyAsync(u => u.NormalizedEmail == normalized, ct))
            throw new ConflictException("An account with this email already exists.");

        var now = Validate.ToUtcSeconds(clock.GetUtcNow());
        var business = new Business
        {
            Id = Guid.CreateVersion7(), Name = businessName, TimeZone = "Asia/Karachi", Currency = "PKR",
            CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        var user = new User
        {
            Id = Guid.CreateVersion7(), BusinessId = business.Id, Name = name, Email = email!, NormalizedEmail = normalized,
            Role = UserRole.Owner, IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now, PasswordHash = "",
        };
        user.PasswordHash = _hasher.HashPassword(user, input.Password!);
        db.Businesses.Add(business);
        db.Users.Add(user);

        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (BusinessTransaction.IsUniqueViolation(ex))
        {
            throw new ConflictException("An account with this email already exists.");
        }
        return ToSession(user, business);
    }

    public async Task<SessionDto> LoginAsync(LoginIn input, CancellationToken ct)
    {
        var errors = new ErrorBag();
        if (string.IsNullOrWhiteSpace(input.Email)) errors.Add("email", "Email is required.");
        if (string.IsNullOrEmpty(input.Password)) errors.Add("password", "Password is required.");
        errors.ThrowIfAny();

        var normalized = Normalize(input.Email!.Trim());
        var user = await db.Users.FirstOrDefaultAsync(u => u.NormalizedEmail == normalized && u.IsActive, ct);
        var result = user is null
            ? PasswordVerificationResult.Failed
            : _hasher.VerifyHashedPassword(user, user.PasswordHash, input.Password!);
        if (user is null || result == PasswordVerificationResult.Failed)
            throw new UnauthorizedAppException("Invalid email or password.");

        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = _hasher.HashPassword(user, input.Password!);
            await db.SaveChangesAsync(ct);
        }

        var business = await db.Businesses.AsNoTracking().FirstAsync(b => b.Id == user.BusinessId, ct);
        return ToSession(user, business, await db.LogoVersionAsync(business.Id, ct));
    }

    public async Task<SessionDto> GetSessionAsync(CancellationToken ct)
    {
        var principal = current.Require();
        var user = await db.Users.AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == principal.UserId && u.BusinessId == principal.BusinessId && u.IsActive, ct)
            ?? throw new UnauthorizedAppException();
        var business = await db.Businesses.AsNoTracking().FirstAsync(b => b.Id == user.BusinessId, ct);
        return ToSession(user, business, await db.LogoVersionAsync(business.Id, ct));
    }

    public Task<bool> IsPrincipalValidAsync(Guid userId, Guid businessId, string role, CancellationToken ct)
        => db.Users.AsNoTracking().AnyAsync(u => u.Id == userId && u.BusinessId == businessId && u.Role == role && u.IsActive, ct);

    public static string Normalize(string email) => email.Trim().ToUpperInvariant();

    public static void ValidatePassword(ErrorBag errors, string? password, string field = "password")
    {
        if (string.IsNullOrEmpty(password)) errors.Add(field, "Password is required.");
        else if (password.Length is < Validate.PasswordMin or > Validate.PasswordMax)
            errors.Add(field, $"Password must be {Validate.PasswordMin}-{Validate.PasswordMax} characters.");
    }

    public async Task ChangePasswordAsync(ChangePasswordIn input, CancellationToken ct)
    {
        var principal = current.Require();
        var errors = new ErrorBag();
        if (string.IsNullOrEmpty(input.CurrentPassword)) errors.Add("currentPassword", "Current password is required.");
        ValidatePassword(errors, input.NewPassword, "newPassword");
        errors.ThrowIfAny();

        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == principal.UserId && u.BusinessId == principal.BusinessId && u.IsActive, ct)
            ?? throw new UnauthorizedAppException();
        // A wrong current password is a field error (400), not a 401, so the client does not treat it as a lost session
        if (_hasher.VerifyHashedPassword(user, user.PasswordHash, input.CurrentPassword!) == PasswordVerificationResult.Failed)
            throw new ValidationException("currentPassword", "Current password is incorrect.");
        if (input.NewPassword == input.CurrentPassword)
            throw new ValidationException("newPassword", "Choose a password different from the current one.");
        user.PasswordHash = _hasher.HashPassword(user, input.NewPassword!);
        user.UpdatedAtUtc = Validate.ToUtcSeconds(clock.GetUtcNow());
        await db.SaveChangesAsync(ct);
    }

    internal static SessionDto ToSession(User user, Business business, string? logoVersion = null)
        => new(new SessionUserDto(user.Id, user.Name, user.Email, user.Role),
               business.ToDto(logoVersion));
}
