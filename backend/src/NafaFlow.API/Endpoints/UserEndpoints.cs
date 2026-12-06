using NafaFlow.Application;

namespace NafaFlow.API.Endpoints;

// User management: owner (the business admin) only. Policy "Owner" rejects managers and staff with 403 before any code runs.
public static class UserEndpoints
{
    public static void MapUsers(this IEndpointRouteBuilder api)
    {
        var users = api.MapGroup("/users").RequireAuthorization("Owner");

        users.MapGet("", async (string? q, string? role, bool? active, int? page, int? pageSize, IUserService s, CancellationToken ct) =>
                Results.Ok(await s.ListAsync(q, role, active, page, pageSize, ct)))
            .WithName("listUsers").Produces<PageResult<UserDto>>();

        users.MapPost("", async (UserIn? body, IUserService s, CancellationToken ct) =>
            {
                var created = await s.CreateAsync(body ?? new UserIn(null, null, null, null), ct);
                return Results.Created($"/api/v1/users/{created.Id}", created);
            }).WithName("createUser").Produces<UserDto>(201);

        users.MapPut("/{id:guid}", async (Guid id, UserUpdateIn? body, IUserService s, CancellationToken ct) =>
                Results.Ok(await s.UpdateAsync(id, body ?? new UserUpdateIn(null, null, null), ct)))
            .WithName("updateUser").Produces<UserDto>();

        users.MapPost("/{id:guid}/password", async (Guid id, PasswordIn? body, IUserService s, CancellationToken ct) =>
            {
                await s.SetPasswordAsync(id, body ?? new PasswordIn(null), ct);
                return Results.NoContent();
            }).WithName("setUserPassword").Produces(204);
    }
}
