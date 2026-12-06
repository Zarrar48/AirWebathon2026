using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// Synthetic demo tenant "Rose & Co Studio". Runs only when NafaFlow__DemoSeedEnabled=true and account
// credentials are supplied through configuration. Dates are relative to now (tomorrow in PKT).
public sealed class DemoSeeder(IServiceScopeFactory scopes, IOptions<NafaFlowOptions> options, TimeProvider clock,
    ILogger<DemoSeeder> logger) : IHostedService
{
    private const string BusinessName = "Rose & Co Studio";

    public async Task StartAsync(CancellationToken ct)
    {
        var settings = options.Value;
        if (!settings.DemoSeedEnabled) return;

        var seed = settings.DemoSeed;
        var errors = new ErrorBag();
        AuthService.ValidatePassword(errors, seed.OwnerPassword);
        if (string.IsNullOrWhiteSpace(seed.OwnerEmail) || errors.Any)
        {
            logger.LogWarning("Demo seed enabled but NafaFlow:DemoSeed owner credentials are missing or invalid; skipping.");
            return;
        }

        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<NafaFlowDbContext>();
            await SeedAsync(db, seed, ct);
        }
        catch (Exception ex)
        {
            logger.LogError("Demo seed failed: {Type}", ex.GetType().Name);
        }
    }

    public Task StopAsync(CancellationToken ct) => Task.CompletedTask;

    private async Task SeedAsync(NafaFlowDbContext db, DemoSeedOptions seed, CancellationToken ct)
    {
        var ownerNormalized = AuthService.Normalize(seed.OwnerEmail!);
        if (await db.Businesses.AnyAsync(b => b.Name == BusinessName, ct) || await db.Users.AnyAsync(u => u.NormalizedEmail == ownerNormalized, ct))
        {
            logger.LogInformation("Demo business already present; seed skipped.");
            return;
        }

        var now = Validate.ToUtcSeconds(clock.GetUtcNow());
        var hasher = new PasswordHasher<User>();
        var bid = Guid.CreateVersion7();
        db.Businesses.Add(new Business { Id = bid, Name = BusinessName, TimeZone = "Asia/Karachi", Currency = "PKR", CreatedAtUtc = now, UpdatedAtUtc = now });

        User NewUser(string name, string email, string password, string role)
        {
            var user = new User
            {
                Id = Guid.CreateVersion7(), BusinessId = bid, Name = name, Email = email, NormalizedEmail = AuthService.Normalize(email),
                Role = role, IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now, PasswordHash = "",
            };
            user.PasswordHash = hasher.HashPassword(user, password);
            return user;
        }
        db.Users.Add(NewUser("Rose Owner", seed.OwnerEmail!.Trim(), seed.OwnerPassword!, UserRole.Owner));
        if (!string.IsNullOrWhiteSpace(seed.StaffEmail) && seed.StaffPassword is { Length: >= Validate.PasswordMin })
            db.Users.Add(NewUser("Front Desk", seed.StaffEmail.Trim(), seed.StaffPassword, UserRole.Staff));

        var hair = new Service { Id = Guid.CreateVersion7(), BusinessId = bid, Name = "Hair Styling", DurationMinutes = 60, Price = 3000m, IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now };
        var facial = new Service { Id = Guid.CreateVersion7(), BusinessId = bid, Name = "Facial", DurationMinutes = 45, Price = 2500m, IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now };
        var ayesha = new StaffMember { Id = Guid.CreateVersion7(), BusinessId = bid, Name = "Ayesha", IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now };
        var sana = new StaffMember { Id = Guid.CreateVersion7(), BusinessId = bid, Name = "Sana", IsActive = true, CreatedAtUtc = now, UpdatedAtUtc = now };
        db.Services.AddRange(hair, facial);
        db.StaffMembers.AddRange(ayesha, sana);

        Customer NewCustomer(string name, string phone) => new()
        {
            Id = Guid.CreateVersion7(), BusinessId = bid, Name = name, Phone = phone, CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        var a = NewCustomer("Customer A (Zoya)", "+923000000001");
        var b = NewCustomer("Customer B (Mariam)", "+923000000002");
        var c = NewCustomer("Customer C (Hania)", "+923000000003");
        var d = NewCustomer("Customer D (Sara, no consent)", "+923000000004");
        db.Customers.AddRange(a, b, c, d);

        // Tomorrow 14:00 PKT slot with Ayesha; waitlist windows 13:00-17:00 PKT
        var tomorrow = now.ToOffset(SchedulingRules.BusinessOffset).Date.AddDays(1);
        DateTimeOffset Pkt(int hour) => new DateTimeOffset(tomorrow.AddHours(hour), SchedulingRules.BusinessOffset).ToUniversalTime();
        db.Appointments.Add(new Appointment
        {
            Id = Guid.CreateVersion7(), BusinessId = bid, CustomerId = a.Id, StaffId = ayesha.Id, ServiceId = hair.Id,
            StartAtUtc = Pkt(14), EndAtUtc = Pkt(15), Price = hair.Price, Status = AppointmentStatus.Confirmed,
            CreatedAtUtc = now, UpdatedAtUtc = now,
        });

        WaitlistEntry Entry(Customer customer, Guid? staff, bool consent, string priority, int ageHours) => new()
        {
            Id = Guid.CreateVersion7(), BusinessId = bid, CustomerId = customer.Id, ServiceId = hair.Id, PreferredStaffId = staff,
            AvailableFromUtc = Pkt(13), AvailableToUtc = Pkt(17), ConsentToContact = consent, Priority = priority,
            Status = WaitlistStatus.Waiting, CreatedAtUtc = now.AddHours(-ageHours), UpdatedAtUtc = now,
        };
        db.WaitlistEntries.AddRange(
            Entry(b, ayesha.Id, true, WaitlistPriority.High, 72),
            Entry(c, null, true, WaitlistPriority.Normal, 30),
            Entry(d, null, false, WaitlistPriority.High, 96));

        await db.SaveChangesAsync(ct);
        logger.LogInformation("Seeded synthetic demo business.");
    }
}
