using Microsoft.EntityFrameworkCore;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;

namespace NafaFlow.Infrastructure.Services;

// Read-only. History = every appointment of this business with a known outcome (not confirmed) that starts within the
// lookback window (cancelled slots that are still in the future count: the cancellation happened). Aggregated in memory
// because PKT weekday/hour bucketing is not worth fighting the EF translator for; the window bounds the row count.
public sealed class CancellationRiskService(NafaFlowDbContext db, ICurrentUserAccessor current, TimeProvider clock) : ICancellationRiskService
{
    private sealed class HistoryRow
    {
        public Guid CustomerId { get; init; }
        public Guid ServiceId { get; init; }
        public DateTimeOffset StartAtUtc { get; init; }
        public string Status { get; init; } = "";
    }

    private sealed class UpcomingRow
    {
        public Guid Id { get; init; }
        public Guid CustomerId { get; init; }
        public Guid ServiceId { get; init; }
        public string CustomerName { get; init; } = "";
        public string ServiceName { get; init; } = "";
        public string StaffName { get; init; } = "";
        public DateTimeOffset StartAtUtc { get; init; }
        public DateTimeOffset EndAtUtc { get; init; }
        public DateTimeOffset CreatedAtUtc { get; init; }
    }

    private sealed class Tally
    {
        public int Cancelled, NoShow, Completed;
        public int Finished => Cancelled + NoShow + Completed;

        public void Add(string status)
        {
            if (status == AppointmentStatus.Cancelled) Cancelled++;
            else if (status == AppointmentStatus.NoShow) NoShow++;
            else if (status == AppointmentStatus.Completed) Completed++;
        }
    }

    private sealed class History
    {
        public readonly Tally Overall = new();
        public readonly Dictionary<Guid, Tally> Customers = [];
        public readonly Dictionary<Guid, Tally> Services = [];
        public readonly Dictionary<(DayOfWeek, int), Tally> Slots = [];

        public static History Build(IEnumerable<HistoryRow> rows)
        {
            var h = new History();
            foreach (var r in rows)
            {
                h.Overall.Add(r.Status);
                Of(h.Customers, r.CustomerId).Add(r.Status);
                Of(h.Services, r.ServiceId).Add(r.Status);
                Of(h.Slots, CancellationRisk.SlotOf(r.StartAtUtc)).Add(r.Status);
            }
            return h;
        }

        public static Tally Of<TKey>(Dictionary<TKey, Tally> map, TKey key) where TKey : notnull
        {
            if (!map.TryGetValue(key, out var t)) map[key] = t = new Tally();
            return t;
        }

        public Tally Find<TKey>(Dictionary<TKey, Tally> map, TKey key) where TKey : notnull => map.TryGetValue(key, out var t) ? t : new Tally();
    }

    private DateTimeOffset Now() => Validate.ToUtcSeconds(clock.GetUtcNow());

    private Task<List<HistoryRow>> LoadHistoryAsync(Guid bid, DateTimeOffset lookbackFrom, CancellationToken ct) =>
        db.Appointments.AsNoTracking()
            .Where(a => a.BusinessId == bid && a.Status != AppointmentStatus.Confirmed && a.StartAtUtc >= lookbackFrom)
            .Select(a => new HistoryRow { CustomerId = a.CustomerId, ServiceId = a.ServiceId, StartAtUtc = a.StartAtUtc, Status = a.Status })
            .ToListAsync(ct);

    public async Task<PageResult<AppointmentRiskDto>> ListRiskAsync(DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize, CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var errors = new ErrorBag();
        Validate.DateRange(errors, fromUtc, toUtc, required: true);
        errors.ThrowIfAny();

        var windowStart = Validate.ToUtcSeconds(fromUtc!.Value);
        var windowEnd = Validate.ToUtcSeconds(toUtc!.Value);
        var now = Now();
        var (p, size) = Validate.Paging(page, pageSize);

        // Only confirmed appointments that have not started yet are scored; a window in the past is simply empty
        var upcoming = from a in db.Appointments.AsNoTracking()
                       where a.BusinessId == bid && a.Status == AppointmentStatus.Confirmed
                           && a.StartAtUtc > now && a.StartAtUtc >= windowStart && a.StartAtUtc < windowEnd
                       join c in db.Customers on a.CustomerId equals c.Id
                       join s in db.StaffMembers on a.StaffId equals s.Id
                       join sv in db.Services on a.ServiceId equals sv.Id
                       select new UpcomingRow
                       {
                           Id = a.Id, CustomerId = a.CustomerId, ServiceId = a.ServiceId, CustomerName = c.Name, ServiceName = sv.Name,
                           StaffName = s.Name, StartAtUtc = a.StartAtUtc, EndAtUtc = a.EndAtUtc, CreatedAtUtc = a.CreatedAtUtc,
                       };

        var total = await upcoming.CountAsync(ct);
        var rows = total == 0
            ? []
            : await upcoming.OrderBy(a => a.StartAtUtc).ThenBy(a => a.Id).Skip((p - 1) * size).Take(size).ToListAsync(ct);
        if (rows.Count == 0) return new PageResult<AppointmentRiskDto>([], total, p, size);

        var history = History.Build(await LoadHistoryAsync(bid, now.AddDays(-CancellationRisk.LookbackDays), ct));
        var items = rows.Select(r =>
        {
            var customer = history.Find(history.Customers, r.CustomerId);
            var slot = history.Find(history.Slots, CancellationRisk.SlotOf(r.StartAtUtc));
            var service = history.Find(history.Services, r.ServiceId);
            var result = CancellationRisk.Score(new RiskInput(r.StartAtUtc, r.CreatedAtUtc,
                customer.Cancelled, customer.NoShow, customer.Completed,
                slot.Finished, slot.Cancelled, service.Finished, service.Cancelled));
            return new AppointmentRiskDto(r.Id, r.CustomerId, r.CustomerName, r.ServiceName, r.StaffName,
                r.StartAtUtc, r.EndAtUtc, r.CreatedAtUtc, new RiskDto(result.State, result.Score, result.Level, result.Reasons));
        }).ToList();

        return new PageResult<AppointmentRiskDto>(items, total, p, size);
    }

