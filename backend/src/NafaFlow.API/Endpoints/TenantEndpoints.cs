using NafaFlow.Application;

namespace NafaFlow.API.Endpoints;

// Authenticated, tenant-scoped endpoints. Role policy: "Member" = owner|manager|staff, "Manager" = owner|manager, "Owner" = owner only.
public static class TenantEndpoints
{
    public static void MapTenant(this IEndpointRouteBuilder api)
    {
        var secured = api.MapGroup("").RequireAuthorization("Member");

        secured.MapGet("/business", async (IBusinessService s, CancellationToken ct) => Results.Ok(await s.GetAsync(ct)))
            .WithName("getBusiness").Produces<BusinessDto>();
        secured.MapPut("/business", async (BusinessIn? body, IBusinessService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateAsync(body ?? new BusinessIn(null), ct)))
            .RequireAuthorization("Owner").WithName("updateBusiness").Produces<BusinessDto>();
        secured.MapPut("/business/working-hours", async (WorkingHoursIn? body, IBusinessService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateWorkingHoursAsync(body ?? new WorkingHoursIn(null, null), ct)))
            .RequireAuthorization("Owner").WithName("updateBusinessWorkingHours").Produces<BusinessDto>();

        // Services
        secured.MapGet("/services", async (string? q, bool? active, int? page, int? pageSize, ICatalogService s, CancellationToken ct) =>
                Results.Ok(await s.ListServicesAsync(q, active, page, pageSize, ct)))
            .WithName("listServices").Produces<PageResult<ServiceDto>>();
        secured.MapPost("/services", async (ServiceIn? body, ICatalogService s, CancellationToken ct) =>
            {
                var created = await s.CreateServiceAsync(body ?? new ServiceIn(null, null, null, null), ct);
                return Results.Created($"/api/v1/services/{created.Id}", created);
            }).RequireAuthorization("Manager").WithName("createService").Produces<ServiceDto>(201);
        secured.MapPut("/services/{id:guid}", async (Guid id, ServiceIn? body, ICatalogService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateServiceAsync(id, body ?? new ServiceIn(null, null, null, null), ct)))
            .RequireAuthorization("Manager").WithName("updateService").Produces<ServiceDto>();

        // Staff
        secured.MapGet("/staff", async (string? q, bool? active, int? page, int? pageSize, ICatalogService s, CancellationToken ct) =>
                Results.Ok(await s.ListStaffAsync(q, active, page, pageSize, ct)))
            .WithName("listStaff").Produces<PageResult<StaffDto>>();
        secured.MapPost("/staff", async (StaffIn? body, ICatalogService s, CancellationToken ct) =>
            {
                var created = await s.CreateStaffAsync(body ?? new StaffIn(null, null), ct);
                return Results.Created($"/api/v1/staff/{created.Id}", created);
            }).RequireAuthorization("Manager").WithName("createStaff").Produces<StaffDto>(201);
        secured.MapPut("/staff/{id:guid}", async (Guid id, StaffIn? body, ICatalogService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateStaffAsync(id, body ?? new StaffIn(null, null), ct)))
            .RequireAuthorization("Manager").WithName("updateStaff").Produces<StaffDto>();

        // Customers
        secured.MapGet("/customers", async (string? q, bool? active, int? page, int? pageSize, ICustomerService s, CancellationToken ct) =>
                Results.Ok(await s.ListAsync(q, active, page, pageSize, ct)))
            .WithName("listCustomers").Produces<PageResult<CustomerDto>>();
        secured.MapPost("/customers", async (CustomerIn? body, ICustomerService s, CancellationToken ct) =>
            {
                var created = await s.CreateAsync(body ?? new CustomerIn(null, null, null, null), ct);
                return Results.Created($"/api/v1/customers/{created.Id}", created);
            }).WithName("createCustomer").Produces<CustomerDto>(201);
        secured.MapPut("/customers/{id:guid}", async (Guid id, CustomerIn? body, ICustomerService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateAsync(id, body ?? new CustomerIn(null, null, null, null), ct)))
            .WithName("updateCustomer").Produces<CustomerDto>();

        // Appointments
        secured.MapGet("/appointments", async (DateTimeOffset? fromUtc, DateTimeOffset? toUtc, Guid? staffId, string? status, string? q,
                int? page, int? pageSize, IAppointmentService s, CancellationToken ct) =>
                Results.Ok(await s.ListAsync(fromUtc, toUtc, staffId, status, q, page, pageSize, ct)))
            .WithName("listAppointments").Produces<PageResult<AppointmentDto>>();
        secured.MapGet("/appointments/{id:guid}", async (Guid id, IAppointmentService s, CancellationToken ct) =>
                Results.Ok(await s.GetAsync(id, ct)))
            .WithName("getAppointment").Produces<AppointmentDto>();
        secured.MapPost("/appointments", async (AppointmentIn? body, IAppointmentService s, CancellationToken ct) =>
            {
                var created = await s.CreateAsync(body ?? new AppointmentIn(null, null, null, null, null), ct);
                return Results.Created($"/api/v1/appointments/{created.Id}", created);
            }).WithName("createAppointment").Produces<AppointmentDto>(201);
        secured.MapPost("/appointments/{id:guid}/cancel", async (Guid id, CancelIn? body, IAppointmentService s, CancellationToken ct) =>
                Results.Ok(await s.CancelAsync(id, body ?? new CancelIn(null), ct)))
            .WithName("cancelAppointment").Produces<CancelResult>();
        secured.MapPost("/appointments/{id:guid}/complete", async (Guid id, IAppointmentService s, CancellationToken ct) =>
                Results.Ok(await s.CompleteAsync(id, ct)))
            .WithName("completeAppointment").Produces<AppointmentDto>();
        secured.MapPost("/appointments/{id:guid}/no-show", async (Guid id, IAppointmentService s, CancellationToken ct) =>
                Results.Ok(await s.NoShowAsync(id, ct)))
            .WithName("markAppointmentNoShow").Produces<AppointmentDto>();

        secured.MapPost("/appointments/{id:guid}/payment", async (Guid id, PaymentIn? body, IAppointmentService s, CancellationToken ct) =>
                Results.Ok(await s.SetPaymentAsync(id, body ?? new PaymentIn(null), ct)))
            .WithName("setAppointmentPayment").Produces<AppointmentDto>();

        // Waitlist
        secured.MapGet("/waitlist", async (string? status, Guid? serviceId, string? q, int? page, int? pageSize, IWaitlistService s, CancellationToken ct) =>
                Results.Ok(await s.ListAsync(status, serviceId, q, page, pageSize, ct)))
            .WithName("listWaitlist").Produces<PageResult<WaitlistEntryDto>>();
        secured.MapPost("/waitlist", async (WaitlistIn? body, IWaitlistService s, CancellationToken ct) =>
            {
                var created = await s.CreateAsync(body ?? new WaitlistIn(null, null, null, null, null, null, null), ct);
                return Results.Created($"/api/v1/waitlist/{created.Id}", created);
            }).WithName("createWaitlistEntry").Produces<WaitlistEntryDto>(201);
        secured.MapPut("/waitlist/{id:guid}", async (Guid id, WaitlistIn? body, IWaitlistService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateAsync(id, body ?? new WaitlistIn(null, null, null, null, null, null, null), ct)))
            .WithName("updateWaitlistEntry").Produces<WaitlistEntryDto>();
        secured.MapPost("/waitlist/{id:guid}/withdraw", async (Guid id, IWaitlistService s, CancellationToken ct) =>
                Results.Ok(await s.WithdrawAsync(id, ct)))
            .WithName("withdrawWaitlistEntry").Produces<WaitlistEntryDto>();

        // Recovery
        secured.MapGet("/recovery", async (string? status, DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize,
                IRecoveryService s, CancellationToken ct) => Results.Ok(await s.ListAsync(status, fromUtc, toUtc, page, pageSize, ct)))
            .WithName("listRecoveryCases").Produces<PageResult<CaseDto>>();
        secured.MapGet("/recovery/{id:guid}", async (Guid id, IRecoveryService s, CancellationToken ct) => Results.Ok(await s.GetAsync(id, ct)))
            .WithName("getRecoveryCase").Produces<CaseDto>();
        secured.MapGet("/recovery/{id:guid}/candidates", async (Guid id, IRecoveryService s, CancellationToken ct) =>
                Results.Ok(await s.GetCandidatesAsync(id, ct)))
            .WithName("listRecoveryCandidates").Produces<IReadOnlyList<CandidateDto>>();
        secured.MapGet("/recovery/{id:guid}/offers", async (Guid id, IRecoveryService s, CancellationToken ct) =>
                Results.Ok(await s.GetOffersAsync(id, ct)))
            .WithName("listRecoveryOffers").Produces<IReadOnlyList<OfferSummaryDto>>();
        secured.MapPost("/recovery/{id:guid}/offers", async (Guid id, OfferIn? body, IRecoveryService s, CancellationToken ct) =>
            {
                var created = await s.CreateOfferAsync(id, body ?? new OfferIn(null), ct);
                return Results.Created($"/api/v1/recovery/{id}/offers", created);
            }).WithName("createRecoveryOffer").Produces<OfferCreatedDto>(201);
        secured.MapPost("/recovery/{id:guid}/close", async (Guid id, CloseIn? body, IRecoveryService s, CancellationToken ct) =>
                Results.Ok(await s.CloseAsync(id, body ?? new CloseIn(null), ct)))
            .WithName("closeRecoveryCase").Produces<CaseDto>();

        secured.MapGet("/dashboard", async (DateTimeOffset? fromUtc, DateTimeOffset? toUtc, IDashboardService s, CancellationToken ct) =>
                Results.Ok(await s.GetAsync(fromUtc, toUtc, ct)))
            .WithName("getDashboard").Produces<DashboardDto>();

        // Rule-based cancellation risk (no model); read-only for owner and staff
        secured.MapGet("/appointments/risk", async (DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize,
                ICancellationRiskService s, CancellationToken ct) => Results.Ok(await s.ListRiskAsync(fromUtc, toUtc, page, pageSize, ct)))
            .WithName("listAppointmentRisk").Produces<PageResult<AppointmentRiskDto>>();
        secured.MapGet("/insights/cancellation-patterns", async (ICancellationRiskService s, CancellationToken ct) =>
                Results.Ok(await s.GetPatternsAsync(ct)))
            .WithName("getCancellationPatterns").Produces<CancellationPatternsDto>();
    }

    // Token-addressed customer response: no session, rate limited, never cached
    public static void MapPublic(this IEndpointRouteBuilder api)
    {
        var pub = api.MapGroup("/public/offers").RequireRateLimiting("public");
        pub.MapGet("/{token}", async (string token, IPublicOfferService s, CancellationToken ct) => Results.Ok(await s.GetAsync(token, ct)))
            .WithName("getPublicOffer").Produces<PublicOfferDto>();
        pub.MapPost("/{token}/accept", async (string token, IPublicOfferService s, CancellationToken ct) => Results.Ok(await s.AcceptAsync(token, ct)))
            .WithName("acceptPublicOffer").Produces<PublicDecisionDto>();
        pub.MapPost("/{token}/decline", async (string token, IPublicOfferService s, CancellationToken ct) => Results.Ok(await s.DeclineAsync(token, ct)))
            .WithName("declinePublicOffer").Produces<PublicDecisionDto>();
    }
}
