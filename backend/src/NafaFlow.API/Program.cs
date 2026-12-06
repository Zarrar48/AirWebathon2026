using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.StaticFiles;
using NafaFlow.API.Endpoints;
using NafaFlow.API.Http;
using NafaFlow.API.Realtime;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure;
using NafaFlow.Infrastructure.Services;

var builder = WebApplication.CreateBuilder(args);
var settings = builder.Configuration.GetSection(NafaFlowOptions.Section).Get<NafaFlowOptions>() ?? new NafaFlowOptions();
var secureCookies = settings.RequireSecureCookies ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;

// Composition
builder.Services.AddNafaFlowInfrastructure(builder.Configuration);
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserAccessor, HttpCurrentUser>();
builder.Services.AddScoped<ICurrentAccountAccessor, HttpCurrentAccount>();
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new UtcDateTimeOffsetConverter()));
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = ProblemSupport.Customize);
builder.Services.AddExceptionHandler<AppExceptionHandler>();
builder.Services.AddOpenApi();
var realtime = builder.Configuration.GetSection(RealtimeOptions.Section).Get<RealtimeOptions>() ?? new RealtimeOptions();
builder.Services.AddNafaFlowRealtime(builder.Configuration);

// Data Protection keys persisted outside the web root so cookies/antiforgery survive IIS recycles
var keyPath = settings.DataProtectionKeyPath
    ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NafaFlow", "keys");
var dataProtection = builder.Services.AddDataProtection().SetApplicationName("NafaFlow")
    .PersistKeysToFileSystem(new DirectoryInfo(keyPath));
if (OperatingSystem.IsWindows()) dataProtection.ProtectKeysWithDpapi(protectToLocalMachine: true);

// Cookie session: HttpOnly, SameSite=Lax, 8h absolute, non-persistent. 401/403 as Problem Details, never redirects.
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "nafaflow.auth";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Lax;
    o.Cookie.SecurePolicy = secureCookies;
    o.ExpireTimeSpan = TimeSpan.FromHours(8);
    o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
    // Revalidate on every request: deactivated accounts and role changes take effect immediately
    o.Events.OnValidatePrincipal = async ctx =>
    {
        var principal = ctx.Principal;
        var ok = Guid.TryParse(principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var userId)
            && Guid.TryParse(principal?.FindFirst(HttpCurrentUser.BusinessClaim)?.Value, out var businessId)
            && principal?.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value is { } role
            && await ctx.HttpContext.RequestServices.GetRequiredService<IAuthService>()
                .IsPrincipalValidAsync(userId, businessId, role, ctx.HttpContext.RequestAborted);
        if (!ok) ctx.RejectPrincipal();
    };
}).AddCustomerPortalCookie(secureCookies);   // separate customer cookie scheme, see PortalEndpoints.cs
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("Member", p => p.RequireRole(UserRole.Owner, UserRole.Manager, UserRole.Staff))
    .AddPolicy("Manager", p => p.RequireRole(UserRole.Owner, UserRole.Manager))
    .AddPolicy("Owner", p => p.RequireRole(UserRole.Owner))
    .AddPolicy(PortalAuth.Policy, PortalAuth.ConfigurePolicy);

// CSRF: header token validated on every unsafe /api request
builder.Services.AddAntiforgery(o =>
{
    o.HeaderName = "X-CSRF-TOKEN";
    o.Cookie.Name = "nafaflow.csrf";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Lax;
    o.Cookie.SecurePolicy = secureCookies;
});

// Rate limits partitioned by client address (forwarded headers only trusted for configured proxies)
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    static string Client(HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    o.AddPolicy("auth", c => RateLimitPartition.GetFixedWindowLimiter(Client(c),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = settings.AuthRateLimitPerMinute, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("public", c => RateLimitPartition.GetFixedWindowLimiter(Client(c),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = settings.PublicRateLimitPerMinute, Window = TimeSpan.FromMinutes(1) }));
    o.AddLiveRateLimit(realtime.RateLimitPerMinute);
    o.OnRejected = async (ctx, _) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = "60";
        await ProblemSupport.WriteAsync(ctx.HttpContext, 429, "Too many requests", "Rate limit exceeded. Please retry shortly.");
    };
});

if (settings.KnownProxies.Length > 0)
{
    builder.Services.Configure<ForwardedHeadersOptions>(o =>
    {
        o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        o.KnownProxies.Clear();
        foreach (var proxy in settings.KnownProxies) o.KnownProxies.Add(System.Net.IPAddress.Parse(proxy));
    });
}

var app = builder.Build();

if (settings.KnownProxies.Length > 0) app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseStatusCodePages();
if (!app.Environment.IsDevelopment()) app.UseHsts();

// Security headers; API responses are never cached
var csp = settings.ContentSecurityPolicy
    ?? "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
app.Use(async (ctx, next) =>
{
    var headers = ctx.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["Referrer-Policy"] = "no-referrer";
    headers["X-Frame-Options"] = "DENY";
    headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()";
    if (!string.IsNullOrWhiteSpace(csp)) headers["Content-Security-Policy"] = csp;
    if (ctx.Request.Path.StartsWithSegments("/api")) headers.CacheControl = "no-store";
    await next();
});

// Static SPA: hashed assets cached long-term; HTML, service worker and manifest always revalidated
var staticOptions = new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var path = ctx.Context.Request.Path.Value ?? "";
        ctx.Context.Response.Headers.CacheControl = path.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase)
            ? "public, max-age=31536000, immutable"
            : "no-cache";
        if (path.EndsWith(".html", StringComparison.OrdinalIgnoreCase)) ctx.Context.Response.Headers.CacheControl = "no-store";
    },
};
app.UseStaticFiles(staticOptions);

app.UseRateLimiter();
app.UseNafaFlowRealtimeOrigins(settings.PublicBaseUrl, realtime.AllowedOrigins);
app.UseAuthentication();
app.UsePortalPrincipal();   // portal routes see the customer principal only; staff cookies are ignored there
app.UseAuthorization();

// CSRF validation (after authorization so 401/403 keep their meaning; before any endpoint executes)
app.Use(async (ctx, next) =>
{
    var unsafeMethod = HttpMethods.IsPost(ctx.Request.Method) || HttpMethods.IsPut(ctx.Request.Method)
        || HttpMethods.IsDelete(ctx.Request.Method) || HttpMethods.IsPatch(ctx.Request.Method);
    if (unsafeMethod && ctx.Request.Path.StartsWithSegments("/api"))
    {
        try { await ctx.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(ctx); }
        catch (AntiforgeryValidationException)
        {
            await ProblemSupport.WriteAsync(ctx, 400, "Invalid CSRF token", "The CSRF token is missing or invalid. Fetch /api/v1/auth/csrf and send X-CSRF-TOKEN.");
            return;
        }
    }
    await next();
});

var api = app.MapGroup("/api/v1");
api.MapAuth();
api.MapTenant();
api.MapUsers();
api.MapPublic();
api.MapPortal();
api.MapBusinessLogo();
api.MapPublicLogo();
app.MapNafaFlowRealtime();

if (app.Environment.IsDevelopment()) app.MapOpenApi();

// Unknown API routes: Problem Details 404, never the SPA shell. Everything else non-file GET falls back to the SPA.
app.MapFallback("/api/{**path}", ctx => ProblemSupport.WriteAsync(ctx, 404, "Not found", "The requested API route does not exist."));
app.MapFallbackToFile("index.html", staticOptions).WithMetadata(new HttpMethodMetadata(["GET", "HEAD"]));

app.Run();

public partial class Program;
