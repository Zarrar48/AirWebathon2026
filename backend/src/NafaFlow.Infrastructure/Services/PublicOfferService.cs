using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// Public token operations. The token is hashed immediately; tenant is resolved from the hash,
// then everything is re-read inside the tenant lock before any decision.
public sealed class PublicOfferService(NafaFlowDbContext db, BusinessTransaction transaction, RecoveryEngine engine) : IPublicOfferService
{
    private sealed record Lookup(Guid OfferId, Guid BusinessId);

    private async Task<(byte[] Hash, Lookup Found)> ResolveAsync(string token, CancellationToken ct)
    {
        var hash = RecoveryEngine.HashToken(token) ?? throw new NotFoundException("Offer not found.");
        var found = await db.RecoveryOffers.AsNoTracking().Where(o => o.TokenHash == hash)
            .Select(o => new Lookup(o.Id, o.BusinessId)).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Offer not found.");
        return (hash, found);
    }

    // Public-safe projection: business, service, staff, slot, price. No customer data, no internal ids.
    private sealed record View(string Status, Guid CaseId, Guid? ReplacementId, string BusinessName, string ServiceName,
        string StaffName, DateTimeOffset Start, DateTimeOffset End, DateTimeOffset ExpiresAt, decimal Price);

    private Task<View> ViewAsync(byte[] hash, Guid bid, CancellationToken ct)
        => (from o in db.RecoveryOffers.AsNoTracking()
            where o.TokenHash == hash && o.BusinessId == bid
            join c in db.RecoveryCases on o.RecoveryCaseId equals c.Id
            join a in db.Appointments on c.OriginalAppointmentId equals a.Id
            join sv in db.Services on a.ServiceId equals sv.Id
            join st in db.StaffMembers on a.StaffId equals st.Id
            join b in db.Businesses on o.BusinessId equals b.Id
            select new View(o.Status, c.Id, c.ReplacementAppointmentId, b.Name, sv.Name, st.Name,
                a.StartAtUtc, a.EndAtUtc, o.ExpiresAtUtc, a.Price)).FirstAsync(ct);

    public async Task<PublicOfferDto> GetAsync(string token, CancellationToken ct)
    {
        var (hash, found) = await ResolveAsync(token, ct);
        await engine.EnsureNormalizedAsync(found.BusinessId, ct);
        var view = await ViewAsync(hash, found.BusinessId, ct);
        ThrowForTerminal(view.Status);
        return new PublicOfferDto(view.BusinessName, view.ServiceName, view.StaffName, view.Start, view.End, view.ExpiresAt,
            view.Price, "PKR", view.Status, await db.HasLogoAsync(found.BusinessId, ct));
    }

