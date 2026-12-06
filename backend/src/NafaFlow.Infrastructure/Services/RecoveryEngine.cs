using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// Flat read model for cases (original appointment + active offer)
public sealed class CaseRow
{
    public Guid Id { get; init; }
    public Guid OriginalAppointmentId { get; init; }
    public Guid? ReplacementAppointmentId { get; init; }
    public string CustomerName { get; init; } = "";
    public string ServiceName { get; init; } = "";
    public string StaffName { get; init; } = "";
    public DateTimeOffset StartAtUtc { get; init; }
    public DateTimeOffset EndAtUtc { get; init; }
    public decimal Price { get; init; }
    public string Status { get; init; } = "";
    public string? CloseReason { get; init; }
    public Guid? ActiveOfferId { get; init; }
    public DateTimeOffset? ActiveOfferExpiresAtUtc { get; init; }

    public CaseDto ToDto() => new(Id, OriginalAppointmentId, ReplacementAppointmentId, CustomerName, ServiceName, StaffName,
        StartAtUtc, EndAtUtc, Price, Status, ActiveOfferId, ActiveOfferExpiresAtUtc, CloseReason);
}

// Shared recovery rules: lazy expiry, eligibility, ranking, slot filling. Callers hold the tenant lock for mutations.
public sealed class RecoveryEngine(NafaFlowDbContext db, BusinessTransaction transaction, TimeProvider clock)
{
    public DateTimeOffset Now() => Validate.ToUtcSeconds(clock.GetUtcNow());

    public IQueryable<CaseRow> Cases(Guid businessId) =>
        from c in db.RecoveryCases.AsNoTracking()
        where c.BusinessId == businessId
        join a in db.Appointments on c.OriginalAppointmentId equals a.Id
        join cu in db.Customers on a.CustomerId equals cu.Id
        join sv in db.Services on a.ServiceId equals sv.Id
        join st in db.StaffMembers on a.StaffId equals st.Id
        select new CaseRow
        {
            Id = c.Id,
            OriginalAppointmentId = a.Id,
            ReplacementAppointmentId = c.ReplacementAppointmentId,
            CustomerName = cu.Name,
            ServiceName = sv.Name,
            StaffName = st.Name,
            StartAtUtc = a.StartAtUtc,
            EndAtUtc = a.EndAtUtc,
            Price = a.Price,
            Status = c.Status,
            CloseReason = c.CloseReason,
            ActiveOfferId = db.RecoveryOffers.Where(o => o.RecoveryCaseId == c.Id && o.Status == OfferStatus.Pending)
                .Select(o => (Guid?)o.Id).FirstOrDefault(),
            ActiveOfferExpiresAtUtc = db.RecoveryOffers.Where(o => o.RecoveryCaseId == c.Id && o.Status == OfferStatus.Pending)
                .Select(o => (DateTimeOffset?)o.ExpiresAtUtc).FirstOrDefault(),
        };

    public async Task<CaseDto> GetCaseDtoAsync(Guid businessId, Guid caseId, CancellationToken ct)
    {
        var row = await Cases(businessId).Where(c => c.Id == caseId).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Recovery case not found.");
        return row.ToDto();
    }

    // ---- Lazy expiry -------------------------------------------------------------------------------------------

    // Read paths: cheap probe, persist under the tenant lock only when something is actually stale.
    public async Task EnsureNormalizedAsync(Guid businessId, CancellationToken ct)
    {
        var now = Now();
        var stale = await db.RecoveryOffers.AsNoTracking()
                .AnyAsync(o => o.BusinessId == businessId && o.Status == OfferStatus.Pending && o.ExpiresAtUtc <= now, ct)
            || await (from c in db.RecoveryCases.AsNoTracking()
                      join a in db.Appointments.AsNoTracking() on c.OriginalAppointmentId equals a.Id
                      where c.BusinessId == businessId && (c.Status == CaseStatus.Open || c.Status == CaseStatus.Offered)
                            && a.StartAtUtc <= now
                      select c.Id).AnyAsync(ct);
        if (!stale) return;

        await transaction.RunAsync(businessId, async _ =>
        {
            await NormalizeAsync(businessId, ct);
            return true;
        }, ct, RealtimeTopics.Expiry);
    }

