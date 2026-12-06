using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class BusinessLogo
{
    public Guid BusinessId { get; set; }

    public string ContentType { get; set; } = null!;

    public byte[] Data { get; set; } = null!;

    public byte[] Sha256 { get; set; } = null!;

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public virtual Business Business { get; set; } = null!;
}
