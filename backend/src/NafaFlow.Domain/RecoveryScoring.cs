namespace NafaFlow.Domain;

public sealed record ScoreInput(
    bool ServiceMatches,
    bool FullTimeFit,
    Guid? PreferredStaffId,
    Guid SlotStaffId,
    string Priority,
    DateTimeOffset WaitlistCreatedAtUtc,
    DateTimeOffset NowUtc);

public sealed record ScoreResult(int Score, IReadOnlyList<string> Reasons);

// Deterministic, explainable ranking. No model, no sensitive attributes.
// Score = 50 service fit + 20 full time fit + 10 exact preferred staff + 10 high priority + min(10, floor(wait hours / 24))
public static class RecoveryScoring
{
    public const int ServiceFit = 50;
    public const int FullTimeFit = 20;
    public const int PreferredStaff = 10;
    public const int HighPriority = 10;
    public const int MaxWaitAge = 10;

    public static ScoreResult Score(ScoreInput input)
    {
        var reasons = new List<string>(5);
        var score = 0;

        if (input.ServiceMatches) { score += ServiceFit; reasons.Add($"Service match +{ServiceFit}"); }
        if (input.FullTimeFit) { score += FullTimeFit; reasons.Add($"Available for entire slot +{FullTimeFit}"); }
        if (input.PreferredStaffId is { } preferred && preferred == input.SlotStaffId)
        {
            score += PreferredStaff;
            reasons.Add($"Preferred staff +{PreferredStaff}");
        }
        if (input.Priority == WaitlistPriority.High) { score += HighPriority; reasons.Add($"High priority +{HighPriority}"); }

        var waitHours = (input.NowUtc - input.WaitlistCreatedAtUtc).TotalHours;
        var ageBonus = waitHours <= 0 ? 0 : (int)Math.Min(MaxWaitAge, Math.Floor(waitHours / 24d));
        if (ageBonus > 0) { score += ageBonus; reasons.Add($"Wait age +{ageBonus}"); }

        return new ScoreResult(Math.Max(0, score), reasons);
    }
}
