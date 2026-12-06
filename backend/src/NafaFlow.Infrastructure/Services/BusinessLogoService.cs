using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// Business logo: stored as a blob in dbo.BusinessLogos (one row per business, so database backups include it).
// Every query filters BusinessId from the validated principal, or from the offer token's owning business on the public read.
// File contents are never logged.
public sealed class BusinessLogoService(NafaFlowDbContext db, ICurrentUserAccessor current, TimeProvider clock, RecoveryEngine engine, IRealtimeNotifier notifier) : IBusinessLogoService
{
    public async Task<BusinessDto> PutAsync(byte[]? data, CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireOwner();

        if (data is null || data.Length == 0)
            throw new ValidationException("file", "An image file is required.");
        if (data.Length > LogoImage.MaxBytes)
            throw new PayloadTooLargeException($"The logo must be at most {LogoImage.MaxBytes / 1024} KB.");
        // Decided from the bytes only; the client's Content-Type and file name are never consulted
        var contentType = LogoImage.DetectContentType(data)
            ?? throw new UnsupportedMediaTypeException("The logo must be a PNG, JPEG or WebP image.");

        var bid = principal.BusinessId;
        var sha = SHA256.HashData(data);
        var now = Validate.ToUtcSeconds(clock.GetUtcNow());

        // Upsert without a tenant lock (the logo is independent of the schedule): update first, insert when absent.
        // Two concurrent first uploads race on the primary key; the loser retries once as an update.
        for (var attempt = 0; ; attempt++)
        {
            var updated = await db.BusinessLogos.Where(l => l.BusinessId == bid).ExecuteUpdateAsync(s => s
                .SetProperty(l => l.ContentType, contentType).SetProperty(l => l.Data, data)
                .SetProperty(l => l.Sha256, sha).SetProperty(l => l.UpdatedAtUtc, now), ct);
            if (updated > 0) break;

            db.BusinessLogos.Add(new BusinessLogo { BusinessId = bid, ContentType = contentType, Data = data, Sha256 = sha, UpdatedAtUtc = now });
            try { await db.SaveChangesAsync(ct); break; }
            catch (DbUpdateException ex) when (BusinessTransaction.IsUniqueViolation(ex) && attempt == 0) { db.ChangeTracker.Clear(); }
            catch (DbUpdateException ex) when (BusinessTransaction.IsUniqueViolation(ex))
            { throw new ConflictException("The logo is being changed by another request. Please retry."); }
        }

        var b = await db.Businesses.AsNoTracking().FirstOrDefaultAsync(x => x.Id == bid, ct)
            ?? throw new NotFoundException("Business not found.");
        // Other open workspaces refresh the logo (the topic only says "catalog changed"); the push can never fail the request
        await notifier.NotifyChangedAsync(bid, RealtimeTopics.CatalogCreated, CancellationToken.None);
        return b.ToDto(LogoVersion.Short(sha));
    }

    public async Task DeleteAsync(CancellationToken ct)
    {
        var principal = current.Require();
        principal.RequireOwner();
        // Idempotent: deleting nothing is success
        var removed = await db.BusinessLogos.Where(l => l.BusinessId == principal.BusinessId).ExecuteDeleteAsync(ct);
        if (removed > 0) await notifier.NotifyChangedAsync(principal.BusinessId, RealtimeTopics.CatalogCreated, CancellationToken.None);
    }

    public async Task<LogoFile> GetAsync(CancellationToken ct)
        => await LoadAsync(current.Require().BusinessId, ct) ?? throw new NotFoundException("This business has no logo.");

    public async Task<LogoFile> GetPublicAsync(string token, CancellationToken ct)
    {
        // Same resolution order as the other public offer reads: hash, lazy expiry, then status
        var hash = RecoveryEngine.HashToken(token) ?? throw new NotFoundException("Offer not found.");
        var bid = await db.RecoveryOffers.AsNoTracking().Where(o => o.TokenHash == hash).Select(o => (Guid?)o.BusinessId).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Offer not found.");
        await engine.EnsureNormalizedAsync(bid, ct);
        var status = await db.RecoveryOffers.AsNoTracking().Where(o => o.TokenHash == hash && o.BusinessId == bid)
            .Select(o => o.Status).FirstAsync(ct);
        if (status == OfferStatus.Expired) throw new GoneException("This offer has expired.");
        if (status == OfferStatus.Revoked) throw new ConflictException("This offer is no longer available.");

        return await LoadAsync(bid, ct) ?? throw new NotFoundException("This business has no logo.");
    }

    private async Task<LogoFile?> LoadAsync(Guid businessId, CancellationToken ct)
    {
        var row = await db.BusinessLogos.AsNoTracking().Where(l => l.BusinessId == businessId)
            .Select(l => new { l.ContentType, l.Data, l.Sha256 }).FirstOrDefaultAsync(ct);
        return row is null ? null : new LogoFile(row.ContentType, row.Data, LogoVersion.Short(row.Sha256), LogoVersion.ETag(row.Sha256));
    }
}

// Cache-busting version of a business's logo; reads only the 32-byte hash, never the image
internal static class LogoQueries
{
    public static BusinessDto ToDto(this Business b, string? logoVersion) => new(b.Id, b.Name, b.TimeZone, b.Currency, logoVersion,
        SchedulingRules.FormatClock(b.WorkStartMinute), SchedulingRules.FormatClock(b.WorkEndMinute));

    public static async Task<string?> LogoVersionAsync(this NafaFlowDbContext db, Guid businessId, CancellationToken ct)
    {
        var sha = await db.BusinessLogos.AsNoTracking().Where(l => l.BusinessId == businessId).Select(l => l.Sha256).FirstOrDefaultAsync(ct);
        return sha is null ? null : LogoVersion.Short(sha);
    }

    public static Task<bool> HasLogoAsync(this NafaFlowDbContext db, Guid businessId, CancellationToken ct)
        => db.BusinessLogos.AsNoTracking().AnyAsync(l => l.BusinessId == businessId, ct);
}
