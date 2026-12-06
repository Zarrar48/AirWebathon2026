using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using NafaFlow.API.Http;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Services;

namespace NafaFlow.API.Endpoints;

// Customer portal. Separate cookie scheme ("CustomerPortal", path-scoped to /api/v1/portal) and role ("customer"):
// a customer cookie is never even sent to staff endpoints and staff cookies are ignored on portal routes.
public static class PortalAuth
{
    public const string Scheme = "CustomerPortal";
    public const string Policy = "Customer";
    public const string CookieName = "nafaflow.portal";
    public const string PathBase = "/api/v1/portal";

    public static AuthenticationBuilder AddCustomerPortalCookie(this AuthenticationBuilder builder, CookieSecurePolicy secure)
        => builder.AddCookie(Scheme, o =>
        {
            o.Cookie.Name = CookieName;
            o.Cookie.Path = PathBase;
            o.Cookie.HttpOnly = true;
            o.Cookie.SameSite = SameSiteMode.Lax;
            o.Cookie.SecurePolicy = secure;
            o.ExpireTimeSpan = TimeSpan.FromHours(8);
            o.SlidingExpiration = false;
            o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
            // Revalidate on every request: a deactivated account loses access immediately
            o.Events.OnValidatePrincipal = async ctx =>
            {
                var ok = Guid.TryParse(ctx.Principal?.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var accountId)
                    && ctx.Principal?.FindFirst(ClaimTypes.Role)?.Value == PortalRules.CustomerRole
                    && await ctx.HttpContext.RequestServices.GetRequiredService<IPortalService>()
                        .IsAccountValidAsync(accountId, ctx.HttpContext.RequestAborted);
                if (!ok) ctx.RejectPrincipal();
            };
        });

    public static void ConfigurePolicy(Microsoft.AspNetCore.Authorization.AuthorizationPolicyBuilder p) => p
        .RequireAuthenticatedUser()
        .RequireRole(PortalRules.CustomerRole)
        // Only a principal issued by the portal scheme counts; the staff cookie can never satisfy this policy
        .RequireAssertion(c => c.User.Identities.Any(i => i.IsAuthenticated && i.AuthenticationType == Scheme));

    // On portal routes HttpContext.User is the portal principal (or anonymous), never the staff session. This also keeps
    // antiforgery tokens bound to the right identity. Everywhere else the default (staff) scheme applies unchanged.
    public static IApplicationBuilder UsePortalPrincipal(this IApplicationBuilder app) => app.Use(async (ctx, next) =>
    {
        if (ctx.Request.Path.StartsWithSegments(PathBase))
        {
            var result = await ctx.AuthenticateAsync(Scheme);
            ctx.User = result.Succeeded ? result.Principal! : new ClaimsPrincipal(new ClaimsIdentity());
        }
        await next();
    });

    public static Task SignInAsync(HttpContext ctx, Guid accountId)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, accountId.ToString()),
            new Claim(ClaimTypes.Role, PortalRules.CustomerRole),
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme));
        return ctx.SignInAsync(Scheme, principal, new AuthenticationProperties { IsPersistent = false });
    }
}

// Validated customer account id from the portal cookie. Never taken from request data.
public sealed class HttpCurrentAccount(IHttpContextAccessor accessor) : ICurrentAccountAccessor
{
    public Guid RequireAccountId()
    {
        var user = accessor.HttpContext?.User;
        if (user?.Identities.Any(i => i.IsAuthenticated && i.AuthenticationType == PortalAuth.Scheme) != true
            || user.FindFirstValue(ClaimTypes.Role) != PortalRules.CustomerRole
            || !Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id))
            throw new UnauthorizedAppException();
        return id;
    }
}

public static class PortalEndpoints
{
    public static void MapPortal(this IEndpointRouteBuilder api)
    {
        // Staff/owner: create a single-use invite link for one of the business's customers (nothing is sent)
        api.MapPost("/customers/{id:guid}/portal-invite", async (Guid id, IPortalService s, CancellationToken ct) =>
            {
                var created = await s.CreateInviteAsync(id, ct);
                return Results.Created($"/api/v1/customers/{id}", created);
            }).RequireAuthorization("Member").WithName("createPortalInvite").Produces<PortalInviteCreatedDto>(201);

        // Public, token-addressed: rate limited, never cached
        var invites = api.MapGroup("/portal/invites").RequireRateLimiting("public");
        invites.MapGet("/{token}", async (string token, IPortalService s, CancellationToken ct) => Results.Ok(await s.GetInviteAsync(token, ct)))
            .WithName("getPortalInvite").Produces<PortalInviteDto>();
        invites.MapPost("/{token}/accept", async (string token, PortalAcceptIn? body, IPortalService s, HttpContext ctx, CancellationToken ct) =>
            {
                var signIn = await s.AcceptInviteAsync(token, body ?? new PortalAcceptIn(null, null), ct);
                await PortalAuth.SignInAsync(ctx, signIn.AccountId);
                return Results.Ok(signIn.Session);
            }).RequireRateLimiting("auth").WithName("acceptPortalInvite").Produces<PortalSessionDto>();

        // Customer session
        api.MapGet("/portal/auth/csrf", (HttpContext ctx, IAntiforgery antiforgery) =>
                Results.Ok(new CsrfDto(antiforgery.GetAndStoreTokens(ctx).RequestToken!)))
            .WithName("getPortalCsrfToken").Produces<CsrfDto>();
        api.MapPost("/portal/auth/login", async (PortalLoginIn? body, IPortalService s, HttpContext ctx, CancellationToken ct) =>
            {
                var signIn = await s.LoginAsync(body ?? new PortalLoginIn(null, null), ct);
                await PortalAuth.SignInAsync(ctx, signIn.AccountId);
                return Results.Ok(signIn.Session);
            }).RequireRateLimiting("auth").WithName("portalLogin").Produces<PortalSessionDto>();
        api.MapPost("/portal/auth/logout", async (HttpContext ctx) =>
            {
                await ctx.SignOutAsync(PortalAuth.Scheme);
                return Results.NoContent();
            }).RequireAuthorization(PortalAuth.Policy).WithName("portalLogout").Produces(204);

        var portal = api.MapGroup("/portal").RequireAuthorization(PortalAuth.Policy);
        portal.MapGet("/me", async (IPortalService s, CancellationToken ct) => Results.Ok(await s.GetSessionAsync(ct)))
            .WithName("getPortalSession").Produces<PortalSessionDto>();
        portal.MapGet("/appointments", async (string? scope, int? page, int? pageSize, IPortalService s, CancellationToken ct) =>
                Results.Ok(await s.ListAppointmentsAsync(scope, page, pageSize, ct)))
            .WithName("listPortalAppointments").Produces<PageResult<PortalAppointmentDto>>();
        portal.MapPost("/appointments/{id:guid}/cancel", async (Guid id, PortalCancelIn? body, IPortalService s, CancellationToken ct) =>
                Results.Ok(await s.CancelAppointmentAsync(id, body ?? new PortalCancelIn(null), ct)))
            .WithName("cancelPortalAppointment").Produces<PortalAppointmentDto>();
    }
}
