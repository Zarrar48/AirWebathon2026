namespace NafaFlow.Domain;

public static class SchedulingRules
{
    // Pakistan Standard Time has no DST: fixed UTC+05:00 (business display timezone Asia/Karachi)
    public static readonly TimeSpan BusinessOffset = TimeSpan.FromHours(5);
    // Default working window (minutes since local midnight), used until a business sets its own: 09:00-21:00
    public const int DefaultOpenMinute = 540;
    public const int DefaultCloseMinute = 1260;
    public const int MinWindowMinutes = 60;
    public const int WindowStepMinutes = 15;
    public const int MaxRangeDays = 90;
    public const int MaxOfferWindowMinutes = 15;

    // Working hours: the whole appointment lies inside the business's daily window on one local (PKT) day.
    // An appointment that ends exactly at 24:00 is allowed when the window closes at 24:00.
    public static bool IsWithinWorkingHours(DateTimeOffset startUtc, DateTimeOffset endUtc, int openMinute = DefaultOpenMinute, int closeMinute = DefaultCloseMinute)
    {
        var start = startUtc.ToOffset(BusinessOffset);
        var end = endUtc.ToOffset(BusinessOffset);
        var dayStart = new DateTimeOffset(start.Date, BusinessOffset);
        var startMinute = (start - dayStart).TotalMinutes;
        var endMinute = (end - dayStart).TotalMinutes;
        return startMinute >= openMinute && endMinute <= closeMinute && endMinute > startMinute;
    }

    // "HH:mm" (00:00-24:00) <-> minutes since midnight. Strict: two digits, colon, two digits.
    public static bool TryParseClock(string? text, out int minutes)
    {
        minutes = 0;
        if (text is not { Length: 5 } || text[2] != ':') return false;
        if (!char.IsAsciiDigit(text[0]) || !char.IsAsciiDigit(text[1]) || !char.IsAsciiDigit(text[3]) || !char.IsAsciiDigit(text[4])) return false;
        var h = (text[0] - '0') * 10 + (text[1] - '0');
        var m = (text[3] - '0') * 10 + (text[4] - '0');
        if (m > 59 || h > 24 || (h == 24 && m != 0)) return false;
        minutes = h * 60 + m;
        return true;
    }

    public static string FormatClock(int minutes) => $"{minutes / 60:00}:{minutes % 60:00}";

    // Half-open interval overlap: [aStart,aEnd) vs [bStart,bEnd)
    public static bool Overlaps(DateTimeOffset aStart, DateTimeOffset aEnd, DateTimeOffset bStart, DateTimeOffset bEnd)
        => aStart < bEnd && aEnd > bStart;
}
