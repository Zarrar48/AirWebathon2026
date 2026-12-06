namespace NafaFlow.Application;

// API contract DTOs. Serialized camelCase; enums as exact lowerCamelCase strings.
// Request records use nullable members so missing fields surface as validation errors, not silent defaults.

public sealed record PageResult<T>(IReadOnlyList<T> Items, int TotalCount, int Page, int PageSize);

// LogoVersion: short content hash of the business logo for cache busting, null when there is no logo
// WorkStart/WorkEnd: the business's daily working window as "HH:mm" in its own (PKT) time; new bookings must fit inside it
public sealed record BusinessDto(Guid Id, string Name, string TimeZone, string Currency, string? LogoVersion, string WorkStart, string WorkEnd);
public sealed record WorkingHoursIn(string? Start, string? End);
public sealed record SessionUserDto(Guid Id, string Name, string Email, string Role);
public sealed record SessionDto(SessionUserDto User, BusinessDto Business);

public sealed record RegisterIn(string? BusinessName, string? Name, string? Email, string? Password);
public sealed record LoginIn(string? Email, string? Password);
public sealed record BusinessIn(string? Name);

public sealed record ServiceIn(string? Name, int? DurationMinutes, decimal? Price, bool? IsActive);
public sealed record ServiceDto(Guid Id, string Name, int DurationMinutes, decimal Price, bool IsActive);

public sealed record StaffIn(string? Name, bool? IsActive);
public sealed record StaffDto(Guid Id, string Name, bool IsActive);

public sealed record UserDto(Guid Id, string Name, string Email, string Role, bool IsActive, DateTimeOffset CreatedAtUtc, bool IsCurrent);
public sealed record UserIn(string? Name, string? Email, string? Role, string? Password);
public sealed record UserUpdateIn(string? Name, string? Role, bool? IsActive);
public sealed record PasswordIn(string? Password);
public sealed record ChangePasswordIn(string? CurrentPassword, string? NewPassword);

public sealed record CustomerIn(string? Name, string? Email, string? Phone, bool? IsActive = null);
public sealed record CustomerDto(Guid Id, string Name, string? Email, string? Phone, bool IsActive);

public sealed record AppointmentIn(Guid? CustomerId, Guid? StaffId, Guid? ServiceId, DateTimeOffset? StartAtUtc, string? Notes);
public sealed record AppointmentDto(
    Guid Id, Guid CustomerId, Guid StaffId, Guid ServiceId,
    string CustomerName, string StaffName, string ServiceName,
    DateTimeOffset StartAtUtc, DateTimeOffset EndAtUtc, decimal Price, string Status,
    string? Notes, string? CancelReason, DateTimeOffset? CancelledAtUtc, Guid? RecoveryCaseId,
    string PaymentStatus, DateTimeOffset? PaidAtUtc);

public sealed record PaymentIn(bool? Paid);

public sealed record CancelIn(string? Reason);
public sealed record CancelResult(AppointmentDto Appointment, CaseDto RecoveryCase);

public sealed record WaitlistIn(
    Guid? CustomerId, Guid? ServiceId, Guid? PreferredStaffId,
    DateTimeOffset? AvailableFromUtc, DateTimeOffset? AvailableToUtc,
    bool? ConsentToContact, string? Priority);
public sealed record WaitlistEntryDto(
    Guid Id, Guid CustomerId, Guid ServiceId, string CustomerName, string ServiceName,
    Guid? PreferredStaffId, string? PreferredStaffName,
    DateTimeOffset AvailableFromUtc, DateTimeOffset AvailableToUtc, DateTimeOffset CreatedAtUtc,
    bool ConsentToContact, string Priority, string Status);

public sealed record CaseDto(
    Guid Id, Guid OriginalAppointmentId, Guid? ReplacementAppointmentId,
    string CustomerName, string ServiceName, string StaffName,
    DateTimeOffset StartAtUtc, DateTimeOffset EndAtUtc, decimal Price, string Status,
    Guid? ActiveOfferId, DateTimeOffset? ActiveOfferExpiresAtUtc, string? CloseReason);

public sealed record CandidateDto(
    Guid WaitlistEntryId, Guid CustomerId, string CustomerName, int Score,
    IReadOnlyList<string> Reasons, DateTimeOffset CreatedAtUtc);

public sealed record OfferSummaryDto(
    Guid Id, Guid WaitlistEntryId, string CustomerName, int Score, string Status,
    DateTimeOffset ExpiresAtUtc, DateTimeOffset? RespondedAtUtc);

public sealed record OfferIn(Guid? WaitlistEntryId);
public sealed record CloseIn(string? Reason);
public sealed record OfferCreatedDto(OfferSummaryDto Offer, string OfferUrl, CaseDto Case);

public sealed record PublicOfferDto(
    string BusinessName, string ServiceName, string StaffName,
    DateTimeOffset StartAtUtc, DateTimeOffset EndAtUtc, DateTimeOffset ExpiresAtUtc,
    decimal Price, string Currency, string Status, bool HasLogo = false);

public sealed record PublicDecisionDto(
    string Status, Guid? AppointmentId, string BusinessName, string ServiceName, DateTimeOffset StartAtUtc);

public sealed record DashboardDto(
    DateTimeOffset FromUtc, DateTimeOffset ToUtc, string Currency,
    decimal ConfirmedBookingValue, decimal CompletedBookingValue, decimal AtRiskValue,
    decimal RecoveredBookingValue, decimal RealizedRecoveredValue, decimal LostValue, decimal CancelledValue,
    decimal RecoveryRate, int ConfirmedCount, int CancelledCount, int OpenCaseCount,
    int RecoveredCaseCount, int EligibleCaseCount);

// Rule-based cancellation / no-show risk (not a model). score and level are null when state is notEnoughHistory.
public sealed record RiskDto(string State, int? Score, string? Level, IReadOnlyList<string> Reasons);
public sealed record AppointmentRiskDto(
    Guid AppointmentId, Guid CustomerId, string CustomerName, string ServiceName, string StaffName,
    DateTimeOffset StartAtUtc, DateTimeOffset EndAtUtc, DateTimeOffset BookedAtUtc, RiskDto Risk);

public sealed record PatternBucketDto(int Total, int Cancelled, int NoShow, int Completed, decimal CancellationRate, bool EnoughData);
public sealed record WeekdayPatternDto(string Weekday, int Total, int Cancelled, int NoShow, int Completed, decimal CancellationRate, bool EnoughData);
public sealed record HourPatternDto(int Hour, int Total, int Cancelled, int NoShow, int Completed, decimal CancellationRate, bool EnoughData);
public sealed record ServicePatternDto(Guid ServiceId, string ServiceName, int Total, int Cancelled, int NoShow, int Completed, decimal CancellationRate, bool EnoughData);
public sealed record SlotPatternDto(string Weekday, int Hour, int Total, int Cancelled, decimal CancellationRate);
public sealed record CancellationPatternsDto(
    DateTimeOffset LookbackFromUtc, DateTimeOffset AsOfUtc, int LookbackDays, int MinSample, PatternBucketDto Overall,
    IReadOnlyList<WeekdayPatternDto> ByWeekday, IReadOnlyList<HourPatternDto> ByHour,
    IReadOnlyList<ServicePatternDto> ByService, IReadOnlyList<SlotPatternDto> TopSlots);
