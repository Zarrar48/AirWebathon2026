using Microsoft.AspNetCore.Http.Features;
using Microsoft.Net.Http.Headers;
using NafaFlow.Application;
using NafaFlow.Domain;

namespace NafaFlow.API.Endpoints;

// Business logo. Owner writes, owner and staff read their own business's logo; the public offer page reads the offering
// business's logo through the offer token. Images are served with the server-detected type, nosniff and an inline
// disposition, so a stored file can never be interpreted as anything but an image.
public static class LogoEndpoints
{
    // Multipart boundaries and part headers on top of the 512 KB file; anything larger is rejected before parsing
    private const long Envelope = 16 * 1024;
    private const long MaxBody = LogoImage.MaxBytes + Envelope;

    public static void MapBusinessLogo(this IEndpointRouteBuilder api)
    {
        var logo = api.MapGroup("/business/logo").RequireAuthorization("Member");

        logo.MapGet("", async (HttpContext http, IBusinessLogoService s, CancellationToken ct) =>
        {
            var file = await s.GetAsync(ct);
            return Serve(http, file, "private, max-age=0, must-revalidate", conditional: true);
        }).WithName("getBusinessLogo").Produces<byte[]>(200, "image/png", "image/jpeg", "image/webp").Produces(304);

        // CSRF is validated by the app-wide middleware (X-CSRF-TOKEN header), so the form-binding antiforgery check is off here
        logo.MapPut("", async (HttpContext http, IBusinessLogoService s, CancellationToken ct) =>
                Results.Ok(await s.PutAsync(await ReadUploadAsync(http, ct), ct)))
            // No Accepts<>(): its content-type routing constraint would turn a wrong Content-Type into the generic API 404
            // instead of this handler's 415/400 Problem Details. The multipart body is declared in the contract only.
            .RequireAuthorization("Owner").DisableAntiforgery().WithName("uploadBusinessLogo").Produces<BusinessDto>();

        logo.MapDelete("", async (IBusinessLogoService s, CancellationToken ct) =>
            {
                await s.DeleteAsync(ct);
                return Results.NoContent();
            })
            .RequireAuthorization("Owner").WithName("deleteBusinessLogo").Produces(204);
    }

    // Offer-token route: no session, same rate limit and status rules as the other public offer reads
    public static void MapPublicLogo(this IEndpointRouteBuilder api)
    {
        var pub = api.MapGroup("/public/offers").RequireRateLimiting("public");
        pub.MapGet("/{token}/logo", async (string token, HttpContext http, IBusinessLogoService s, CancellationToken ct) =>
            {
                var file = await s.GetPublicAsync(token, ct);
                http.Response.Headers["Referrer-Policy"] = "no-referrer";
                return Serve(http, file, "no-store", conditional: false);
            })
            .WithName("getPublicOfferLogo").Produces<byte[]>(200, "image/png", "image/jpeg", "image/webp");
    }

    private static IResult Serve(HttpContext http, LogoFile file, string cacheControl, bool conditional)
    {
        var headers = http.Response.Headers;
        headers.CacheControl = cacheControl;           // overrides the API-wide no-store default
        headers["X-Content-Type-Options"] = "nosniff";
        headers.ContentDisposition = "inline; filename=logo";
        headers.ETag = file.ETag;

        if (conditional && MatchesIfNoneMatch(http.Request.Headers.IfNoneMatch.ToString(), file.ETag))
            return Results.StatusCode(StatusCodes.Status304NotModified);
        return Results.Bytes(file.Data, file.ContentType);
    }

    // Strong comparison of the If-None-Match list ("*", weak prefixes and several tags tolerated)
    private static bool MatchesIfNoneMatch(string header, string etag)
    {
        if (string.IsNullOrWhiteSpace(header)) return false;
        foreach (var raw in header.Split(','))
        {
            var candidate = raw.Trim();
            if (candidate == "*") return true;
            if (candidate.StartsWith("W/", StringComparison.Ordinal)) candidate = candidate[2..];
            if (string.Equals(candidate, etag, StringComparison.Ordinal)) return true;
        }
        return false;
    }

    // Extracts the single multipart part named "file". Transport concerns only (size ceiling, shape); the bytes are
    // validated by the service. The body is bounded twice: by Content-Length and by the server's per-request limit.
    private static async Task<byte[]?> ReadUploadAsync(HttpContext http, CancellationToken ct)
    {
        var request = http.Request;
        if (request.ContentLength == 0) return null;
        if (request.ContentLength > MaxBody)
            throw new PayloadTooLargeException($"The logo must be at most {LogoImage.MaxBytes / 1024} KB.");
        if (string.IsNullOrEmpty(request.ContentType)) return null;
        if (!MediaTypeHeaderValue.TryParse(request.ContentType, out var media)
            || !media.MediaType.Equals("multipart/form-data", StringComparison.OrdinalIgnoreCase))
            throw new UnsupportedMediaTypeException("Send the logo as multipart/form-data with a file part named 'file'.");

        var limit = http.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (limit is { IsReadOnly: false }) limit.MaxRequestBodySize = MaxBody;

        IFormCollection form;
        try { form = await request.ReadFormAsync(ct); }
        catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
        { throw new PayloadTooLargeException($"The logo must be at most {LogoImage.MaxBytes / 1024} KB."); }
        catch (InvalidDataException)
        { throw new ValidationException("file", "The multipart body is malformed."); }

        var part = form.Files.GetFile("file");
        if (part is null || form.Files.Count != 1) return null;
        if (part.Length > LogoImage.MaxBytes)
            throw new PayloadTooLargeException($"The logo must be at most {LogoImage.MaxBytes / 1024} KB.");

        var bytes = new byte[part.Length];
        await using var stream = part.OpenReadStream();
        await stream.ReadExactlyAsync(bytes, ct);
        return bytes;
    }
}
