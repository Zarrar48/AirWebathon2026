using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class SchemaVersion
{
    public string ScriptName { get; set; } = null!;

    public DateTimeOffset AppliedAtUtc { get; set; }
}
