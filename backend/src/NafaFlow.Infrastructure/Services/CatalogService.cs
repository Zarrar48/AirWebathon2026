using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

public sealed class BusinessService(NafaFlowDbContext db, ICurrentUserAccessor current, TimeProvider clock, IRealtimeNotifier notifier) : IBusinessService
{
    public async Task<BusinessDto> GetAsync(CancellationToken ct)
    {
        var principal = current.Require();
        var b = await db.Businesses.AsNoTracking().FirstOrDefaultAsync(x => x.Id == principal.BusinessId, ct)
            ?? throw new NotFoundException("Business not found.");
        return b.ToDto(await db.LogoVersionAsync(b.Id, ct));
    }

    public async Task<BusinessDto> UpdateAsync(BusinessIn input, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireOwner();
        var errors = new ErrorBag();
        var name = Validate.Name(errors, "name", input.Name);
        errors.ThrowIfAny();

        var b = await db.Businesses.FirstOrDefaultAsync(x => x.Id == principal.BusinessId, ct)
            ?? throw new NotFoundException("Business not found.");
        b.Name = name;
        b.UpdatedAtUtc = Validate.ToUtcSeconds(clock.GetUtcNow());
        await db.SaveChangesAsync(ct);
        await notifier.NotifyChangedAsync(principal.BusinessId, RealtimeTopics.CatalogCreated, CancellationToken.None);
        return b.ToDto(await db.LogoVersionAsync(b.Id, ct));
    }

    // Owner-only. New bookings must fit the window; existing appointments are never moved or cancelled by a change.
    public async Task<BusinessDto> UpdateWorkingHoursAsync(WorkingHoursIn input, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireOwner();
        var errors = new ErrorBag();
        int open = 0, close = 0;
        if (string.IsNullOrWhiteSpace(input.Start)) errors.Add("start", "Start is required (HH:mm).");
        else if (!SchedulingRules.TryParseClock(input.Start, out open) || open >= 24 * 60) errors.Add("start", "Start must be a time like 09:00.");
        else if (open % SchedulingRules.WindowStepMinutes != 0) errors.Add("start", "Start must be on a quarter hour (00, 15, 30 or 45).");
        if (string.IsNullOrWhiteSpace(input.End)) errors.Add("end", "End is required (HH:mm).");
        else if (!SchedulingRules.TryParseClock(input.End, out close)) errors.Add("end", "End must be a time like 21:00 (24:00 means midnight).");
        else if (close % SchedulingRules.WindowStepMinutes != 0) errors.Add("end", "End must be on a quarter hour (00, 15, 30 or 45).");
        if (!errors.Any && close - open < SchedulingRules.MinWindowMinutes) errors.Add("end", "Working hours must cover at least one hour, and the end must be after the start.");
        errors.ThrowIfAny();

        var b = await db.Businesses.FirstOrDefaultAsync(x => x.Id == principal.BusinessId, ct)
            ?? throw new NotFoundException("Business not found.");
        if (b.WorkStartMinute != open || b.WorkEndMinute != close)
        {
            b.WorkStartMinute = (short)open;
            b.WorkEndMinute = (short)close;
            b.UpdatedAtUtc = Validate.ToUtcSeconds(clock.GetUtcNow());
            await db.SaveChangesAsync(ct);
            await notifier.NotifyChangedAsync(principal.BusinessId, RealtimeTopics.CatalogCreated, CancellationToken.None);
        }
        return b.ToDto(await db.LogoVersionAsync(b.Id, ct));
    }
}

