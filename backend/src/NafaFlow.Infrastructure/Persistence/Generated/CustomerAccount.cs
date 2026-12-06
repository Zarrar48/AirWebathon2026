using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class CustomerAccount
{
    public Guid Id { get; set; }

    public string Email { get; set; } = null!;

    public string NormalizedEmail { get; set; } = null!;

    public string PasswordHash { get; set; } = null!;

    public bool IsActive { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public virtual ICollection<CustomerAccountLink> CustomerAccountLinks { get; set; } = new List<CustomerAccountLink>();

    public virtual ICollection<PortalInvite> PortalInvites { get; set; } = new List<PortalInvite>();
}
