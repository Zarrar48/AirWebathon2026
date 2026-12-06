using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using NafaFlow.Application;
using NafaFlow.Infrastructure.Persistence;

namespace NafaFlow.Infrastructure.Services;

// Per-transaction scratch state: lets a use case commit its changes and then report a failure
// (for example persisting a lazy expiry and still answering 410).
public sealed class TxState
{
    public AppException? AfterCommit { get; set; }
}

// Serializes all scheduling/recovery mutations of one tenant with a SQL transaction-owned application lock.
// The lock lives in SQL Server, so it is correct across processes and IIS recycles (no process-only lock).
public sealed class BusinessTransaction(NafaFlowDbContext db, IOptions<NafaFlowOptions> options,
    IRealtimeNotifier notifier, ILogger<BusinessTransaction> logger)
{
    // topics: live-update topics pushed to the business's open workspaces once the transaction has committed
    // and the tenant lock is released. A failed push never fails the request.
    public async Task<T> RunAsync<T>(Guid businessId, Func<TxState, Task<T>> work, CancellationToken ct, params string[] topics)
    {
        var state = new TxState();
        T result;
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            await AcquireLockAsync(businessId, ct);
            result = await work(state);
            await tx.CommitAsync(ct); // releases the transaction-owned application lock
        }

        await NotifyAsync(businessId, topics);
        if (state.AfterCommit is not null) throw state.AfterCommit;
        return result;
    }

    // Post-commit push: the request token is deliberately not used (the data is committed even if the caller left)
    private async Task NotifyAsync(Guid businessId, string[] topics)
    {
        if (topics.Length == 0) return;
        try { await notifier.NotifyChangedAsync(businessId, topics, CancellationToken.None); }
        catch (Exception ex) { logger.LogWarning("Realtime push failed ({ExceptionType})", ex.GetType().Name); }
    }

    // sp_getapplock: 0/1 = granted, negative = timeout/cancel/deadlock -> checked, never ignored
    private async Task AcquireLockAsync(Guid businessId, CancellationToken ct)
    {
        var resource = $"NafaFlow:business:{businessId:D}";
        var timeout = options.Value.LockTimeoutMs;
        var rows = await db.Database
            .SqlQuery<int>($"DECLARE @r int; EXEC @r = sp_getapplock @Resource = {resource}, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = {timeout}; SELECT @r AS [Value]")
            .ToListAsync(ct);

        if (rows.Count != 1 || rows[0] < 0)
            throw new ConflictException("The schedule is busy with another change. Please retry.");
    }

    public static bool IsUniqueViolation(DbUpdateException ex)
        => ex.InnerException is SqlException { Number: 2601 or 2627 };
}
