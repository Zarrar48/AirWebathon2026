using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class RecoveryOffer
{
    public Guid Id { get; set; }

    public Guid BusinessId { get; set; }

    public Guid RecoveryCaseId { get; set; }

    public Guid WaitlistEntryId { get; set; }

    public byte[] TokenHash { get; set; } = null!;

    public int Score { get; set; }

    public string Status { get; set; } = null!;

    public DateTimeOffset ExpiresAtUtc { get; set; }

    public DateTimeOffset? RespondedAtUtc { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public byte[] RowVersion { get; set; } = null!;

    public virtual Business Business { get; set; } = null!;

    public virtual RecoveryCase RecoveryCase { get; set; } = null!;

    public virtual WaitlistEntry WaitlistEntry { get; set; } = null!;
}