// (working hours are part of BusinessService above)
// Services and staff. Archiving (IsActive=false) is blocked by future confirmed work and revokes affected offers.
public sealed class CatalogService(NafaFlowDbContext db, ICurrentUserAccessor current, BusinessTransaction transaction,
    RecoveryEngine engine, TimeProvider clock, IRealtimeNotifier notifier) : ICatalogService
{
    public async Task<PageResult<ServiceDto>> ListServicesAsync(string? q, bool? active, int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var (p, size) = Validate.Paging(page, pageSize);
        var query = db.Services.AsNoTracking().Where(s => s.BusinessId == bid);
        if (!string.IsNullOrWhiteSpace(q)) { var term = q.Trim(); query = query.Where(s => s.Name.Contains(term)); }
        if (active is not null) query = query.Where(s => s.IsActive == active);

        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(s => s.Name).ThenBy(s => s.Id).Skip((p - 1) * size).Take(size)
            .Select(s => new ServiceDto(s.Id, s.Name, s.DurationMinutes, s.Price, s.IsActive)).ToListAsync(ct);
        return new PageResult<ServiceDto>(items, total, p, size);
    }

    public async Task<ServiceDto> CreateServiceAsync(ServiceIn input, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireManager();
        var (name, duration, price, isActive) = ValidateService(input);
        var now = Validate.ToUtcSeconds(clock.GetUtcNow());
        var entity = new Service
        {
            Id = Guid.CreateVersion7(), BusinessId = principal.BusinessId, Name = name, DurationMinutes = duration,
            Price = price, IsActive = isActive, CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        db.Services.Add(entity);
        await db.SaveChangesAsync(ct);
        await notifier.NotifyChangedAsync(principal.BusinessId, RealtimeTopics.CatalogCreated, CancellationToken.None);
        return ToDto(entity);
    }

    public async Task<ServiceDto> UpdateServiceAsync(Guid id, ServiceIn input, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireManager();
        var (name, duration, price, isActive) = ValidateService(input);

        return await transaction.RunAsync(principal.BusinessId, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(principal.BusinessId, ct);
            var entity = await db.Services.FirstOrDefaultAsync(s => s.Id == id && s.BusinessId == principal.BusinessId, ct)
                ?? throw new NotFoundException("Service not found.");

            if (entity.IsActive && !isActive)
            {
                var hasFuture = await db.Appointments.AnyAsync(a => a.BusinessId == principal.BusinessId && a.ServiceId == id
                    && a.Status == AppointmentStatus.Confirmed && a.StartAtUtc > now, ct);
                if (hasFuture) throw new ConflictException("This service has future confirmed appointments and cannot be archived.");
                await engine.RevokeOffersAsync(principal.BusinessId, null, null, id, null, now, ct);
            }
            entity.Name = name; entity.DurationMinutes = duration; entity.Price = price; entity.IsActive = isActive;
            entity.UpdatedAtUtc = now;
            await db.SaveChangesAsync(ct);
            return ToDto(entity);
        }, ct, RealtimeTopics.CatalogUpdated);
    }

    public async Task<PageResult<StaffDto>> ListStaffAsync(string? q, bool? active, int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var (p, size) = Validate.Paging(page, pageSize);
        var query = db.StaffMembers.AsNoTracking().Where(s => s.BusinessId == bid);
        if (!string.IsNullOrWhiteSpace(q)) { var term = q.Trim(); query = query.Where(s => s.Name.Contains(term)); }
        if (active is not null) query = query.Where(s => s.IsActive == active);

        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(s => s.Name).ThenBy(s => s.Id).Skip((p - 1) * size).Take(size)
            .Select(s => new StaffDto(s.Id, s.Name, s.IsActive)).ToListAsync(ct);
        return new PageResult<StaffDto>(items, total, p, size);
    }

    public async Task<StaffDto> CreateStaffAsync(StaffIn input, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireManager();
        var (name, isActive) = ValidateStaff(input);
        var now = Validate.ToUtcSeconds(clock.GetUtcNow());
        var entity = new StaffMember
        {
            Id = Guid.CreateVersion7(), BusinessId = principal.BusinessId, Name = name, IsActive = isActive,
            CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        db.StaffMembers.Add(entity);
        await db.SaveChangesAsync(ct);
        await notifier.NotifyChangedAsync(principal.BusinessId, RealtimeTopics.CatalogCreated, CancellationToken.None);
        return new StaffDto(entity.Id, entity.Name, entity.IsActive);
    }

    public async Task<StaffDto> UpdateStaffAsync(Guid id, StaffIn input, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireManager();
        var (name, isActive) = ValidateStaff(input);

        return await transaction.RunAsync(principal.BusinessId, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(principal.BusinessId, ct);
            var entity = await db.StaffMembers.FirstOrDefaultAsync(s => s.Id == id && s.BusinessId == principal.BusinessId, ct)
                ?? throw new NotFoundException("Staff member not found.");

            if (entity.IsActive && !isActive)
            {
                var hasFuture = await db.Appointments.AnyAsync(a => a.BusinessId == principal.BusinessId && a.StaffId == id
                    && a.Status == AppointmentStatus.Confirmed && a.StartAtUtc > now, ct);
                if (hasFuture) throw new ConflictException("This staff member has future confirmed appointments and cannot be archived.");
                await engine.RevokeOffersAsync(principal.BusinessId, null, id, null, null, now, ct);
            }
            entity.Name = name; entity.IsActive = isActive; entity.UpdatedAtUtc = now;
            await db.SaveChangesAsync(ct);
            return new StaffDto(entity.Id, entity.Name, entity.IsActive);
        }, ct, RealtimeTopics.CatalogUpdated);
    }

    private static (string Name, int Duration, decimal Price, bool IsActive) ValidateService(ServiceIn input)
    {
        var errors = new ErrorBag();
        var name = Validate.Name(errors, "name", input.Name);
        var duration = Validate.Required(errors, "durationMinutes", input.DurationMinutes);
        var price = Validate.Required(errors, "price", input.Price);
        var isActive = Validate.Required(errors, "isActive", input.IsActive);
        if (input.DurationMinutes is { } d && d is < 15 or > 240) errors.Add("durationMinutes", "Must be 15-240 minutes.");
        if (input.Price is { } p && (p < 0.01m || p > 1_000_000m)) errors.Add("price", "Must be between 0.01 and 1,000,000.");
        errors.ThrowIfAny();
        return (name, duration, decimal.Round(price, 2), isActive);
    }

    private static (string Name, bool IsActive) ValidateStaff(StaffIn input)
    {
        var errors = new ErrorBag();
        var name = Validate.Name(errors, "name", input.Name);
        var isActive = Validate.Required(errors, "isActive", input.IsActive);
        errors.ThrowIfAny();
        return (name, isActive);
    }

    private static ServiceDto ToDto(Service s) => new(s.Id, s.Name, s.DurationMinutes, s.Price, s.IsActive);
}

