using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.RateLimiting;
using NafaFlow.API.Http;
using NafaFlow.Application;

namespace NafaFlow.API.Realtime;

// Kept out of Program.cs so the live-update wiring is one registration call and one mapping call.
public static class RealtimeSetup
{
    public const string RateLimitPolicy = "live";

    public static IServiceCollection AddNafaFlowRealtime(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<RealtimeOptions>(configuration.GetSection(RealtimeOptions.Section));
        services.AddSignalR(o =>
        {
            o.MaximumReceiveMessageSize = 4 * 1024;      // clients send only the handshake and keep-alive pings
            o.EnableDetailedErrors = false;
            o.KeepAliveInterval = TimeSpan.FromSeconds(15);
            o.ClientTimeoutInterval = TimeSpan.FromSeconds(60);
        });
        services.AddSingleton<IRealtimeNotifier, SignalRRealtimeNotifier>();
        return services;
    }

    // Policy registration happens inside AddRateLimiter; called from there so all limits stay in one place.
    public static void AddLiveRateLimit(this RateLimiterOptions options, int permitsPerMinute)
        => options.AddPolicy(RateLimitPolicy, c => RateLimitPartition.GetFixedWindowLimiter(
            c.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = permitsPerMinute, Window = TimeSpan.FromMinutes(1) }));

    // Browsers always send Origin on WebSocket upgrades and cross-origin requests. Only the site's own host, the configured
    // public origin and explicitly listed origins may open the hub; anything else is refused before authentication runs.
    // Requests without an Origin header (non-browser clients) still need a valid auth cookie.
    public static void UseNafaFlowRealtimeOrigins(this IApplicationBuilder app, string publicBaseUrl, IEnumerable<string> extraOrigins)
    {
        var allowed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var origin in extraOrigins.Append(publicBaseUrl))
            if (Uri.TryCreate(origin, UriKind.Absolute, out var uri) && uri.Authority.Length > 0) allowed.Add(uri.Authority);

        app.Use(async (ctx, next) =>
        {
            if (ctx.Request.Path.StartsWithSegments(LiveHub.Path) && ctx.Request.Headers.Origin is { Count: > 0 } origin)
            {
                var ok = Uri.TryCreate(origin.ToString(), UriKind.Absolute, out var uri)
                    && (allowed.Contains(uri.Authority) || string.Equals(uri.Authority, ctx.Request.Host.Value, StringComparison.OrdinalIgnoreCase));
                if (!ok)
                {
                    await ProblemSupport.WriteAsync(ctx, StatusCodes.Status403Forbidden, "Origin not allowed", "This origin may not open a live-update connection.");
                    return;
                }
            }
            await next();
        });
    }

    public static void MapNafaFlowRealtime(this IEndpointRouteBuilder app)
        => app.MapHub<LiveHub>(LiveHub.Path, o =>
            {
                o.Transports = HttpTransportType.WebSockets | HttpTransportType.LongPolling; // SSE not needed
                o.CloseOnAuthenticationExpiration = true; // connection ends when the 8h auth cookie expires
            })
            .RequireAuthorization("Member")
            .RequireRateLimiting(RateLimitPolicy);
}
