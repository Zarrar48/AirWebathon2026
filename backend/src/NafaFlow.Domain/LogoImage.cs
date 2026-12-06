namespace NafaFlow.Domain;

// Business logo rules as pure functions. The content type is decided from the file's own bytes (magic numbers),
// never from the client's Content-Type header or file name. Only PNG, JPEG and WebP are accepted: SVG and HTML can
// carry scripts, GIF and others are out of scope.
public static class LogoImage
{
    public const int MaxBytes = 512 * 1024;
    public const string Png = "image/png", Jpeg = "image/jpeg", Webp = "image/webp";

    private static ReadOnlySpan<byte> PngSignature => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    // Returns the canonical content type, or null when the bytes are not a plausible PNG, JPEG or WebP file.
    public static string? DetectContentType(ReadOnlySpan<byte> d)
    {
        // PNG: 8-byte signature, then the mandatory first chunk IHDR (length 13)
        if (d.Length >= 33 && d[..8].SequenceEqual(PngSignature)
            && d[8] == 0 && d[9] == 0 && d[10] == 0 && d[11] == 13 && d[12..16].SequenceEqual("IHDR"u8))
            return Png;

        // JPEG: SOI marker followed by another marker (0xFF 0xC0-0xFE)
        if (d.Length >= 4 && d[0] == 0xFF && d[1] == 0xD8 && d[2] == 0xFF && d[3] >= 0xC0 && d[3] != 0xFF)
            return Jpeg;

        // WebP: RIFF container, "WEBP" form type and a first chunk of lossy, lossless or extended format
        if (d.Length >= 20 && d[..4].SequenceEqual("RIFF"u8) && d[8..12].SequenceEqual("WEBP"u8)
            && (d[12..16].SequenceEqual("VP8 "u8) || d[12..16].SequenceEqual("VP8L"u8) || d[12..16].SequenceEqual("VP8X"u8)))
            return Webp;

        return null;
    }
}
