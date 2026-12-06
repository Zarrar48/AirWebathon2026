namespace NafaFlow.Application;

// Live-update topics pushed to open staff workspaces. A topic only says "something of this kind changed";
// it never carries ids or customer data. The client re-fetches through the normal authenticated API.
public static class RealtimeTopic
{
    public const string Appointments = "appointments";
    public const string Recovery = "recovery";
    public const string Waitlist = "waitlist";
    public const string Dashboard = "dashboard";
    public const string Customers = "customers";
    public const string Catalog = "catalog";

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
        { Appointments, Recovery, Waitlist, Dashboard, Customers, Catalog };
}

// Topic sets per kind of mutation. Names mirror what the staff UI shows, including denormalised names in lists.
public static class RealtimeTopics
{
    // Booking, cancellation, completion, no-show, offers (create/accept/decline/expire/close)
    public static readonly string[] Schedule = [RealtimeTopic.Appointments, RealtimeTopic.Recovery, RealtimeTopic.Dashboard];
    // An accepted offer also books the waitlist entry
    public static readonly string[] OfferAccepted = [RealtimeTopic.Appointments, RealtimeTopic.Recovery, RealtimeTopic.Waitlist, RealtimeTopic.Dashboard];
    // Lazy expiry persisted on a read path: cases and offers only
    public static readonly string[] Expiry = [RealtimeTopic.Recovery, RealtimeTopic.Dashboard];
    public static readonly string[] Waitlist = [RealtimeTopic.Waitlist, RealtimeTopic.Recovery];
    public static readonly string[] CustomerCreated = [RealtimeTopic.Customers];
    // A renamed customer shows up in appointment, waitlist and recovery lists
    public static readonly string[] CustomerUpdated = [RealtimeTopic.Customers, RealtimeTopic.Appointments, RealtimeTopic.Waitlist, RealtimeTopic.Recovery];
    public static readonly string[] CatalogCreated = [RealtimeTopic.Catalog];
    // Renames and archiving ripple into lists that show service/staff names and into revoked offers
    public static readonly string[] CatalogUpdated = [RealtimeTopic.Catalog, RealtimeTopic.Appointments, RealtimeTopic.Waitlist, RealtimeTopic.Recovery];
}

// Pushes a content-free "changed" signal to every open workspace of one business.
// Contract: call only AFTER the database transaction has committed and the tenant lock is released.
// Implementations must never throw: a failed push must not fail or roll back the request.
public interface IRealtimeNotifier
{
    Task NotifyChangedAsync(Guid businessId, string topic, CancellationToken ct = default);
    Task NotifyChangedAsync(Guid businessId, IReadOnlyCollection<string> topics, CancellationToken ct = default);
}

public sealed class RealtimeOptions
{
    public const string Section = "NafaFlow:Realtime";

    // Requests per minute and client address to /hubs/live (negotiate, upgrade and long-poll requests all count)
    public int RateLimitPerMinute { get; set; } = 600;
    // Extra browser origins allowed to open the hub besides the site itself and NafaFlow:PublicBaseUrl (full origins, never "*")
    public string[] AllowedOrigins { get; set; } = [];
}