    public async Task<PublicDecisionDto> AcceptAsync(string token, CancellationToken ct)
    {
        var (hash, found) = await ResolveAsync(token, ct);
        var bid = found.BusinessId;

        var replacementId = await transaction.RunAsync(bid, async state =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);

            // Re-read inside the lock; never trust the pre-check
            var offer = await db.RecoveryOffers.FirstOrDefaultAsync(o => o.TokenHash == hash && o.BusinessId == bid, ct)
                ?? throw new NotFoundException("Offer not found.");
            var recoveryCase = await db.RecoveryCases.FirstAsync(c => c.Id == offer.RecoveryCaseId && c.BusinessId == bid, ct);

            switch (offer.Status)
            {
                case OfferStatus.Accepted:
                    return recoveryCase.ReplacementAppointmentId; // idempotent: same confirmation, no second booking
                case OfferStatus.Expired:
                    state.AfterCommit = new GoneException("This offer has expired.");
                    return null;
                case OfferStatus.Declined:
                case OfferStatus.Revoked:
                    throw new ConflictException($"This offer was {offer.Status} and can no longer be accepted.");
            }

            var original = await db.Appointments.AsNoTracking().FirstAsync(a => a.Id == recoveryCase.OriginalAppointmentId, ct);
            var entry = await db.WaitlistEntries.FirstAsync(w => w.Id == offer.WaitlistEntryId && w.BusinessId == bid, ct);
            var serviceActive = await db.Services.AnyAsync(s => s.Id == original.ServiceId && s.IsActive, ct);
            var staffActive = await db.StaffMembers.AnyAsync(s => s.Id == original.StaffId && s.IsActive, ct);

            // Still available? Any failure revokes the offer so the link cannot be replayed later.
            var unavailable =
                recoveryCase.Status != CaseStatus.Offered
                || original.StartAtUtc <= now
                || entry.Status != WaitlistStatus.Waiting || !entry.ConsentToContact
                || !serviceActive || !staffActive
                || !await db.Customers.AnyAsync(c => c.Id == entry.CustomerId && c.BusinessId == bid && c.IsActive, ct)
                || await engine.StaffBusyAsync(bid, original.StaffId, original.StartAtUtc, original.EndAtUtc, ct)
                || await engine.CustomerBusyAsync(bid, entry.CustomerId, original.StartAtUtc, original.EndAtUtc, ct);
            if (unavailable)
            {
                offer.Status = OfferStatus.Revoked;
                offer.UpdatedAtUtc = now;
                if (recoveryCase.Status == CaseStatus.Offered)
                {
                    recoveryCase.Status = original.StartAtUtc > now ? CaseStatus.Open : CaseStatus.Expired;
                    recoveryCase.UpdatedAtUtc = now;
                }
                state.AfterCommit = new ConflictException("This slot is no longer available.");
                return null;
            }

            // Replacement keeps the original service, staff, slot and price snapshot
            var replacement = new Appointment
            {
                Id = Guid.CreateVersion7(), BusinessId = bid, CustomerId = entry.CustomerId, StaffId = original.StaffId,
                ServiceId = original.ServiceId, StartAtUtc = original.StartAtUtc, EndAtUtc = original.EndAtUtc,
                Price = original.Price, Status = AppointmentStatus.Confirmed, RecoveryCaseId = recoveryCase.Id,
                CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            db.Appointments.Add(replacement);
            entry.Status = WaitlistStatus.Booked;
            entry.UpdatedAtUtc = now;
            offer.Status = OfferStatus.Accepted;
            offer.RespondedAtUtc = now;
            offer.UpdatedAtUtc = now;
            recoveryCase.Status = CaseStatus.Recovered;
            recoveryCase.ReplacementAppointmentId = replacement.Id;
            recoveryCase.UpdatedAtUtc = now;

            // The customer is now booked: other pending offers for this entry are void; overlapping open cases are filled
            await engine.RevokeOffersAsync(bid, entry.Id, null, null, offer.Id, now, ct);
            await engine.CloseCasesOverlappingAsync(bid, original.StaffId, original.StartAtUtc, original.EndAtUtc,
                recoveryCase.Id, "The slot was filled by another booking.", ct);
            await db.SaveChangesAsync(ct);
            return (Guid?)replacement.Id;
        }, ct, RealtimeTopics.OfferAccepted);

        var view = await ViewAsync(hash, bid, ct);
        return new PublicDecisionDto(OfferStatus.Accepted, replacementId, view.BusinessName, view.ServiceName, view.Start);
    }

    public async Task<PublicDecisionDto> DeclineAsync(string token, CancellationToken ct)
    {
        var (hash, found) = await ResolveAsync(token, ct);
        var bid = found.BusinessId;

        await transaction.RunAsync(bid, async state =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);
            var offer = await db.RecoveryOffers.FirstOrDefaultAsync(o => o.TokenHash == hash && o.BusinessId == bid, ct)
                ?? throw new NotFoundException("Offer not found.");

            switch (offer.Status)
            {
                case OfferStatus.Declined: return true; // idempotent
                case OfferStatus.Expired:
                    state.AfterCommit = new GoneException("This offer has expired.");
                    return true;
                case OfferStatus.Accepted:
                case OfferStatus.Revoked:
                    throw new ConflictException($"This offer was {offer.Status} and cannot be declined.");
            }

            offer.Status = OfferStatus.Declined;
            offer.RespondedAtUtc = now;
            offer.UpdatedAtUtc = now;

            // Entry stays waiting; case reopens while the slot is still in the future
            var recoveryCase = await db.RecoveryCases.FirstAsync(c => c.Id == offer.RecoveryCaseId && c.BusinessId == bid, ct);
            if (recoveryCase.Status == CaseStatus.Offered)
            {
                var start = await db.Appointments.AsNoTracking().Where(a => a.Id == recoveryCase.OriginalAppointmentId)
                    .Select(a => a.StartAtUtc).FirstAsync(ct);
                recoveryCase.Status = start > now ? CaseStatus.Open : CaseStatus.Expired;
                recoveryCase.UpdatedAtUtc = now;
            }
            await db.SaveChangesAsync(ct);
            return true;
        }, ct, RealtimeTopics.Schedule);

        var view = await ViewAsync(hash, bid, ct);
        return new PublicDecisionDto(OfferStatus.Declined, null, view.BusinessName, view.ServiceName, view.Start);
    }

    // Expired offers answer 410, revoked ones 409; pending/accepted/declined are viewable
    private static void ThrowForTerminal(string status)
    {
        if (status == OfferStatus.Expired) throw new GoneException("This offer has expired.");
        if (status == OfferStatus.Revoked) throw new ConflictException("This offer is no longer available.");
    }
}
