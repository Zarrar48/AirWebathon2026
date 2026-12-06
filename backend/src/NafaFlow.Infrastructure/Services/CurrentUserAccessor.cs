using NafaFlow.Application;
using NafaFlow.Domain;

namespace NafaFlow.Infrastructure.Services;

// Bridge so services can resolve the validated principal lazily (public endpoints have none).
public interface ICurrentUserAccessor
{
    ICurrentUser Require();
}

public static class PrincipalGuards
{
    public static void RequireOwner(this ICurrentUser user)
    {
        if (user.Role != UserRole.Owner) throw new ForbiddenException("Only the business owner can change this.");
    }

    // Catalog writes (services, team roster): the owner or a manager
    public static void RequireManager(this ICurrentUser user)
    {
        if (user.Role != UserRole.Owner && user.Role != UserRole.Manager) throw new ForbiddenException("Only the business owner or a manager can change this.");
    }
}
