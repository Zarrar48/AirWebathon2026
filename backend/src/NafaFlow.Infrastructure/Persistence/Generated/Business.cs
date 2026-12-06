using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class Business
{
    public Guid Id { get; set; }

    public string Name { get; set; } = null!;

    public string TimeZone { get; set; } = null!;

    public string Currency { get; set; } = null!;

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public short WorkStartMinute { get; set; }

    public short WorkEndMinute { get; set; }

    public virtual ICollection<Appointment> Appointments { get; set; } = new List<Appointment>();

    public virtual BusinessLogo? BusinessLogo { get; set; }

    public virtual ICollection<CustomerAccountLink> CustomerAccountLinks { get; set; } = new List<CustomerAccountLink>();

    public virtual ICollection<Customer> Customers { get; set; } = new List<Customer>();

    public virtual ICollection<PortalInvite> PortalInvites { get; set; } = new List<PortalInvite>();

    public virtual ICollection<RecoveryCase> RecoveryCases { get; set; } = new List<RecoveryCase>();

    public virtual ICollection<RecoveryOffer> RecoveryOffers { get; set; } = new List<RecoveryOffer>();

    public virtual ICollection<Service> Services { get; set; } = new List<Service>();

    public virtual ICollection<StaffMember> StaffMembers { get; set; } = new List<StaffMember>();

    public virtual ICollection<User> Users { get; set; } = new List<User>();

    public virtual ICollection<WaitlistEntry> WaitlistEntries { get; set; } = new List<WaitlistEntry>();
}
