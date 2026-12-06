using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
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
public sealed class BusinessTransaction(NafaFlowDbContext db, IOptions<NafaFlowOptions> options)
{
    public async Task<T> RunAsync<T>(Guid businessId, Func<TxState, Task<T>> work, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await AcquireLockAsync(businessId, ct);

        var state = new TxState();
        var result = await work(state);
        await tx.CommitAsync(ct);

        if (state.AfterCommit is not null) throw state.AfterCommit;
        return result;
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
