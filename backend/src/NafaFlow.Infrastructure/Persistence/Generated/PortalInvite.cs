using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class PortalInvite
{
    public Guid Id { get; set; }

    public Guid BusinessId { get; set; }

    public Guid CustomerId { get; set; }

    public Guid CreatedByUserId { get; set; }

    public byte[] TokenHash { get; set; } = null!;

    public DateTimeOffset ExpiresAtUtc { get; set; }

    public DateTimeOffset? UsedAtUtc { get; set; }

    public Guid? UsedByAccountId { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public virtual Business Business { get; set; } = null!;

    public virtual Customer Customer { get; set; } = null!;

    public virtual CustomerAccount? UsedByAccount { get; set; }

    public virtual User User { get; set; } = null!;
}
