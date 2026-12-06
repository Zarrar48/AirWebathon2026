using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class WaitlistEntry
{
    public Guid Id { get; set; }

    public Guid BusinessId { get; set; }

    public Guid CustomerId { get; set; }

    public Guid ServiceId { get; set; }

    public Guid? PreferredStaffId { get; set; }

    public DateTimeOffset AvailableFromUtc { get; set; }

    public DateTimeOffset AvailableToUtc { get; set; }

    public bool ConsentToContact { get; set; }

    public string Priority { get; set; } = null!;

    public string Status { get; set; } = null!;

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public byte[] RowVersion { get; set; } = null!;

    public virtual Business Business { get; set; } = null!;

    public virtual Customer Customer { get; set; } = null!;

    public virtual ICollection<RecoveryOffer> RecoveryOffers { get; set; } = new List<RecoveryOffer>();

    public virtual Service Service { get; set; } = null!;

    public virtual StaffMember? StaffMember { get; set; }
}
