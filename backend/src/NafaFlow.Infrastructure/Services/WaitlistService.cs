using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

public sealed class WaitlistRow
{
    public Guid Id { get; init; }
    public Guid CustomerId { get; init; }
    public Guid ServiceId { get; init; }
    public string CustomerName { get; init; } = "";
    public string ServiceName { get; init; } = "";
    public Guid? PreferredStaffId { get; init; }
    public string? PreferredStaffName { get; init; }
    public DateTimeOffset AvailableFromUtc { get; init; }
    public DateTimeOffset AvailableToUtc { get; init; }
    public DateTimeOffset CreatedAtUtc { get; init; }
    public bool ConsentToContact { get; init; }
    public string Priority { get; init; } = "";
    public string Status { get; init; } = "";

    public WaitlistEntryDto ToDto() => new(Id, CustomerId, ServiceId, CustomerName, ServiceName, PreferredStaffId, PreferredStaffName,
        AvailableFromUtc, AvailableToUtc, CreatedAtUtc, ConsentToContact, Priority, Status);
}

public sealed class WaitlistService(NafaFlowDbContext db, ICurrentUserAccessor current, BusinessTransaction transaction,
    RecoveryEngine engine, IRealtimeNotifier notifier) : IWaitlistService
{
    private IQueryable<WaitlistRow> Rows(Guid bid) =>
        from w in db.WaitlistEntries.AsNoTracking()
        where w.BusinessId == bid
        join c in db.Customers on w.CustomerId equals c.Id
        join sv in db.Services on w.ServiceId equals sv.Id
        select new WaitlistRow
        {
            Id = w.Id, CustomerId = w.CustomerId, ServiceId = w.ServiceId, CustomerName = c.Name, ServiceName = sv.Name,
            PreferredStaffId = w.PreferredStaffId,
            PreferredStaffName = db.StaffMembers.Where(x => x.Id == w.PreferredStaffId).Select(x => x.Name).FirstOrDefault(),
            AvailableFromUtc = w.AvailableFromUtc, AvailableToUtc = w.AvailableToUtc, CreatedAtUtc = w.CreatedAtUtc,
            ConsentToContact = w.ConsentToContact, Priority = w.Priority, Status = w.Status,
        };

    public async Task<PageResult<WaitlistEntryDto>> ListAsync(string? status, Guid? serviceId, string? q, int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        if (status is not null && !WaitlistStatus.All.Contains(status))
            throw new ValidationException("status", "Unknown waitlist status.");

        var (p, size) = Validate.Paging(page, pageSize);
        var query = Rows(bid);
        if (status is not null) query = query.Where(w => w.Status == status);
        if (serviceId is not null) query = query.Where(w => w.ServiceId == serviceId);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            query = query.Where(w => w.CustomerName.Contains(term) || w.ServiceName.Contains(term));
        }
        var total = await query.CountAsync(ct);
        var rows = await query.OrderBy(w => w.CreatedAtUtc).ThenBy(w => w.Id).Skip((p - 1) * size).Take(size).ToListAsync(ct);
        return new PageResult<WaitlistEntryDto>(rows.Select(r => r.ToDto()).ToList(), total, p, size);
    }

    public async Task<WaitlistEntryDto> CreateAsync(WaitlistIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var v = ValidateInput(input);
        await EnsureReferencesAsync(bid, v, requireActiveCustomer: true, ct);

        var now = engine.Now();
        var entity = new WaitlistEntry
        {
            Id = Guid.CreateVersion7(), BusinessId = bid, CustomerId = v.CustomerId, ServiceId = v.ServiceId,
            PreferredStaffId = v.PreferredStaffId, AvailableFromUtc = v.From, AvailableToUtc = v.To,
            ConsentToContact = v.Consent, Priority = v.Priority, Status = WaitlistStatus.Waiting, CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        db.WaitlistEntries.Add(entity);
        await db.SaveChangesAsync(ct);
        await notifier.NotifyChangedAsync(bid, RealtimeTopics.Waitlist, CancellationToken.None);
        return await GetAsync(bid, entity.Id, ct);
    }

    // PUT: complete replace of editable fields, waiting entries without a pending offer only
    public async Task<WaitlistEntryDto> UpdateAsync(Guid id, WaitlistIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var v = ValidateInput(input);

        await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);
            var entity = await db.WaitlistEntries.FirstOrDefaultAsync(w => w.Id == id && w.BusinessId == bid, ct)
                ?? throw new NotFoundException("Waitlist entry not found.");
            if (entity.Status != WaitlistStatus.Waiting)
                throw new ConflictException("Only waiting entries can be edited.");
            if (await db.RecoveryOffers.AnyAsync(o => o.WaitlistEntryId == id && o.Status == OfferStatus.Pending, ct))
                throw new ConflictException("This entry has a pending offer and cannot be edited.");
            await EnsureReferencesAsync(bid, v, requireActiveCustomer: entity.CustomerId != v.CustomerId, ct);

            entity.CustomerId = v.CustomerId; entity.ServiceId = v.ServiceId; entity.PreferredStaffId = v.PreferredStaffId;
            entity.AvailableFromUtc = v.From; entity.AvailableToUtc = v.To; entity.ConsentToContact = v.Consent;
            entity.Priority = v.Priority; entity.UpdatedAtUtc = now;
            await db.SaveChangesAsync(ct);
            return true;
        }, ct, RealtimeTopics.Waitlist);
        return await GetAsync(bid, id, ct);
    }

    // Withdraw revokes any pending offer and reopens its case
    public async Task<WaitlistEntryDto> WithdrawAsync(Guid id, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);
            var entity = await db.WaitlistEntries.FirstOrDefaultAsync(w => w.Id == id && w.BusinessId == bid, ct)
                ?? throw new NotFoundException("Waitlist entry not found.");
            if (entity.Status == WaitlistStatus.Withdrawn) return true;
            if (entity.Status == WaitlistStatus.Booked) throw new ConflictException("A booked entry cannot be withdrawn.");

            entity.Status = WaitlistStatus.Withdrawn;
            entity.UpdatedAtUtc = now;
            await engine.RevokeOffersAsync(bid, id, null, null, null, now, ct);
            await db.SaveChangesAsync(ct);
            return true;
        }, ct, RealtimeTopics.Waitlist);
        return await GetAsync(bid, id, ct);
    }

    private async Task<WaitlistEntryDto> GetAsync(Guid bid, Guid id, CancellationToken ct)
        => (await Rows(bid).Where(w => w.Id == id).FirstOrDefaultAsync(ct))?.ToDto() ?? throw new NotFoundException("Waitlist entry not found.");

    private sealed record Valid(Guid CustomerId, Guid ServiceId, Guid? PreferredStaffId, DateTimeOffset From, DateTimeOffset To, bool Consent, string Priority);

    private Valid ValidateInput(WaitlistIn input)
    {
        var errors = new ErrorBag();
        var customerId = Application.Validate.Required(errors, "customerId", input.CustomerId);
        var serviceId = Application.Validate.Required(errors, "serviceId", input.ServiceId);
        var fromRaw = Application.Validate.Required(errors, "availableFromUtc", input.AvailableFromUtc);
        var toRaw = Application.Validate.Required(errors, "availableToUtc", input.AvailableToUtc);
        var consent = Application.Validate.Required(errors, "consentToContact", input.ConsentToContact);
        var priority = input.Priority ?? WaitlistPriority.Normal;
        if (!WaitlistPriority.All.Contains(priority)) errors.Add("priority", "Must be normal or high.");

        var from = Application.Validate.ToUtcSeconds(fromRaw);
        var to = Application.Validate.ToUtcSeconds(toRaw);
        if (input.AvailableFromUtc is not null && input.AvailableToUtc is not null)
        {
            if (to <= from) errors.Add("availableToUtc", "The availability window must end after it starts.");
            else if (to <= engine.Now()) errors.Add("availableToUtc", "The availability window must end in the future.");
        }
        errors.ThrowIfAny();
        return new Valid(customerId, serviceId, input.PreferredStaffId, from, to, consent, priority);
    }

    // Tenant-scoped reference checks (404 when outside the tenant), active service and staff
    private async Task EnsureReferencesAsync(Guid bid, Valid v, bool requireActiveCustomer, CancellationToken ct)
    {
        var customerActive = await db.Customers.AsNoTracking().Where(c => c.Id == v.CustomerId && c.BusinessId == bid)
            .Select(c => (bool?)c.IsActive).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Customer not found.");
        if (requireActiveCustomer && !customerActive) throw new ValidationException("customerId", "This customer is inactive.");
        var service = await db.Services.AsNoTracking().FirstOrDefaultAsync(s => s.Id == v.ServiceId && s.BusinessId == bid, ct)
            ?? throw new NotFoundException("Service not found.");
        if (!service.IsActive) throw new ValidationException("serviceId", "This service is inactive.");

        if (v.PreferredStaffId is { } staffId)
        {
            var staff = await db.StaffMembers.AsNoTracking().FirstOrDefaultAsync(s => s.Id == staffId && s.BusinessId == bid, ct)
                ?? throw new NotFoundException("Staff member not found.");
            if (!staff.IsActive) throw new ValidationException("preferredStaffId", "This staff member is inactive.");
        }
    }
}
