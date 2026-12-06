using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

public sealed class AppointmentRow
{
    public Guid Id { get; init; }
    public Guid CustomerId { get; init; }
    public Guid StaffId { get; init; }
    public Guid ServiceId { get; init; }
    public string CustomerName { get; init; } = "";
    public string StaffName { get; init; } = "";
    public string ServiceName { get; init; } = "";
    public string? CustomerEmail { get; init; }
    public string? CustomerPhone { get; init; }
    public DateTimeOffset StartAtUtc { get; init; }
    public DateTimeOffset EndAtUtc { get; init; }
    public decimal Price { get; init; }
    public string Status { get; init; } = "";
    public string? Notes { get; init; }
    public string? CancelReason { get; init; }
    public DateTimeOffset? CancelledAtUtc { get; init; }
    public Guid? RecoveryCaseId { get; init; }

    public AppointmentDto ToDto() => new(Id, CustomerId, StaffId, ServiceId, CustomerName, StaffName, ServiceName,
        StartAtUtc, EndAtUtc, Price, Status, Notes, CancelReason, CancelledAtUtc, RecoveryCaseId);
}

public sealed class AppointmentService(NafaFlowDbContext db, ICurrentUserAccessor current, BusinessTransaction transaction,
    RecoveryEngine engine) : IAppointmentService
{
    private IQueryable<AppointmentRow> Rows(Guid bid) =>
        from a in db.Appointments.AsNoTracking()
        where a.BusinessId == bid
        join c in db.Customers on a.CustomerId equals c.Id
        join s in db.StaffMembers on a.StaffId equals s.Id
        join sv in db.Services on a.ServiceId equals sv.Id
        select new AppointmentRow
        {
            Id = a.Id, CustomerId = a.CustomerId, StaffId = a.StaffId, ServiceId = a.ServiceId,
            CustomerName = c.Name, StaffName = s.Name, ServiceName = sv.Name, CustomerEmail = c.Email, CustomerPhone = c.Phone,
            StartAtUtc = a.StartAtUtc, EndAtUtc = a.EndAtUtc, Price = a.Price, Status = a.Status, Notes = a.Notes,
            CancelReason = a.CancelReason, CancelledAtUtc = a.CancelledAtUtc, RecoveryCaseId = a.RecoveryCaseId,
        };

    public async Task<PageResult<AppointmentDto>> ListAsync(DateTimeOffset? fromUtc, DateTimeOffset? toUtc, Guid? staffId,
        string? status, string? q, int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var errors = new ErrorBag();
        Validate.DateRange(errors, fromUtc, toUtc, required: false);
        if (status is not null && !AppointmentStatus.All.Contains(status)) errors.Add("status", "Unknown appointment status.");
        errors.ThrowIfAny();

        var (p, size) = Validate.Paging(page, pageSize);
        var query = Rows(bid);
        if (fromUtc is { } from) { var f = from.ToUniversalTime(); query = query.Where(a => a.StartAtUtc >= f); }
        if (toUtc is { } to) { var t = to.ToUniversalTime(); query = query.Where(a => a.StartAtUtc < t); }
        if (staffId is not null) query = query.Where(a => a.StaffId == staffId);
        if (status is not null) query = query.Where(a => a.Status == status);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            query = query.Where(a => a.CustomerName.Contains(term) || a.ServiceName.Contains(term) || a.StaffName.Contains(term)
                || (a.CustomerEmail != null && a.CustomerEmail.Contains(term)) || (a.CustomerPhone != null && a.CustomerPhone.Contains(term)));
        }

        var total = await query.CountAsync(ct);
        var rows = await query.OrderBy(a => a.StartAtUtc).ThenBy(a => a.Id).Skip((p - 1) * size).Take(size).ToListAsync(ct);
        return new PageResult<AppointmentDto>(rows.Select(r => r.ToDto()).ToList(), total, p, size);
    }

    public async Task<AppointmentDto> GetAsync(Guid id, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var row = await Rows(bid).Where(a => a.Id == id).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Appointment not found.");
        return row.ToDto();
    }

    public async Task<AppointmentDto> CreateAsync(AppointmentIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;

        // Validation
        var errors = new ErrorBag();
        var customerId = Validate.Required(errors, "customerId", input.CustomerId);
        var staffId = Validate.Required(errors, "staffId", input.StaffId);
        var serviceId = Validate.Required(errors, "serviceId", input.ServiceId);
        var startRaw = Validate.Required(errors, "startAtUtc", input.StartAtUtc);
        var notes = Validate.Notes(errors, "notes", input.Notes);
        errors.ThrowIfAny();
        var start = Validate.ToUtcSeconds(startRaw);

        var newId = await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);

            var customer = await db.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == customerId && c.BusinessId == bid, ct)
                ?? throw new NotFoundException("Customer not found.");
            var staff = await db.StaffMembers.AsNoTracking().FirstOrDefaultAsync(s => s.Id == staffId && s.BusinessId == bid, ct)
                ?? throw new NotFoundException("Staff member not found.");
            var service = await db.Services.AsNoTracking().FirstOrDefaultAsync(s => s.Id == serviceId && s.BusinessId == bid, ct)
                ?? throw new NotFoundException("Service not found.");

            var rules = new ErrorBag();
            if (!staff.IsActive) rules.Add("staffId", "This staff member is inactive.");
            if (!service.IsActive) rules.Add("serviceId", "This service is inactive.");
            var end = start.AddMinutes(service.DurationMinutes);
            if (start <= now) rules.Add("startAtUtc", "Appointments must start in the future.");
            else if (!SchedulingRules.IsWithinWorkingHours(start, end))
                rules.Add("startAtUtc", "Appointments must fall within working hours 09:00-21:00 PKT.");
            rules.ThrowIfAny();

            // Overlap predicate: existing.Start < newEnd && existing.End > newStart (half-open intervals)
            if (await engine.StaffBusyAsync(bid, staffId, start, end, ct))
                throw new ConflictException("This staff member already has an appointment during that time.");
            if (await engine.CustomerBusyAsync(bid, customerId, start, end, ct))
                throw new ConflictException("This customer already has an appointment during that time.");

            var entity = new Appointment
            {
                Id = Guid.CreateVersion7(), BusinessId = bid, CustomerId = customer.Id, StaffId = staff.Id, ServiceId = service.Id,
                StartAtUtc = start, EndAtUtc = end, Price = service.Price, Status = AppointmentStatus.Confirmed,
                Notes = notes, CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            db.Appointments.Add(entity);

            // Manual fill: open cases whose slot this booking now occupies can no longer be recovered
            await engine.CloseCasesOverlappingAsync(bid, staff.Id, start, end, null, "The slot was filled by another booking.", ct);
            await db.SaveChangesAsync(ct);
            return entity.Id;
        }, ct, RealtimeTopics.Schedule);

        return await GetAsync(newId, ct);
    }

    public async Task<CancelResult> CancelAsync(Guid id, CancelIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var errors = new ErrorBag();
        var reason = Validate.RequiredReason(errors, "reason", input.Reason);
        errors.ThrowIfAny();

        var caseId = await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);
            var appt = await db.Appointments.FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == bid, ct)
                ?? throw new NotFoundException("Appointment not found.");

            // Idempotent: repeating a cancellation returns the existing case
            if (appt.Status == AppointmentStatus.Cancelled)
            {
                var existing = await db.RecoveryCases.AsNoTracking()
                    .Where(c => c.OriginalAppointmentId == id && c.BusinessId == bid).Select(c => (Guid?)c.Id).FirstOrDefaultAsync(ct);
                if (existing is { } existingId) return existingId;
            }
            else if (appt.Status != AppointmentStatus.Confirmed)
                throw new ConflictException("Only confirmed appointments can be cancelled.");

            appt.Status = AppointmentStatus.Cancelled;
            appt.CancelReason = reason;
            appt.CancelledAtUtc = now;
            appt.UpdatedAtUtc = now;

            // Cancelled replacement: the case it recovered is no longer recovered
            if (appt.RecoveryCaseId is { } priorId)
            {
                var prior = await db.RecoveryCases.FirstOrDefaultAsync(c => c.Id == priorId && c.BusinessId == bid, ct);
                if (prior is { Status: CaseStatus.Recovered })
                    await engine.CloseCaseAsync(prior, CaseStatus.Closed, CloseReasonCode.ReplacementCancelled,
                        "The replacement appointment was cancelled.", now, ct);
            }

            // Recovery case for this cancellation: open while the slot is still in the future
            var future = appt.StartAtUtc > now;
            var recoveryCase = new RecoveryCase
            {
                Id = Guid.CreateVersion7(), BusinessId = bid, OriginalAppointmentId = appt.Id,
                Status = future ? CaseStatus.Open : CaseStatus.Expired,
                ClosedAtUtc = future ? null : now,
                CloseReason = future ? null : "Cancelled after the slot start time.",
                CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            db.RecoveryCases.Add(recoveryCase);
            await db.SaveChangesAsync(ct);
            return recoveryCase.Id;
        }, ct, RealtimeTopics.Schedule);

        return new CancelResult(await GetAsync(id, ct), await engine.GetCaseDtoAsync(bid, caseId, ct));
    }

    public Task<AppointmentDto> CompleteAsync(Guid id, CancellationToken ct) => FinishAsync(id, AppointmentStatus.Completed, ct);

    public Task<AppointmentDto> NoShowAsync(Guid id, CancellationToken ct) => FinishAsync(id, AppointmentStatus.NoShow, ct);

    // Complete / no-show: only a confirmed appointment whose start has passed
    private async Task<AppointmentDto> FinishAsync(Guid id, string target, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            var appt = await db.Appointments.FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == bid, ct)
                ?? throw new NotFoundException("Appointment not found.");
            if (appt.Status == target) return true;
            if (appt.Status != AppointmentStatus.Confirmed)
                throw new ConflictException("Only confirmed appointments can be completed or marked no-show.");
            if (appt.StartAtUtc > now)
                throw new ConflictException("The appointment has not started yet.");

            appt.Status = target;
            appt.UpdatedAtUtc = now;

            // A no-show replacement means the recovery did not pay off
            if (target == AppointmentStatus.NoShow && appt.RecoveryCaseId is { } caseId)
            {
                var prior = await db.RecoveryCases.FirstOrDefaultAsync(c => c.Id == caseId && c.BusinessId == bid, ct);
                if (prior is { Status: CaseStatus.Recovered })
                    await engine.CloseCaseAsync(prior, CaseStatus.Closed, CloseReasonCode.ReplacementNoShow,
                        "The replacement appointment was a no-show.", now, ct);
            }
            await db.SaveChangesAsync(ct);
            return true;
        }, ct, RealtimeTopics.Schedule);
        return await GetAsync(id, ct);
    }
}
