namespace NafaFlow.Application;

// A stored logo as served over HTTP. Version is a short content hash for client cache busting (Business.logoVersion);
// ETag is the strong validator derived from the full SHA-256. The tenant id is deliberately not part of it.
public sealed record LogoFile(string ContentType, byte[] Data, string Version, string ETag);

public static class LogoVersion
{
    // First 8 bytes of the SHA-256 as lowercase hex (16 characters)
    public static string Short(ReadOnlySpan<byte> sha256) => Convert.ToHexStringLower(sha256[..8]);
    public static string ETag(ReadOnlySpan<byte> sha256) => "\"" + Convert.ToHexStringLower(sha256) + "\"";
}

// Upload and serving of the business logo. The principal's BusinessId is the only tenant source.
public interface IBusinessLogoService
{
    // Owner only. The bytes are validated here (size, magic bytes); the HTTP layer only extracts them from the multipart body.
    Task<BusinessDto> PutAsync(byte[]? data, CancellationToken ct);
    // Owner only; idempotent
    Task DeleteAsync(CancellationToken ct);
    // Owner or staff of the business; 404 when there is no logo
    Task<LogoFile> GetAsync(CancellationToken ct);
    // Token-addressed, same 404/409/410 rules as the other public offer reads; 404 when the business has no logo
    Task<LogoFile> GetPublicAsync(string token, CancellationToken ct);
}

public sealed class PayloadTooLargeException(string detail) : AppException(413, "Payload too large", detail);

public sealed class UnsupportedMediaTypeException(string detail) : AppException(415, "Unsupported media type", detail);
