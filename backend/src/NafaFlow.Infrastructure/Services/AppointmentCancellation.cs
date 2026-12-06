using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// The single cancellation + recovery-case rule, shared by staff (AppointmentService) and the customer portal.
// Runs inside the per-tenant sp_getapplock transaction; idempotent.
public sealed class AppointmentCancellation(NafaFlowDbContext db, BusinessTransaction transaction, RecoveryEngine engine)
{
    // Returns the recovery case id. requireFuture is the customer rule: only upcoming appointments can be cancelled by them.
    public Task<Guid> CancelAsync(Guid bid, Guid id, string reason, bool requireFuture, CancellationToken ct)
        => transaction.RunAsync(bid, async _ =>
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
            else if (requireFuture && appt.StartAtUtc <= now)
                throw new ConflictException("Only upcoming appointments can be cancelled.");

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
}
