namespace NafaFlow.Domain;

public static class RiskState
{
    public const string Scored = "scored";
    public const string NotEnoughHistory = "notEnoughHistory";
}

public static class RiskLevel
{
    public const string Low = "low";
    public const string Medium = "medium";
    public const string High = "high";
}

// Counts are taken from appointments whose outcome is known (cancelled, noShow, completed) inside the lookback window.
// Slot = same weekday and start hour in PKT; Service = same service. Both are the business's own history.
public sealed record RiskInput(
    DateTimeOffset StartAtUtc,
    DateTimeOffset CreatedAtUtc,
    int CustomerCancelled,
    int CustomerNoShow,
    int CustomerCompleted,
    int SlotFinished,
    int SlotCancelled,
    int ServiceFinished,
    int ServiceCancelled);

// Score and Level are null when State is notEnoughHistory: no number is invented without evidence.
public sealed record RiskResult(string State, int? Score, string? Level, IReadOnlyList<string> Reasons);

// Deterministic, explainable cancellation / no-show risk for a confirmed future appointment.
// Additive hand-set points (not fitted to data, not a model), listed in `reasons` in this order:
//   +10 per earlier cancellation by the customer (at most 3 counted)
//   +15 per earlier no-show by the customer (at most 2 counted)
//   +10 booked 14 or more days ahead, +5 booked 7-13 days ahead (lead = start - createdAt)
//   +15 / +8 when the weekday+hour slot cancelled at least 50% / 30% of its finished appointments (needs >= 5)
//   +10 / +5 when the service cancelled at least 40% / 20% of its finished appointments (needs >= 5)
//   -10 when the customer completed >= 3 appointments and never cancelled or no-showed
// Score is clamped to 0-100. Level: low < 25, medium 25-49, high >= 50.
// Not enough history (no score): the customer has no usable evidence AND neither the slot nor the service has >= 5
// finished appointments. Customer evidence = at least 1 cancellation/no-show, or at least 2 finished appointments.
public static class CancellationRisk
{
    public const int CancellationPoints = 10, MaxCancellationsCounted = 3;
    public const int NoShowPoints = 15, MaxNoShowsCounted = 2;
    public const int LeadLongDays = 14, LeadLongPoints = 10, LeadMediumDays = 7, LeadMediumPoints = 5;
    public const int SlotHighPercent = 50, SlotHighPoints = 15, SlotMediumPercent = 30, SlotMediumPoints = 8;
    public const int ServiceHighPercent = 40, ServiceHighPoints = 10, ServiceMediumPercent = 20, ServiceMediumPoints = 5;
    public const int ReliableMinCompleted = 3, ReliablePoints = 10;
    public const int MinPatternSample = 5, MinCustomerHistory = 2;
    public const int MediumFrom = 25, HighFrom = 50;
    public const int LookbackDays = 365;

    // Weekday and start hour in business time (PKT, fixed UTC+05:00)
    public static (DayOfWeek Weekday, int Hour) SlotOf(DateTimeOffset startUtc)
    {
        var local = startUtc.ToOffset(SchedulingRules.BusinessOffset);
        return (local.DayOfWeek, local.Hour);
    }

    public static string LevelFor(int score) => score >= HighFrom ? RiskLevel.High : score >= MediumFrom ? RiskLevel.Medium : RiskLevel.Low;

    // Integer percentage for display; never used for a decision
    public static int Percent(int part, int whole) => whole <= 0 ? 0 : (int)Math.Round(part * 100d / whole, MidpointRounding.AwayFromZero);

    public static RiskResult Score(RiskInput input)
    {
        var customerFinished = input.CustomerCancelled + input.CustomerNoShow + input.CustomerCompleted;
        var customerEvidence = input.CustomerCancelled + input.CustomerNoShow >= 1 || customerFinished >= MinCustomerHistory;
        var slotEvidence = input.SlotFinished >= MinPatternSample;
        var serviceEvidence = input.ServiceFinished >= MinPatternSample;

        if (!customerEvidence && !slotEvidence && !serviceEvidence)
            return new RiskResult(RiskState.NotEnoughHistory, null, null,
                [$"Not enough history: this customer has {customerFinished} finished appointment(s) and neither this slot nor this service has {MinPatternSample} yet."]);

        var reasons = new List<string>(6);
        var score = 0;

        if (input.CustomerCancelled > 0)
        {
            var points = Math.Min(input.CustomerCancelled, MaxCancellationsCounted) * CancellationPoints;
            score += points; reasons.Add($"Earlier cancellations by this customer: {input.CustomerCancelled} +{points}");
        }
        if (input.CustomerNoShow > 0)
        {
            var points = Math.Min(input.CustomerNoShow, MaxNoShowsCounted) * NoShowPoints;
            score += points; reasons.Add($"Earlier no-shows by this customer: {input.CustomerNoShow} +{points}");
        }

        var lead = input.StartAtUtc - input.CreatedAtUtc;
        var leadDays = lead <= TimeSpan.Zero ? 0 : (int)Math.Floor(lead.TotalDays);
        if (leadDays >= LeadLongDays) { score += LeadLongPoints; reasons.Add($"Booked {leadDays} days ahead +{LeadLongPoints}"); }
        else if (leadDays >= LeadMediumDays) { score += LeadMediumPoints; reasons.Add($"Booked {leadDays} days ahead +{LeadMediumPoints}"); }

        if (slotEvidence)
        {
            var points = RatePoints(input.SlotCancelled, input.SlotFinished, SlotHighPercent, SlotHighPoints, SlotMediumPercent, SlotMediumPoints);
            if (points > 0)
            {
                var (weekday, hour) = SlotOf(input.StartAtUtc);
                score += points;
                reasons.Add($"{weekday} {hour:00}:00 PKT slot: {input.SlotCancelled} of {input.SlotFinished} past appointments cancelled ({Percent(input.SlotCancelled, input.SlotFinished)}%) +{points}");
            }
        }
        if (serviceEvidence)
        {
            var points = RatePoints(input.ServiceCancelled, input.ServiceFinished, ServiceHighPercent, ServiceHighPoints, ServiceMediumPercent, ServiceMediumPoints);
            if (points > 0)
            {
                score += points;
                reasons.Add($"This service: {input.ServiceCancelled} of {input.ServiceFinished} past appointments cancelled ({Percent(input.ServiceCancelled, input.ServiceFinished)}%) +{points}");
            }
        }

        if (input.CustomerCompleted >= ReliableMinCompleted && input.CustomerCancelled == 0 && input.CustomerNoShow == 0)
        {
            score -= ReliablePoints;
            reasons.Add($"Reliable history: {input.CustomerCompleted} completed, no cancellations or no-shows -{ReliablePoints}");
        }

        if (reasons.Count == 0) reasons.Add("No risk signals in the available history.");
        var final = Math.Clamp(score, 0, 100);
        return new RiskResult(RiskState.Scored, final, LevelFor(final), reasons);
    }

    // Integer comparison (part/whole >= percent/100) so thresholds are exact
    private static int RatePoints(int cancelled, int finished, int highPercent, int highPoints, int mediumPercent, int mediumPoints)
    {
        if (cancelled * 100 >= finished * highPercent) return highPoints;
        if (cancelled * 100 >= finished * mediumPercent) return mediumPoints;
        return 0;
    }
}
