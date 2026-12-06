using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class Appointment
{
    public Guid Id { get; set; }

    public Guid BusinessId { get; set; }

    public Guid CustomerId { get; set; }

    public Guid StaffId { get; set; }

    public Guid ServiceId { get; set; }

    public DateTimeOffset StartAtUtc { get; set; }

    public DateTimeOffset EndAtUtc { get; set; }

    public decimal Price { get; set; }

    public string Status { get; set; } = null!;

    public string? Notes { get; set; }

    public string? CancelReason { get; set; }

    public DateTimeOffset? CancelledAtUtc { get; set; }

    public Guid? RecoveryCaseId { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public byte[] RowVersion { get; set; } = null!;

    public string PaymentStatus { get; set; } = null!;

    public DateTimeOffset? PaidAtUtc { get; set; }

    public virtual Business Business { get; set; } = null!;

    public virtual Customer Customer { get; set; } = null!;

    public virtual RecoveryCase? RecoveryCase { get; set; }

    public virtual ICollection<RecoveryCase> RecoveryCaseAppointmentNavigations { get; set; } = new List<RecoveryCase>();

    public virtual ICollection<RecoveryCase> RecoveryCaseAppointments { get; set; } = new List<RecoveryCase>();

    public virtual Service Service { get; set; } = null!;

    public virtual StaffMember StaffMember { get; set; } = null!;
}
