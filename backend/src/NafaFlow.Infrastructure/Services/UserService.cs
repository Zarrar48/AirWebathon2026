using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// Login accounts of one business, managed by its owner (the admin). Every write runs under the tenant lock and re-checks, inside the
// lock, that the acting user is still an active owner (a concurrent demotion must not let a stale session finish a change).
// Nobody can change their own role or deactivate themselves, so a business always keeps at least one active owner.
// Sessions are revalidated on every request (IAuthService.IsPrincipalValidAsync), so a deactivation or role change applies at once.
public sealed class UserService(NafaFlowDbContext db, ICurrentUserAccessor current, TimeProvider clock, BusinessTransaction transaction) : IUserService
{
    private readonly PasswordHasher<User> _hasher = new();

    public async Task<PageResult<UserDto>> ListAsync(string? q, string? role, bool? active, int? page, int? pageSize, CancellationToken ct)
    {
        var actor = current.Require();
        actor.RequireOwner();
        var errors = new ErrorBag();
        var roleFilter = string.IsNullOrWhiteSpace(role) ? null : ParseRole(errors, "role", role, required: false);
        errors.ThrowIfAny();
        var (p, size) = Validate.Paging(page, pageSize);

        var userId = actor.UserId;
        var query = db.Users.AsNoTracking().Where(u => u.BusinessId == actor.BusinessId);
        if (!string.IsNullOrWhiteSpace(q)) { var term = q.Trim(); query = query.Where(u => u.Name.Contains(term) || u.Email.Contains(term)); }
        if (roleFilter is not null) query = query.Where(u => u.Role == roleFilter);
        if (active is not null) query = query.Where(u => u.IsActive == active);

        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(u => u.Name).ThenBy(u => u.Id).Skip((p - 1) * size).Take(size)
            .Select(u => new UserDto(u.Id, u.Name, u.Email, u.Role, u.IsActive, u.CreatedAtUtc, u.Id == userId)).ToListAsync(ct);
        return new PageResult<UserDto>(items, total, p, size);
    }

    public async Task<UserDto> CreateAsync(UserIn input, CancellationToken ct)
    {
        var actor = current.Require();
        actor.RequireOwner();
        var errors = new ErrorBag();
        var name = Validate.Name(errors, "name", input.Name);
        var email = Validate.Email(errors, "email", input.Email, required: true);
        var role = ParseRole(errors, "role", input.Role, required: true);
        AuthService.ValidatePassword(errors, input.Password);
        errors.ThrowIfAny();
        var normalized = AuthService.Normalize(email!);

        try
        {
            return await transaction.RunAsync(actor.BusinessId, async _ =>
            {
                await EnsureActorStillOwnerAsync(actor, ct);
                if (await db.Users.AnyAsync(u => u.NormalizedEmail == normalized, ct))
                    throw new ConflictException("An account with this email already exists.");
                var now = Validate.ToUtcSeconds(clock.GetUtcNow());
                var user = new User
                {
                    Id = Guid.CreateVersion7(), BusinessId = actor.BusinessId, Name = name, Email = email!, NormalizedEmail = normalized,
                    Role = role!, IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now, PasswordHash = "",
                };
                user.PasswordHash = _hasher.HashPassword(user, input.Password!);
                db.Users.Add(user);
                await db.SaveChangesAsync(ct);
                return ToDto(user, actor.UserId);
            }, ct);
        }
        catch (DbUpdateException ex) when (BusinessTransaction.IsUniqueViolation(ex))
        {
            // The same email registered in another business at the same instant
            throw new ConflictException("An account with this email already exists.");
        }
    }

    public async Task<UserDto> UpdateAsync(Guid id, UserUpdateIn input, CancellationToken ct)
    {
        var actor = current.Require();
        actor.RequireOwner();
        var errors = new ErrorBag();
        var name = input.Name is null ? null : Validate.Name(errors, "name", input.Name);
        var role = input.Role is null ? null : ParseRole(errors, "role", input.Role, required: false);
        if (input.Name is null && input.Role is null && input.IsActive is null) errors.Add("name", "Provide a name, role or status to change.");
        errors.ThrowIfAny();

        return await transaction.RunAsync(actor.BusinessId, async _ =>
        {
            await EnsureActorStillOwnerAsync(actor, ct);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id && u.BusinessId == actor.BusinessId, ct)
                ?? throw new NotFoundException("User not found.");
            var roleChange = role is not null && role != user.Role;
            var statusChange = input.IsActive is not null && input.IsActive != user.IsActive;
            if (user.Id == actor.UserId && (roleChange || statusChange))
                throw new ConflictException("You cannot change your own role or deactivate your own account. Ask another owner to do it.");

            if (name is not null) user.Name = name;
            if (role is not null) user.Role = role;
            if (input.IsActive is not null) user.IsActive = input.IsActive.Value;
            user.UpdatedAtUtc = Validate.ToUtcSeconds(clock.GetUtcNow());
            await db.SaveChangesAsync(ct);
            return ToDto(user, actor.UserId);
        }, ct);
    }

    public async Task SetPasswordAsync(Guid id, PasswordIn input, CancellationToken ct)
    {
        var actor = current.Require();
        actor.RequireOwner();
        var errors = new ErrorBag();
        AuthService.ValidatePassword(errors, input.Password);
        errors.ThrowIfAny();

        await transaction.RunAsync(actor.BusinessId, async _ =>
        {
            await EnsureActorStillOwnerAsync(actor, ct);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id && u.BusinessId == actor.BusinessId, ct)
                ?? throw new NotFoundException("User not found.");
            if (user.Id == actor.UserId)
                throw new ConflictException("Use change password for your own account.");
            user.PasswordHash = _hasher.HashPassword(user, input.Password!);
            user.UpdatedAtUtc = Validate.ToUtcSeconds(clock.GetUtcNow());
            await db.SaveChangesAsync(ct);
            return true;
        }, ct);
    }

    private async Task EnsureActorStillOwnerAsync(ICurrentUser actor, CancellationToken ct)
    {
        if (!await db.Users.AsNoTracking().AnyAsync(u => u.Id == actor.UserId && u.BusinessId == actor.BusinessId && u.Role == UserRole.Owner && u.IsActive, ct))
            throw new ForbiddenException("Only an active business owner can manage users.");
    }

    private static string? ParseRole(ErrorBag errors, string field, string? value, bool required)
    {
        var v = value?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(v))
        {
            if (required) errors.Add(field, "Role is required.");
            return null;
        }
        if (!UserRole.All.Contains(v)) { errors.Add(field, "Role must be owner, manager or staff."); return null; }
        return v;
    }

    private static UserDto ToDto(User u, Guid currentUserId) => new(u.Id, u.Name, u.Email, u.Role, u.IsActive, u.CreatedAtUtc, u.Id == currentUserId);
}
