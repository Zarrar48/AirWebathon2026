using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class RecoveryCase
{
    public Guid Id { get; set; }

    public Guid BusinessId { get; set; }

    public Guid OriginalAppointmentId { get; set; }

    public Guid? ReplacementAppointmentId { get; set; }

    public string Status { get; set; } = null!;

    public DateTimeOffset? ClosedAtUtc { get; set; }

    public string? CloseReason { get; set; }

    public string? CloseReasonCode { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public byte[] RowVersion { get; set; } = null!;

    public virtual Appointment Appointment { get; set; } = null!;

    public virtual Appointment? AppointmentNavigation { get; set; }

    public virtual ICollection<Appointment> Appointments { get; set; } = new List<Appointment>();

    public virtual Business Business { get; set; } = null!;

    public virtual ICollection<RecoveryOffer> RecoveryOffers { get; set; } = new List<RecoveryOffer>();
}
