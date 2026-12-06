using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using NafaFlow.API.Http;
using NafaFlow.Application;

namespace NafaFlow.API.Endpoints;

public sealed record CsrfDto(string CsrfToken);

public static class AuthEndpoints
{
    public static void MapAuth(this IEndpointRouteBuilder api)
    {
        api.MapGet("/health", async (IDatabaseProbe probe, CancellationToken ct) =>
            await probe.IsReadyAsync(ct)
                ? Results.Ok(new { status = "healthy" })
                : Results.Problem(statusCode: 503, title: "Service unavailable", detail: "The database is not ready.")
        ).WithName("getHealth").Produces(200).ProducesProblem(503);

        // Issues the antiforgery cookie and the request token; call again after login/logout/register
        api.MapGet("/auth/csrf", (HttpContext ctx, IAntiforgery antiforgery) =>
        {
            var tokens = antiforgery.GetAndStoreTokens(ctx);
            return Results.Ok(new CsrfDto(tokens.RequestToken!));
        }).WithName("getCsrfToken").Produces<CsrfDto>();

        api.MapPost("/auth/register", async (RegisterIn? body, IAuthService auth, HttpContext ctx, CancellationToken ct) =>
        {
            var session = await auth.RegisterAsync(body ?? new RegisterIn(null, null, null, null), ct);
            await SignInAsync(ctx, session);
            return Results.Created("/api/v1/auth/me", session);
        }).RequireRateLimiting("auth").WithName("register").Produces<SessionDto>(201);

        api.MapPost("/auth/login", async (LoginIn? body, IAuthService auth, HttpContext ctx, CancellationToken ct) =>
        {
            var session = await auth.LoginAsync(body ?? new LoginIn(null, null), ct);
            await SignInAsync(ctx, session);
            return Results.Ok(session);
        }).RequireRateLimiting("auth").WithName("login").Produces<SessionDto>();

        api.MapGet("/auth/me", async (IAuthService auth, CancellationToken ct) => Results.Ok(await auth.GetSessionAsync(ct)))
            .RequireAuthorization("Member").WithName("getSession").Produces<SessionDto>();

        api.MapPost("/auth/change-password", async (ChangePasswordIn? body, IAuthService auth, CancellationToken ct) =>
        {
            await auth.ChangePasswordAsync(body ?? new ChangePasswordIn(null, null), ct);
            return Results.NoContent();
        }).RequireAuthorization("Member").RequireRateLimiting("auth").WithName("changePassword").Produces(204);

        api.MapPost("/auth/logout", async (HttpContext ctx) =>
        {
            await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        }).RequireAuthorization("Member").WithName("logout").Produces(204);
    }

    // Session cookie: HttpOnly, SameSite=Lax, 8h, non-persistent (configured on the cookie scheme)
    private static Task SignInAsync(HttpContext ctx, SessionDto session)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, session.User.Id.ToString()),
            new Claim(HttpCurrentUser.BusinessClaim, session.Business.Id.ToString()),
            new Claim(ClaimTypes.Role, session.User.Role),
            new Claim(ClaimTypes.Name, session.User.Name),
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
        return ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal,
            new AuthenticationProperties { IsPersistent = false });
    }
}
