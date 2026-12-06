using System.Reflection;
using Microsoft.EntityFrameworkCore.Migrations;

namespace NafaFlow.Migrations;

/// <summary>
/// One migration = one database/schema/NNN_*.sql script, embedded verbatim and run unchanged.
/// A script already recorded in dbo.SchemaVersions (a database built earlier by Apply-Database.ps1) is skipped, so efbundle.exe and
/// Apply-Database.ps1 can be mixed on the same database. Migrations are forward-only: there is no Down.
/// </summary>
public abstract class SqlScriptMigration : Migration
{
    protected abstract string ScriptName { get; }

    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql(Guarded(ScriptName, ReadScript(ScriptName)));

    protected override void Down(MigrationBuilder migrationBuilder) =>
        throw new NotSupportedException($"{ScriptName}: NafaFlow schema scripts are forward-only. Restore a backup instead.");

    private static string ReadScript(string name)
    {
        using var stream = typeof(SqlScriptMigration).Assembly.GetManifestResourceStream("Schema/" + name)
            ?? throw new InvalidOperationException($"Schema script '{name}' is not embedded. Check database/schema and NafaFlow.Migrations.csproj.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    // dbo.SchemaVersions does not exist before 001, so it is only queried through sp_executesql once the table is known to exist.
    // The script body runs inside EXEC so its own SET options, BEGIN TRANSACTION and COMMIT stay one balanced unit inside EF's transaction.
    internal static string Guarded(string name, string script) => $"""
        DECLARE @alreadyApplied bit = 0;
        IF OBJECT_ID(N'dbo.SchemaVersions', N'U') IS NOT NULL
            EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = @name) SET @found = 1',
                N'@name nvarchar(200), @found bit OUTPUT', @name = N'{name}', @found = @alreadyApplied OUTPUT;
        IF @alreadyApplied = 0
            EXEC(N'{script.Replace("'", "''")}');
        """;
}
