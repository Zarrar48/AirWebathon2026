namespace NafaFlow.Application;

// Authenticated principal as seen by use cases. BusinessId always comes from the validated principal.
public interface ICurrentUser
{
    Guid UserId { get; }
    Guid BusinessId { get; }
    string Role { get; }
}

public sealed class NafaFlowOptions
{
    public const string Section = "NafaFlow";

    public string PublicBaseUrl { get; set; } = "http://localhost:5173";
    public int OfferExpiryMinutes { get; set; } = 15;
    public bool DemoSeedEnabled { get; set; }
    public string? DataProtectionKeyPath { get; set; }
    public bool RequireSecureCookies { get; set; }
    public int AuthRateLimitPerMinute { get; set; } = 30;
    public int PublicRateLimitPerMinute { get; set; } = 120;
    public int LockTimeoutMs { get; set; } = 10000;
    public string? ContentSecurityPolicy { get; set; }
    public string[] KnownProxies { get; set; } = [];
    public DemoSeedOptions DemoSeed { get; set; } = new();
}

// Synthetic demo accounts are supplied via environment/user-secrets only; never committed.
public sealed class DemoSeedOptions
{
    public string? OwnerEmail { get; set; }
    public string? OwnerPassword { get; set; }
    public string? StaffEmail { get; set; }
    public string? StaffPassword { get; set; }
}

public interface IAuthService
{
    Task<SessionDto> RegisterAsync(RegisterIn input, CancellationToken ct);
    Task<SessionDto> LoginAsync(LoginIn input, CancellationToken ct);
    Task<SessionDto> GetSessionAsync(CancellationToken ct);
    // Cookie revalidation: the account must still exist, be active and keep its role
    Task<bool> IsPrincipalValidAsync(Guid userId, Guid businessId, string role, CancellationToken ct);
    // The signed-in user changes their own password (current password required)
    Task ChangePasswordAsync(ChangePasswordIn input, CancellationToken ct);
}

// Owner-only management of the business's login accounts
public interface IUserService
{
    Task<PageResult<UserDto>> ListAsync(string? q, string? role, bool? active, int? page, int? pageSize, CancellationToken ct);
    Task<UserDto> CreateAsync(UserIn input, CancellationToken ct);
    Task<UserDto> UpdateAsync(Guid id, UserUpdateIn input, CancellationToken ct);
    Task SetPasswordAsync(Guid id, PasswordIn input, CancellationToken ct);
}

public interface IBusinessService
{
    Task<BusinessDto> GetAsync(CancellationToken ct);
    Task<BusinessDto> UpdateAsync(BusinessIn input, CancellationToken ct);
    Task<BusinessDto> UpdateWorkingHoursAsync(WorkingHoursIn input, CancellationToken ct);
}

public interface ICatalogService
{
    Task<PageResult<ServiceDto>> ListServicesAsync(string? q, bool? active, int? page, int? pageSize, CancellationToken ct);
    Task<ServiceDto> CreateServiceAsync(ServiceIn input, CancellationToken ct);
    Task<ServiceDto> UpdateServiceAsync(Guid id, ServiceIn input, CancellationToken ct);
    Task<PageResult<StaffDto>> ListStaffAsync(string? q, bool? active, int? page, int? pageSize, CancellationToken ct);
    Task<StaffDto> CreateStaffAsync(StaffIn input, CancellationToken ct);
    Task<StaffDto> UpdateStaffAsync(Guid id, StaffIn input, CancellationToken ct);
}

public interface ICustomerService
{
    Task<PageResult<CustomerDto>> ListAsync(string? q, bool? active, int? page, int? pageSize, CancellationToken ct);
    Task<CustomerDto> CreateAsync(CustomerIn input, CancellationToken ct);
    Task<CustomerDto> UpdateAsync(Guid id, CustomerIn input, CancellationToken ct);
}

public interface IAppointmentService
{
    Task<PageResult<AppointmentDto>> ListAsync(DateTimeOffset? fromUtc, DateTimeOffset? toUtc, Guid? staffId, string? status, string? q, int? page, int? pageSize, CancellationToken ct);
    Task<AppointmentDto> GetAsync(Guid id, CancellationToken ct);
    Task<AppointmentDto> CreateAsync(AppointmentIn input, CancellationToken ct);
    Task<CancelResult> CancelAsync(Guid id, CancelIn input, CancellationToken ct);
    Task<AppointmentDto> CompleteAsync(Guid id, CancellationToken ct);
    Task<AppointmentDto> NoShowAsync(Guid id, CancellationToken ct);
    Task<AppointmentDto> SetPaymentAsync(Guid id, PaymentIn input, CancellationToken ct);
}

public interface IWaitlistService
{
    Task<PageResult<WaitlistEntryDto>> ListAsync(string? status, Guid? serviceId, string? q, int? page, int? pageSize, CancellationToken ct);
    Task<WaitlistEntryDto> CreateAsync(WaitlistIn input, CancellationToken ct);
    Task<WaitlistEntryDto> UpdateAsync(Guid id, WaitlistIn input, CancellationToken ct);
    Task<WaitlistEntryDto> WithdrawAsync(Guid id, CancellationToken ct);
}

public interface IRecoveryService
{
    Task<PageResult<CaseDto>> ListAsync(string? status, DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize, CancellationToken ct);
    Task<CaseDto> GetAsync(Guid id, CancellationToken ct);
    Task<IReadOnlyList<CandidateDto>> GetCandidatesAsync(Guid id, CancellationToken ct);
    Task<IReadOnlyList<OfferSummaryDto>> GetOffersAsync(Guid id, CancellationToken ct);
    Task<OfferCreatedDto> CreateOfferAsync(Guid id, OfferIn input, CancellationToken ct);
    Task<CaseDto> CloseAsync(Guid id, CloseIn input, CancellationToken ct);
}

public interface IPublicOfferService
{
    Task<PublicOfferDto> GetAsync(string token, CancellationToken ct);
    Task<PublicDecisionDto> AcceptAsync(string token, CancellationToken ct);
    Task<PublicDecisionDto> DeclineAsync(string token, CancellationToken ct);
}

public interface IDashboardService
{
    Task<DashboardDto> GetAsync(DateTimeOffset? fromUtc, DateTimeOffset? toUtc, CancellationToken ct);
}

// Rule-based cancellation / no-show risk and the business's own cancellation patterns. Read-only; never mutates state.
public interface ICancellationRiskService
{
    Task<PageResult<AppointmentRiskDto>> ListRiskAsync(DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize, CancellationToken ct);
    Task<CancellationPatternsDto> GetPatternsAsync(CancellationToken ct);
}

// Readiness probe for GET /health; implementations must never throw or expose failure details
public interface IDatabaseProbe
{
    Task<bool> IsReadyAsync(CancellationToken ct);
}
