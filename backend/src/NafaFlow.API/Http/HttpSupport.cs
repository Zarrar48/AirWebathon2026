using System.Diagnostics;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Infrastructure.Services;

namespace NafaFlow.API.Http;

// ISO-8601 UTC with a literal Z, whole seconds (matches datetimeoffset(0) and the contract)
public sealed class UtcDateTimeOffsetConverter : JsonConverter<DateTimeOffset>
{
    public override DateTimeOffset Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var text = reader.GetString();
        if (!DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var value))
            throw new JsonException("Expected an ISO-8601 date-time.");
        return value;
    }

    public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options)
        => writer.WriteStringValue(value.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture));
}

// Principal resolved from the validated auth cookie. Tenant id is never taken from request data.
public sealed class HttpCurrentUser(IHttpContextAccessor accessor) : ICurrentUserAccessor
{
    public const string BusinessClaim = "bid";

    public ICurrentUser Require()
    {
        var user = accessor.HttpContext?.User;
        if (user?.Identity?.IsAuthenticated != true
            || !Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)
            || !Guid.TryParse(user.FindFirstValue(BusinessClaim), out var businessId)
            || user.FindFirstValue(ClaimTypes.Role) is not { Length: > 0 } role)
            throw new UnauthorizedAppException();
        return new Principal(userId, businessId, role);
    }

    private sealed record Principal(Guid UserId, Guid BusinessId, string Role) : ICurrentUser;
}

public static partial class ProblemSupport
{
    [GeneratedRegex(@"^(/api/v1/(?:public/offers|portal/invites)/)[^/]+")]
    private static partial Regex TokenPath();

    // Offer and portal invite tokens never appear in problem responses or logs
    public static string RedactPath(PathString path) => TokenPath().Replace(path.Value ?? "", "$1{token}");

    public static void Customize(ProblemDetailsContext context)
    {
        var problem = context.ProblemDetails;
        problem.Instance = RedactPath(context.HttpContext.Request.Path);
        problem.Extensions["traceId"] = Activity.Current?.Id ?? context.HttpContext.TraceIdentifier;
    }

    public static async Task WriteAsync(HttpContext http, int status, string title, string detail,
        IReadOnlyDictionary<string, string[]>? errors = null)
    {
        var service = http.RequestServices.GetRequiredService<IProblemDetailsService>();
        var problem = errors is { Count: > 0 }
            ? new HttpValidationProblemDetails(errors.ToDictionary(e => e.Key, e => e.Value)) { Status = status, Title = title, Detail = detail }
            : new ProblemDetails { Status = status, Title = title, Detail = detail };
        http.Response.StatusCode = status;
        await service.WriteAsync(new ProblemDetailsContext { HttpContext = http, ProblemDetails = problem });
    }
}

// Maps application failures to Problem Details; unexpected errors are sanitized (no stack, SQL or values).
public sealed class AppExceptionHandler(ILogger<AppExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        if (exception is OperationCanceledException && http.RequestAborted.IsCancellationRequested) return true;

        switch (exception)
        {
            case AppException app:
                await ProblemSupport.WriteAsync(http, app.Status, app.Title, app.Detail, app.Errors);
                break;
            case BadHttpRequestException or JsonException:
                await ProblemSupport.WriteAsync(http, 400, "Bad request", "The request body or parameters are invalid.");
                break;
            case DbUpdateConcurrencyException:
                await ProblemSupport.WriteAsync(http, 409, "Conflict", "The record was changed by another request. Refresh and retry.");
                break;
            default:
                // Type and stack only: exception messages may carry SQL values or customer data
                logger.LogError("Unhandled {ExceptionType} {StackTrace}", exception.GetType().FullName, exception.StackTrace);
                await ProblemSupport.WriteAsync(http, 500, "Server error", "An unexpected error occurred.");
                break;
        }
        return true;
    }
}
