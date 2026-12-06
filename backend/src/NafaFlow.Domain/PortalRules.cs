namespace NafaFlow.Domain;

// Customer portal rules. The portal role is a separate principal from owner/staff (UserRole) and is never stored in Users.
public static class PortalRules
{
    public const string CustomerRole = "customer";

    // A staff-created invite link stays valid for three days and works once
    public static readonly TimeSpan InviteLifetime = TimeSpan.FromHours(72);

    // The stored cancel reason is prefixed with "Cancelled by customer: " so owners can tell who cancelled (500 char column)
    public const string CancelPrefix = "Cancelled by customer: ";
    public const int CancelReasonMax = 450;

    public const string ScopeUpcoming = "upcoming";
    public const string ScopePast = "past";
    public const string ScopeAll = "all";
    public static readonly string[] Scopes = [ScopeUpcoming, ScopePast, ScopeAll];

    // Customers only ever see the first name of staff and of themselves
    public static string FirstName(string? fullName)
    {
        var trimmed = fullName?.Trim() ?? "";
        var space = trimmed.IndexOf(' ');
        return space > 0 ? trimmed[..space] : trimmed;
    }
}
