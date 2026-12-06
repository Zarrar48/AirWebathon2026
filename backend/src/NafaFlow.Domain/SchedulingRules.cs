namespace NafaFlow.Domain;

public static class SchedulingRules
{
    // Pakistan Standard Time has no DST: fixed UTC+05:00 (business display timezone Asia/Karachi)
    public static readonly TimeSpan BusinessOffset = TimeSpan.FromHours(5);
    public static readonly TimeSpan OpeningTime = TimeSpan.FromHours(9);
    public static readonly TimeSpan ClosingTime = TimeSpan.FromHours(21);
    public const int MaxRangeDays = 90;
    public const int MaxOfferWindowMinutes = 15;

    // Working hours: start >= 09:00 PKT and end <= 21:00 PKT on the same local day
    public static bool IsWithinWorkingHours(DateTimeOffset startUtc, DateTimeOffset endUtc)
    {
        var start = startUtc.ToOffset(BusinessOffset);
        var end = endUtc.ToOffset(BusinessOffset);
        return start.Date == end.Date && start.TimeOfDay >= OpeningTime && end.TimeOfDay <= ClosingTime;
    }

    // Half-open interval overlap: [aStart,aEnd) vs [bStart,bEnd)
    public static bool Overlaps(DateTimeOffset aStart, DateTimeOffset aEnd, DateTimeOffset bStart, DateTimeOffset bEnd)
        => aStart < bEnd && aEnd > bStart;
}
