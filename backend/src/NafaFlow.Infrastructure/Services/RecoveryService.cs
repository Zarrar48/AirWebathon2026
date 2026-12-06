using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

public sealed class RecoveryService(NafaFlowDbContext db, ICurrentUserAccessor current, BusinessTransaction transaction,
    RecoveryEngine engine, IOptions<NafaFlowOptions> options) : IRecoveryService
{
    public async Task<PageResult<CaseDto>> ListAsync(string? status, DateTimeOffset? fromUtc, DateTimeOffset? toUtc,
        int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var errors = new ErrorBag();
        if (status is not null && !CaseStatus.All.Contains(status)) errors.Add("status", "Unknown case status.");
        Validate.DateRange(errors, fromUtc, toUtc, required: false);
        errors.ThrowIfAny();

        await engine.EnsureNormalizedAsync(bid, ct);
        var (p, size) = Validate.Paging(page, pageSize);
        var query = engine.Cases(bid);
        if (status is not null) query = query.Where(c => c.Status == status);
        if (fromUtc is { } from) { var f = from.ToUniversalTime(); query = query.Where(c => c.StartAtUtc >= f); }
        if (toUtc is { } to) { var t = to.ToUniversalTime(); query = query.Where(c => c.StartAtUtc < t); }

        var total = await query.CountAsync(ct);
        var rows = await query.OrderBy(c => c.StartAtUtc).ThenBy(c => c.Id).Skip((p - 1) * size).Take(size).ToListAsync(ct);
        return new PageResult<CaseDto>(rows.Select(r => r.ToDto()).ToList(), total, p, size);
    }

    public async Task<CaseDto> GetAsync(Guid id, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        await engine.EnsureNormalizedAsync(bid, ct);
        return await engine.GetCaseDtoAsync(bid, id, ct);
    }

    public async Task<IReadOnlyList<CandidateDto>> GetCandidatesAsync(Guid id, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        await engine.EnsureNormalizedAsync(bid, ct);
        return await engine.ComputeCandidatesAsync(bid, id, ct);
    }

    public async Task<IReadOnlyList<OfferSummaryDto>> GetOffersAsync(Guid id, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        await engine.EnsureNormalizedAsync(bid, ct);
        if (!await db.RecoveryCases.AnyAsync(c => c.Id == id && c.BusinessId == bid, ct))
            throw new NotFoundException("Recovery case not found.");

        var rows = await (from o in db.RecoveryOffers.AsNoTracking()
                          where o.BusinessId == bid && o.RecoveryCaseId == id
                          join w in db.WaitlistEntries on o.WaitlistEntryId equals w.Id
                          join c in db.Customers on w.CustomerId equals c.Id
                          select new { o.CreatedAtUtc, Offer = new OfferSummaryDto(o.Id, o.WaitlistEntryId, c.Name, o.Score, o.Status, o.ExpiresAtUtc, o.RespondedAtUtc) })
            .ToListAsync(ct);
        // Oldest first. CreatedAtUtc has 1s resolution, so ties fall back to the time-ordered (v7) id in memory;
        // SQL Server's uniqueidentifier ordering is not chronological.
        return rows.OrderBy(r => r.CreatedAtUtc).ThenBy(r => r.Offer.Id).Select(r => r.Offer).ToList();
    }

    // Issue offer: re-evaluate eligibility inside the tenant lock, one pending offer per case, hash-only token storage
    public async Task<OfferCreatedDto> CreateOfferAsync(Guid id, OfferIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        string? token = null;
        Guid offerId = Guid.Empty;

        await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);

            var recoveryCase = await db.RecoveryCases.FirstOrDefaultAsync(c => c.Id == id && c.BusinessId == bid, ct)
                ?? throw new NotFoundException("Recovery case not found.");
            if (recoveryCase.Status == CaseStatus.Offered || await db.RecoveryOffers.AnyAsync(o => o.RecoveryCaseId == id && o.Status == OfferStatus.Pending, ct))
                throw new ConflictException("This case already has a pending offer.");
            if (recoveryCase.Status != CaseStatus.Open)
                throw new ConflictException($"A {recoveryCase.Status} case cannot receive new offers.");

            var originalStart = await db.Appointments.AsNoTracking()
                .Where(a => a.Id == recoveryCase.OriginalAppointmentId).Select(a => a.StartAtUtc).FirstAsync(ct);

            var candidates = await engine.ComputeCandidatesAsync(bid, id, ct);
            var chosen = input.WaitlistEntryId is { } requested
                ? candidates.FirstOrDefault(c => c.WaitlistEntryId == requested)
                    ?? throw new ConflictException("The selected waitlist entry is not an eligible candidate for this slot.")
                : candidates.FirstOrDefault()
                    ?? throw new ConflictException("There are no eligible waitlist candidates for this slot.");

            var (plain, hash) = RecoveryEngine.NewToken();
            var expiry = now.AddMinutes(options.Value.OfferExpiryMinutes);
            if (originalStart < expiry) expiry = originalStart;

            var offer = new RecoveryOffer
            {
                Id = Guid.CreateVersion7(), BusinessId = bid, RecoveryCaseId = id, WaitlistEntryId = chosen.WaitlistEntryId,
                TokenHash = hash, Score = chosen.Score, Status = OfferStatus.Pending, ExpiresAtUtc = expiry,
                CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            db.RecoveryOffers.Add(offer);
            recoveryCase.Status = CaseStatus.Offered;
            recoveryCase.UpdatedAtUtc = now;

            try { await db.SaveChangesAsync(ct); }
            catch (DbUpdateException ex) when (BusinessTransaction.IsUniqueViolation(ex))
            {
                throw new ConflictException("An offer for this case or candidate already exists.");
            }
            token = plain;
            offerId = offer.Id;
            return true;
        }, ct, RealtimeTopics.Schedule);

        var summary = await (from o in db.RecoveryOffers.AsNoTracking()
                             where o.Id == offerId && o.BusinessId == bid
                             join w in db.WaitlistEntries on o.WaitlistEntryId equals w.Id
                             join c in db.Customers on w.CustomerId equals c.Id
                             select new OfferSummaryDto(o.Id, o.WaitlistEntryId, c.Name, o.Score, o.Status, o.ExpiresAtUtc, o.RespondedAtUtc))
            .FirstAsync(ct);
        var url = $"{options.Value.PublicBaseUrl.TrimEnd('/')}/offer/{token}";
        return new OfferCreatedDto(summary, url, await engine.GetCaseDtoAsync(bid, id, ct));
    }

    public async Task<CaseDto> CloseAsync(Guid id, CloseIn input, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var errors = new ErrorBag();
        var reason = Validate.RequiredReason(errors, "reason", input.Reason);
        errors.ThrowIfAny();

        await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            await engine.NormalizeAsync(bid, ct);
            var recoveryCase = await db.RecoveryCases.FirstOrDefaultAsync(c => c.Id == id && c.BusinessId == bid, ct)
                ?? throw new NotFoundException("Recovery case not found.");
            if (recoveryCase.Status is not (CaseStatus.Open or CaseStatus.Offered))
                throw new ConflictException($"A {recoveryCase.Status} case cannot be closed manually.");

            await engine.CloseCaseAsync(recoveryCase, CaseStatus.Closed, CloseReasonCode.ManualClose, reason, now, ct);
            await db.SaveChangesAsync(ct);
            return true;
        }, ct, RealtimeTopics.Schedule);
        return await engine.GetCaseDtoAsync(bid, id, ct);
    }
}