    public async Task<CancellationPatternsDto> GetPatternsAsync(CancellationToken ct)
    {
        var bid = current.Require().BusinessId;
        var now = Now();
        var lookbackFrom = now.AddDays(-CancellationRisk.LookbackDays);
        var history = History.Build(await LoadHistoryAsync(bid, lookbackFrom, ct));
        var serviceNames = await db.Services.AsNoTracking().Where(s => s.BusinessId == bid).ToDictionaryAsync(s => s.Id, s => s.Name, ct);

        static decimal Rate(Tally t) => t.Finished == 0 ? 0m : decimal.Round(t.Cancelled * 100m / t.Finished, 2);
        static bool Enough(Tally t) => t.Finished >= CancellationRisk.MinPatternSample;

        // Monday first: salon weeks read Mon-Sun
        DayOfWeek[] weekdays = [DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Wednesday, DayOfWeek.Thursday, DayOfWeek.Friday, DayOfWeek.Saturday, DayOfWeek.Sunday];
        var byWeekday = weekdays.Select(day =>
        {
            var t = new Tally();
            foreach (var (key, slot) in history.Slots.Where(s => s.Key.Item1 == day))
            { t.Cancelled += slot.Cancelled; t.NoShow += slot.NoShow; t.Completed += slot.Completed; }
            return new WeekdayPatternDto(day.ToString().ToLowerInvariant(), t.Finished, t.Cancelled, t.NoShow, t.Completed, Rate(t), Enough(t));
        }).ToList();

        var byHour = history.Slots.GroupBy(s => s.Key.Item2).OrderBy(g => g.Key).Select(g =>
        {
            var t = new Tally();
            foreach (var slot in g.Select(x => x.Value)) { t.Cancelled += slot.Cancelled; t.NoShow += slot.NoShow; t.Completed += slot.Completed; }
            return new HourPatternDto(g.Key, t.Finished, t.Cancelled, t.NoShow, t.Completed, Rate(t), Enough(t));
        }).ToList();

        var byService = history.Services
            .Select(kv => (Name: serviceNames.GetValueOrDefault(kv.Key, "Unknown service"), Id: kv.Key, T: kv.Value))
            .OrderByDescending(x => x.T.Finished).ThenBy(x => x.Name, StringComparer.Ordinal).ThenBy(x => x.Id)
            .Select(x => new ServicePatternDto(x.Id, x.Name, x.T.Finished, x.T.Cancelled, x.T.NoShow, x.T.Completed, Rate(x.T), Enough(x.T)))
            .ToList();

        // "Tuesday 15:00 cancels most": only slots with enough finished appointments and at least one cancellation
        var topSlots = history.Slots
            .Where(kv => Enough(kv.Value) && kv.Value.Cancelled > 0)
            .OrderByDescending(kv => Rate(kv.Value)).ThenByDescending(kv => kv.Value.Cancelled).ThenByDescending(kv => kv.Value.Finished)
            .ThenBy(kv => ((int)kv.Key.Item1 + 6) % 7).ThenBy(kv => kv.Key.Item2)
            .Take(5)
            .Select(kv => new SlotPatternDto(kv.Key.Item1.ToString().ToLowerInvariant(), kv.Key.Item2, kv.Value.Finished, kv.Value.Cancelled, Rate(kv.Value)))
            .ToList();

        var o = history.Overall;
        return new CancellationPatternsDto(lookbackFrom, now, CancellationRisk.LookbackDays, CancellationRisk.MinPatternSample,
            new PatternBucketDto(o.Finished, o.Cancelled, o.NoShow, o.Completed, Rate(o), Enough(o)),
            byWeekday, byHour, byService, topSlots);
    }
}
