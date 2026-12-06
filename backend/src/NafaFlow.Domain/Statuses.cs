namespace NafaFlow.Domain;

// Exact lowerCamelCase values stored in SQL and exposed in the API contract.
public static class AppointmentStatus
{
    public const string Confirmed = "confirmed";
    public const string Cancelled = "cancelled";
    public const string Completed = "completed";
    public const string NoShow = "noShow";

    public static readonly string[] All = [Confirmed, Cancelled, Completed, NoShow];
    // Statuses that occupy the calendar (cancelled / noShow free the slot)
    public static readonly string[] Occupying = [Confirmed, Completed];
}

// Staff-recorded payment state of an appointment. "paid" means staff marked it paid; nothing is processed or verified.
public static class PaymentStatus
{
    public const string Unpaid = "unpaid";
    public const string Paid = "paid";

    public static readonly string[] All = [Unpaid, Paid];
}

public static class WaitlistStatus
{
    public const string Waiting = "waiting";
    public const string Booked = "booked";
    public const string Withdrawn = "withdrawn";

    public static readonly string[] All = [Waiting, Booked, Withdrawn];
}

public static class WaitlistPriority
{
    public const string Normal = "normal";
    public const string High = "high";

    public static readonly string[] All = [Normal, High];
}

public static class CaseStatus
{
    public const string Open = "open";
    public const string Offered = "offered";
    public const string Recovered = "recovered";
    public const string Expired = "expired";
    public const string Closed = "closed";

    public static readonly string[] All = [Open, Offered, Recovered, Expired, Closed];
}

public static class OfferStatus
{
    public const string Pending = "pending";
    public const string Accepted = "accepted";
    public const string Declined = "declined";
    public const string Expired = "expired";
    public const string Revoked = "revoked";
}

public static class UserRole
{
    public const string Owner = "owner";      // the business admin: users, settings, everything below
    public const string Manager = "manager";  // also edits services and the team roster
    public const string Staff = "staff";      // day-to-day work: customers, appointments, waitlist, recovery
    public static readonly IReadOnlyList<string> All = [Owner, Manager, Staff];
}

// Internal close codes (never serialized to public DTOs)
public static class CloseReasonCode
{
    public const string ManualFill = "manualFill";
    public const string ReplacementCancelled = "replacementCancelled";
    public const string ReplacementNoShow = "replacementNoShow";
    public const string ManualClose = "manualClose";
}
