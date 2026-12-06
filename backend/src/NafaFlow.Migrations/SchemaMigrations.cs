using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace NafaFlow.Migrations;

// One class per script in database/schema (000 is not a migration: EF creates the database itself).
// To add a script: write database/schema/009_<what>.sql as usual, then append a class here with the next id and the file name.
// Publish-NafaFlow.ps1 fails when a script and a class here disagree.
// Ids: 20261206 + 6-digit sequence; they only have to sort in script order.

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000001_Schema001Create")]
public sealed class Schema001Create : SqlScriptMigration { protected override string ScriptName => "001_create.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000002_Schema002ConstraintsIndexes")]
public sealed class Schema002ConstraintsIndexes : SqlScriptMigration { protected override string ScriptName => "002_constraints_indexes.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000003_Schema003BusinessLogo")]
public sealed class Schema003BusinessLogo : SqlScriptMigration { protected override string ScriptName => "003_business_logo.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000004_Schema004CustomerPortal")]
public sealed class Schema004CustomerPortal : SqlScriptMigration { protected override string ScriptName => "004_customer_portal.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000005_Schema005AppointmentPayment")]
public sealed class Schema005AppointmentPayment : SqlScriptMigration { protected override string ScriptName => "005_appointment_payment.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000006_Schema006BusinessWorkingHours")]
public sealed class Schema006BusinessWorkingHours : SqlScriptMigration { protected override string ScriptName => "006_business_working_hours.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000007_Schema007CustomerActive")]
public sealed class Schema007CustomerActive : SqlScriptMigration { protected override string ScriptName => "007_customer_active.sql"; }

[DbContext(typeof(NafaFlowMigrationsContext))] [Migration("20261206000008_Schema008UserRoles")]
public sealed class Schema008UserRoles : SqlScriptMigration { protected override string ScriptName => "008_user_roles.sql"; }