    // Mutation paths (lock held): expire elapsed offers, reopen/expire cases, never leave stale statuses.
    public async Task NormalizeAsync(Guid businessId, CancellationToken ct)
    {
        var now = Now();
        var pending = await db.RecoveryOffers
            .Where(o => o.BusinessId == businessId && o.Status == OfferStatus.Pending).ToListAsync(ct);
        foreach (var offer in pending.Where(o => o.ExpiresAtUtc <= now))
        {
            offer.Status = OfferStatus.Expired;
            offer.UpdatedAtUtc = now;
        }

        var active = await (from c in db.RecoveryCases
                            join a in db.Appointments on c.OriginalAppointmentId equals a.Id
                            where c.BusinessId == businessId && (c.Status == CaseStatus.Open || c.Status == CaseStatus.Offered)
                            select new { Case = c, a.StartAtUtc }).ToListAsync(ct);
        foreach (var item in active)
        {
            var live = pending.Where(o => o.RecoveryCaseId == item.Case.Id && o.Status == OfferStatus.Pending).ToList();
            if (item.StartAtUtc <= now)
            {
                foreach (var offer in live) { offer.Status = OfferStatus.Revoked; offer.UpdatedAtUtc = now; }
                item.Case.Status = CaseStatus.Expired;
                item.Case.ClosedAtUtc = now;
                item.Case.CloseReason ??= "The slot start time passed without a recovery.";
                item.Case.UpdatedAtUtc = now;
            }
            else if (item.Case.Status == CaseStatus.Offered && live.Count == 0)
            {
                item.Case.Status = CaseStatus.Open;
                item.Case.UpdatedAtUtc = now;
            }
        }
        await db.SaveChangesAsync(ct);
    }

    // ---- Eligibility and ranking ---------------------------------------------------------------------------------

    // Recovery matching: deterministic eligibility filters then explainable score (see RecoveryScoring)
    public async Task<List<CandidateDto>> ComputeCandidatesAsync(Guid businessId, Guid caseId, CancellationToken ct)
    {
        var now = Now();
        var slot = await (from c in db.RecoveryCases.AsNoTracking()
                          join a in db.Appointments.AsNoTracking() on c.OriginalAppointmentId equals a.Id
                          join sv in db.Services.AsNoTracking() on a.ServiceId equals sv.Id
                          join st in db.StaffMembers.AsNoTracking() on a.StaffId equals st.Id
                          where c.Id == caseId && c.BusinessId == businessId
                          select new
                          {
                              c.Status, a.CustomerId, a.StaffId, a.ServiceId, a.StartAtUtc, a.EndAtUtc,
                              ServiceActive = sv.IsActive, StaffActive = st.IsActive
                          }).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Recovery case not found.");

        var open = slot.Status is CaseStatus.Open or CaseStatus.Offered;
        if (!open || slot.StartAtUtc <= now || !slot.ServiceActive || !slot.StaffActive) return [];
        if (await StaffBusyAsync(businessId, slot.StaffId, slot.StartAtUtc, slot.EndAtUtc, ct)) return [];

        var start = slot.StartAtUtc;
        var end = slot.EndAtUtc;
        var offeredEntryIds = db.RecoveryOffers.Where(o => o.RecoveryCaseId == caseId).Select(o => o.WaitlistEntryId);

        var entries = await (from w in db.WaitlistEntries.AsNoTracking()
                             join cu in db.Customers.AsNoTracking() on w.CustomerId equals cu.Id
                             where w.BusinessId == businessId
                                   && cu.IsActive
                                   && w.Status == WaitlistStatus.Waiting
                                   && w.ConsentToContact
                                   && w.ServiceId == slot.ServiceId
                                   && w.AvailableFromUtc <= start && w.AvailableToUtc >= end
                                   && (w.PreferredStaffId == null || w.PreferredStaffId == slot.StaffId)
                                   && w.CustomerId != slot.CustomerId
                                   && !offeredEntryIds.Contains(w.Id)
                                   && !db.Appointments.Any(x => x.BusinessId == businessId && x.CustomerId == w.CustomerId
                                        && (x.Status == AppointmentStatus.Confirmed || x.Status == AppointmentStatus.Completed)
                                        && x.StartAtUtc < end && x.EndAtUtc > start)
                             select new { w.Id, w.CustomerId, cu.Name, w.PreferredStaffId, w.Priority, w.CreatedAtUtc })
            .ToListAsync(ct);

        return entries
            .Select(e =>
            {
                var scored = RecoveryScoring.Score(new ScoreInput(true, true, e.PreferredStaffId, slot.StaffId, e.Priority, e.CreatedAtUtc, now));
                return new CandidateDto(e.Id, e.CustomerId, e.Name, scored.Score, scored.Reasons, e.CreatedAtUtc);
            })
            .OrderByDescending(c => c.Score).ThenBy(c => c.CreatedAtUtc).ThenBy(c => c.WaitlistEntryId)
            .ToList();
    }

