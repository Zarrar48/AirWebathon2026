using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using NafaFlow.API.Http;

namespace NafaFlow.API.Realtime;

// Server-to-client only: the hub exposes no client-callable methods. On connect the connection joins the group of
// its own business, taken from the validated auth cookie principal and never from client input.
[Authorize(Policy = "Member")]
public sealed class LiveHub : Hub
{
    public const string Path = "/hubs/live";
    public const string ChangedMethod = "changed";

    public static string GroupFor(Guid businessId) => $"business:{businessId:D}";

    public override async Task OnConnectedAsync()
    {
        if (!Guid.TryParse(Context.User?.FindFirstValue(HttpCurrentUser.BusinessClaim), out var businessId))
        {
            Context.Abort();
            return;
        }
        await Groups.AddToGroupAsync(Context.ConnectionId, GroupFor(businessId));
        await base.OnConnectedAsync();
    }
}