public sealed class CustomerService(NafaFlowDbContext db, ICurrentUserAccessor current, TimeProvider clock, BusinessTransaction transaction, IRealtimeNotifier notifier) : ICustomerService
{
    public async Task<PageResult<CustomerDto>> ListAsync(string? q, bool? active, int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var (p, size) = Validate.Paging(page, pageSize);
        var query = db.Customers.AsNoTracking().Where(c => c.BusinessId == bid);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            query = query.Where(c => c.Name.Contains(term) || (c.Email != null && c.Email.Contains(term)) || (c.Phone != null && c.Phone.Contains(term)));
        }
        if (active is not null) query = query.Where(c => c.IsActive == active);
        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(c => c.Name).ThenBy(c => c.Id).Skip((p - 1) * size).Take(size)
            .Select(c => new CustomerDto(c.Id, c.Name, c.Email, c.Phone, c.IsActive)).ToListAsync(ct);
        return new PageResult<CustomerDto>(items, total, p, size);
    }

    public async Task<CustomerDto> CreateAsync(CustomerIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var (name, email, phone) = ValidateCustomer(input);
        var now = Validate.ToUtcSeconds(clock.GetUtcNow());
        var entity = new Customer
        {
            Id = Guid.CreateVersion7(), BusinessId = bid, Name = name, Email = email, Phone = phone, IsActive = input.IsActive ?? true,
            CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        db.Customers.Add(entity);
        await db.SaveChangesAsync(ct);
        await notifier.NotifyChangedAsync(bid, RealtimeTopics.CustomerCreated, CancellationToken.None);
        return new CustomerDto(entity.Id, entity.Name, entity.Email, entity.Phone, entity.IsActive);
    }

    public async Task<CustomerDto> UpdateAsync(Guid id, CustomerIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var (name, email, phone) = ValidateCustomer(input);
        // Under the tenant lock so a booking cannot slip in between the upcoming-appointment check and the deactivation
        return await transaction.RunAsync(bid, async _ =>
        {
            var entity = await db.Customers.FirstOrDefaultAsync(c => c.Id == id && c.BusinessId == bid, ct)
                ?? throw new NotFoundException("Customer not found.");
            var now = Validate.ToUtcSeconds(clock.GetUtcNow());
            var isActive = input.IsActive ?? entity.IsActive;   // omitted keeps the current status
            if (entity.IsActive && !isActive
                && await db.Appointments.AnyAsync(a => a.BusinessId == bid && a.CustomerId == id
                    && a.Status == AppointmentStatus.Confirmed && a.StartAtUtc > now, ct))
                throw new ConflictException("This customer has upcoming appointments. Cancel them before deactivating the customer.");
            entity.Name = name; entity.Email = email; entity.Phone = phone; entity.IsActive = isActive;
            entity.UpdatedAtUtc = now;
            await db.SaveChangesAsync(ct);
            return new CustomerDto(entity.Id, entity.Name, entity.Email, entity.Phone, entity.IsActive);
        }, ct, RealtimeTopics.CustomerUpdated);
    }

    private static (string Name, string? Email, string? Phone) ValidateCustomer(CustomerIn input)
    {
        var errors = new ErrorBag();
        var name = Validate.Name(errors, "name", input.Name);
        var email = Validate.Email(errors, "email", input.Email);
        var phone = Validate.Phone(errors, "phone", input.Phone);
        if (!errors.Any && email is null && phone is null) errors.Add("phone", "Provide a phone number or an email address.");
        errors.ThrowIfAny();
        return (name, email, phone);
    }
}
