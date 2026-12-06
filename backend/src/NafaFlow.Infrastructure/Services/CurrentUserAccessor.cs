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
}
