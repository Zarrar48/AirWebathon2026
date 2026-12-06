using Microsoft.AspNetCore.SignalR;
using NafaFlow.Application;

namespace NafaFlow.API.Realtime;

// IRealtimeNotifier over SignalR. Payload is { "topic": "..." } only: no ids, no names, no customer data.
// Never throws and never blocks a request for long: a failed or slow push is logged (type only, no payload) and dropped.
public sealed class SignalRRealtimeNotifier(IHubContext<LiveHub> hub, ILogger<SignalRRealtimeNotifier> logger) : IRealtimeNotifier
{
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(3);

    public Task NotifyChangedAsync(Guid businessId, string topic, CancellationToken ct = default)
        => NotifyChangedAsync(businessId, [topic], ct);

    public async Task NotifyChangedAsync(Guid businessId, IReadOnlyCollection<string> topics, CancellationToken ct = default)
    {
        try
        {
            if (businessId == Guid.Empty || topics.Count == 0) return;
            var group = hub.Clients.Group(LiveHub.GroupFor(businessId));
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(SendTimeout);

            foreach (var topic in topics.Distinct(StringComparer.Ordinal))
            {
                if (!RealtimeTopic.All.Contains(topic)) continue; // unknown topics are never pushed
                await group.SendAsync(LiveHub.ChangedMethod, new ChangedPayload(topic), timeout.Token);
            }
        }
        catch (Exception ex)
        {
            // The data is already committed: the request must succeed. Exception messages are not logged (no PII).
            logger.LogWarning("Realtime push failed ({ExceptionType})", ex.GetType().Name);
        }
    }

    private sealed record ChangedPayload(string Topic);
}
