using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Infrastructure.Persistence;

namespace NafaFlow.Infrastructure.Services;

public sealed class DatabaseProbe(NafaFlowDbContext db) : IDatabaseProbe
{
    // Short timeout so a stalled database fails the probe quickly instead of hanging the health endpoint
    public async Task<bool> IsReadyAsync(CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        try { return await db.Database.CanConnectAsync(timeout.Token); }
        catch (Exception) { return false; }
    }
}
