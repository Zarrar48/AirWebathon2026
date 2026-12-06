using System.Text.RegularExpressions;
using NafaFlow.Domain;

namespace NafaFlow.Application;

// Collects field errors and throws one ValidationException.
public sealed class ErrorBag
{
    private readonly Dictionary<string, List<string>> _errors = [];

    public void Add(string field, string message)
    {
        if (!_errors.TryGetValue(field, out var list)) _errors[field] = list = [];
        list.Add(message);
    }

    public bool Any => _errors.Count > 0;

    public void ThrowIfAny()
    {
        if (_errors.Count > 0)
            throw new ValidationException(_errors.ToDictionary(e => e.Key, e => e.Value.ToArray()));
    }
}

public static partial class Validate
{
    public const int NameMin = 2, NameMax = 100, EmailMax = 254, NotesMax = 500, ReasonMax = 500;
    public const int PasswordMin = 10, PasswordMax = 128;

    [GeneratedRegex(@"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
    private static partial Regex EmailPattern();

    // Required text of 2-100 chars after trimming
    public static string Name(ErrorBag errors, string field, string? value)
    {
        var trimmed = value?.Trim() ?? string.Empty;
        if (trimmed.Length is < NameMin or > NameMax)
            errors.Add(field, $"Must be {NameMin}-{NameMax} characters.");
        return trimmed;
    }

    public static string? Email(ErrorBag errors, string field, string? value, bool required = false)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            if (required) errors.Add(field, "Email is required.");
            return null;
        }
        if (trimmed.Length > EmailMax || !EmailPattern().IsMatch(trimmed))
            errors.Add(field, "Enter a valid email address (max 254 characters).");
        return trimmed;
    }

    // Normalizes Pakistani local formats to +923xxxxxxxxx; accepts other E.164 numbers (max 16 chars)
    public static string? Phone(ErrorBag errors, string field, string? value)
    {
        var raw = value?.Trim();
        if (string.IsNullOrEmpty(raw)) return null;

        var compact = new string(raw.Where(c => !(char.IsWhiteSpace(c) || c is '-' or '(' or ')')).ToArray());
        string normalized;
        if (compact.StartsWith("03") && compact.Length == 11) normalized = "+92" + compact[1..];
        else if (compact.StartsWith("923") && compact.Length == 12) normalized = "+" + compact;
        else if (compact.StartsWith("00") && compact.Length > 2) normalized = "+" + compact[2..];
        else normalized = compact;

        var valid = normalized.Length is >= 8 and <= 16
            && normalized[0] == '+' && normalized[1] != '0'
            && normalized.Skip(1).All(char.IsAsciiDigit);
        if (!valid) { errors.Add(field, "Enter a valid phone number such as +923001234567."); return null; }
        return normalized;
    }

    public static string? Notes(ErrorBag errors, string field, string? value, int max = NotesMax)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;
        if (trimmed.Length > max) errors.Add(field, $"Must be at most {max} characters.");
        return trimmed;
    }

    public static string RequiredReason(ErrorBag errors, string field, string? value)
    {
        var trimmed = value?.Trim() ?? string.Empty;
        if (trimmed.Length == 0) errors.Add(field, "A reason is required.");
        else if (trimmed.Length > ReasonMax) errors.Add(field, $"Must be at most {ReasonMax} characters.");
        return trimmed;
    }

    public static T Required<T>(ErrorBag errors, string field, T? value) where T : struct
    {
        if (value is null) { errors.Add(field, "This field is required."); return default; }
        return value.Value;
    }

    public static (int Page, int PageSize) Paging(int? page, int? pageSize)
    {
        var p = page is null or < 1 ? 1 : page.Value;
        var s = pageSize is null or < 1 ? 20 : Math.Min(pageSize.Value, 100);
        return (p, s);
    }

    // Date window [fromUtc, toUtc): non-empty, not reversed, capped at 90 days
    public static void DateRange(ErrorBag errors, DateTimeOffset? from, DateTimeOffset? to, bool required)
    {
        if (from is null || to is null)
        {
            if (required)
            {
                if (from is null) errors.Add("fromUtc", "fromUtc is required.");
                if (to is null) errors.Add("toUtc", "toUtc is required.");
            }
            return;
        }
        if (to <= from) errors.Add("toUtc", "toUtc must be after fromUtc.");
        else if (to.Value - from.Value > TimeSpan.FromDays(SchedulingRules.MaxRangeDays))
            errors.Add("toUtc", $"Range must not exceed {SchedulingRules.MaxRangeDays} days.");
    }

    // Truncate to whole seconds (datetimeoffset(0)) and force UTC
    public static DateTimeOffset ToUtcSeconds(DateTimeOffset value)
    {
        var utc = value.ToUniversalTime();
        return new DateTimeOffset(utc.Ticks - utc.Ticks % TimeSpan.TicksPerSecond, TimeSpan.Zero);
    }
}
