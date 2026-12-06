namespace NafaFlow.Application;

// Customer portal contract. Customers authenticate with their own cookie scheme and role ("customer");
// they never share a session or policy with owner/staff. Fields are limited to what the customer should see.

public sealed record PortalInviteCreatedDto(string InviteUrl, DateTimeOffset ExpiresAtUtc);

// Public-safe invite summary: business name and the customer's first name only
public sealed record PortalInviteDto(string BusinessName, string CustomerFirstName, bool RequiresEmail, DateTimeOffset ExpiresAtUtc);

public sealed record PortalAcceptIn(string? Password, string? Email);
public sealed record PortalLoginIn(string? Email, string? Password);
public sealed record PortalCancelIn(string? Reason);

public sealed record PortalBusinessDto(Guid Id, string Name, string CustomerFirstName);
public sealed record PortalSessionDto(string Email, IReadOnlyList<PortalBusinessDto> Businesses);

public sealed record PortalAppointmentDto(
    Guid Id, string BusinessName, string ServiceName, string StaffFirstName,
    DateTimeOffset StartAtUtc, DateTimeOffset EndAtUtc, decimal Price, string Currency, string Status, bool CanCancel, string PaymentStatus);

// Result of a successful login/accept: the id goes into the cookie, the session goes to the client
public sealed record PortalSignIn(Guid AccountId, PortalSessionDto Session);

public interface IPortalService
{
    // Staff/owner (tenant-scoped through ICurrentUser)
    Task<PortalInviteCreatedDto> CreateInviteAsync(Guid customerId, CancellationToken ct);

    // Public (token-addressed)
    Task<PortalInviteDto> GetInviteAsync(string token, CancellationToken ct);
    Task<PortalSignIn> AcceptInviteAsync(string token, PortalAcceptIn input, CancellationToken ct);

    // Customer session
    Task<PortalSignIn> LoginAsync(PortalLoginIn input, CancellationToken ct);
    Task<PortalSessionDto> GetSessionAsync(CancellationToken ct);
    Task<PageResult<PortalAppointmentDto>> ListAppointmentsAsync(string? scope, int? page, int? pageSize, CancellationToken ct);
    Task<PortalAppointmentDto> CancelAppointmentAsync(Guid id, PortalCancelIn input, CancellationToken ct);

    // Cookie revalidation: the account must still exist and be active
    Task<bool> IsAccountValidAsync(Guid accountId, CancellationToken ct);
}
