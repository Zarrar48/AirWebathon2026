using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;

namespace NafaFlow.Infrastructure.Services;

// Metrics are recomputed from persisted rows on every request: server-side decimal math, window [fromUtc, toUtc)
// keyed on the original appointment start. recoveredBookingValue is an estimate of booked value, not money received.
public sealed class DashboardService(NafaFlowDbContext db, ICurrentUserAccessor current, RecoveryEngine engine) : IDashboardService
{
    public async Task<DashboardDto> GetAsync(DateTimeOffset? fromUtc, DateTimeOffset? toUtc, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var errors = new ErrorBag();
        Validate.DateRange(errors, fromUtc, toUtc, required: true);
        errors.ThrowIfAny();

        var windowStart = Validate.ToUtcSeconds(fromUtc!.Value);
        var windowEnd = Validate.ToUtcSeconds(toUtc!.Value);
        await engine.EnsureNormalizedAsync(bid, ct);

        var appointments = await db.Appointments.AsNoTracking()
            .Where(a => a.BusinessId == bid && a.StartAtUtc >= windowStart && a.StartAtUtc < windowEnd)
            .Select(a => new { a.Status, a.Price }).ToListAsync(ct);

        var cases = await (from c in db.RecoveryCases.AsNoTracking()
                           join a in db.Appointments.AsNoTracking() on c.OriginalAppointmentId equals a.Id
                           where c.BusinessId == bid && a.StartAtUtc >= windowStart && a.StartAtUtc < windowEnd
                           select new
                           {
                               c.Status, c.CloseReasonCode, OriginalPrice = a.Price, a.StartAtUtc, a.CancelledAtUtc,
                               ReplacementStatus = db.Appointments.Where(r => r.Id == c.ReplacementAppointmentId).Select(r => r.Status).FirstOrDefault(),
                               ReplacementPrice = db.Appointments.Where(r => r.Id == c.ReplacementAppointmentId).Select(r => (decimal?)r.Price).FirstOrDefault(),
                           }).ToListAsync(ct);

        var confirmed = appointments.Where(a => a.Status == AppointmentStatus.Confirmed).ToList();
        var cancelled = appointments.Where(a => a.Status == AppointmentStatus.Cancelled).ToList();

        var live = cases.Where(c => c.Status is CaseStatus.Open or CaseStatus.Offered).ToList();
        var recovered = cases.Where(c => c.Status == CaseStatus.Recovered
            && (c.ReplacementStatus == AppointmentStatus.Confirmed || c.ReplacementStatus == AppointmentStatus.Completed)).ToList();
        var lost = cases.Where(c => (c.Status == CaseStatus.Expired || c.Status == CaseStatus.Closed)
            && c.CloseReasonCode != CloseReasonCode.ManualFill && c.CloseReasonCode != CloseReasonCode.ReplacementCancelled).ToList();
        // Eligible cancellations: cancelled before the slot start, excluding cases superseded by a cancelled replacement
        var eligible = cases.Count(c => c.CancelledAtUtc < c.StartAtUtc && c.CloseReasonCode != CloseReasonCode.ReplacementCancelled);

        var rate = eligible == 0 ? 0m : decimal.Round(recovered.Count * 100m / eligible, 2);

        return new DashboardDto(
            windowStart, windowEnd, "PKR",
            confirmed.Sum(a => a.Price),
            appointments.Where(a => a.Status == AppointmentStatus.Completed).Sum(a => a.Price),
            live.Sum(c => c.OriginalPrice),
            recovered.Sum(c => c.ReplacementPrice ?? 0m),
            recovered.Where(c => c.ReplacementStatus == AppointmentStatus.Completed).Sum(c => c.ReplacementPrice ?? 0m),
            lost.Sum(c => c.OriginalPrice),
            cancelled.Sum(a => a.Price),
            rate, confirmed.Count, cancelled.Count, live.Count, recovered.Count, eligible);
    }
}