    public Task<bool> StaffBusyAsync(Guid businessId, Guid staffId, DateTimeOffset start, DateTimeOffset end, CancellationToken ct)
        => db.Appointments.AnyAsync(a => a.BusinessId == businessId && a.StaffId == staffId
            && (a.Status == AppointmentStatus.Confirmed || a.Status == AppointmentStatus.Completed)
            && a.StartAtUtc < end && a.EndAtUtc > start, ct);

    public Task<bool> CustomerBusyAsync(Guid businessId, Guid customerId, DateTimeOffset start, DateTimeOffset end, CancellationToken ct)
        => db.Appointments.AnyAsync(a => a.BusinessId == businessId && a.CustomerId == customerId
            && (a.Status == AppointmentStatus.Confirmed || a.Status == AppointmentStatus.Completed)
            && a.StartAtUtc < end && a.EndAtUtc > start, ct);

    // ---- Slot changes that affect open cases (lock held) -----------------------------------------------------------

    // A booking now occupies [start,end) for this staff: any open/offered case overlapping it can no longer fill the whole slot.
    public async Task CloseCasesOverlappingAsync(Guid businessId, Guid staffId, DateTimeOffset start, DateTimeOffset end,
        Guid? exceptCaseId, string reason, CancellationToken ct)
    {
        var now = Now();
        var affected = await (from c in db.RecoveryCases
                              join a in db.Appointments on c.OriginalAppointmentId equals a.Id
                              where c.BusinessId == businessId && (c.Status == CaseStatus.Open || c.Status == CaseStatus.Offered)
                                    && a.StaffId == staffId && a.StartAtUtc < end && a.EndAtUtc > start
                                    && (exceptCaseId == null || c.Id != exceptCaseId)
                              select c).ToListAsync(ct);
        foreach (var c in affected) await CloseCaseAsync(c, CaseStatus.Closed, CloseReasonCode.ManualFill, reason, now, ct);
    }

    // Closes a case and revokes its pending offers
    public async Task CloseCaseAsync(RecoveryCase c, string status, string? code, string reason, DateTimeOffset now, CancellationToken ct)
    {
        await RevokePendingForCaseAsync(c.Id, now, ct);
        c.Status = status;
        c.CloseReasonCode = code;
        c.CloseReason = reason;
        c.ClosedAtUtc = now;
        c.UpdatedAtUtc = now;
    }

    public async Task RevokePendingForCaseAsync(Guid caseId, DateTimeOffset now, CancellationToken ct)
    {
        var pending = await db.RecoveryOffers.Where(o => o.RecoveryCaseId == caseId && o.Status == OfferStatus.Pending).ToListAsync(ct);
        foreach (var o in pending) { o.Status = OfferStatus.Revoked; o.UpdatedAtUtc = now; }
    }

    // Revokes pending offers matching a filter and reopens their cases (offered -> open)
    public async Task RevokeOffersAsync(Guid businessId, Guid? waitlistEntryId, Guid? staffId, Guid? serviceId,
        Guid? exceptOfferId, DateTimeOffset now, CancellationToken ct)
    {
        var rows = await (from o in db.RecoveryOffers
                          join c in db.RecoveryCases on o.RecoveryCaseId equals c.Id
                          join a in db.Appointments on c.OriginalAppointmentId equals a.Id
                          where o.BusinessId == businessId && o.Status == OfferStatus.Pending
                                && (waitlistEntryId == null || o.WaitlistEntryId == waitlistEntryId)
                                && (staffId == null || a.StaffId == staffId)
                                && (serviceId == null || a.ServiceId == serviceId)
                                && (exceptOfferId == null || o.Id != exceptOfferId)
                          select new { Offer = o, Case = c, a.StartAtUtc }).ToListAsync(ct);
        foreach (var row in rows)
        {
            row.Offer.Status = OfferStatus.Revoked;
            row.Offer.UpdatedAtUtc = now;
            if (row.Case.Status == CaseStatus.Offered)
            {
                row.Case.Status = row.StartAtUtc > now ? CaseStatus.Open : CaseStatus.Expired;
                row.Case.UpdatedAtUtc = now;
            }
        }
    }

    // ---- Tokens ------------------------------------------------------------------------------------------------------

    // 32 cryptographically random bytes, base64url; only the SHA-256 hash is persisted
    public static (string Token, byte[] Hash) NewToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(32);
        return (System.Buffers.Text.Base64Url.EncodeToString(bytes), SHA256.HashData(bytes));
    }

    // Returns null for anything that is not a well-formed 32-byte base64url token
    public static byte[]? HashToken(string token)
    {
        if (string.IsNullOrEmpty(token) || token.Length != 43) return null;
        try
        {
            var bytes = System.Buffers.Text.Base64Url.DecodeFromChars(token);
            return bytes.Length == 32 ? SHA256.HashData(bytes) : null;
        }
        catch (FormatException) { return null; }
    }
}
