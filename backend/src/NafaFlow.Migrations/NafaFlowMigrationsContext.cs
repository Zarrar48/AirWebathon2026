using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace NafaFlow.Migrations;

/// <summary>Empty on purpose: it only carries the migration history. The application's own model is NafaFlowDbContext (database-first).</summary>
public sealed class NafaFlowMigrationsContext(DbContextOptions<NafaFlowMigrationsContext> options) : DbContext(options);

/// <summary>
/// Used by `dotnet ef` when it builds the bundle and by efbundle.exe at run time. efbundle.exe --connection "..." overrides it.
/// Without --connection it reads ConnectionStrings__DefaultConnection, then falls back to the local default instance (".").
/// </summary>
public sealed class NafaFlowMigrationsContextFactory : IDesignTimeDbContextFactory<NafaFlowMigrationsContext>
{
    public const string DefaultConnection = "Server=.;Database=NafaFlow;Trusted_Connection=True;TrustServerCertificate=True;Encrypt=True";

    public NafaFlowMigrationsContext CreateDbContext(string[] args)
    {
        var connection = Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection");
        if (string.IsNullOrWhiteSpace(connection)) connection = DefaultConnection;
        var options = new DbContextOptionsBuilder<NafaFlowMigrationsContext>()
            .UseSqlServer(connection, sql => sql.MigrationsHistoryTable("__EFMigrationsHistory", "dbo"))
            .Options;
        return new NafaFlowMigrationsContext(options);
    }
}
