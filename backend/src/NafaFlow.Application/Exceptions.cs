namespace NafaFlow.Application;

// Domain/application failures mapped to Problem Details by the API layer.
public abstract class AppException(int status, string title, string detail, IReadOnlyDictionary<string, string[]>? errors = null)
    : Exception(detail)
{
    public int Status { get; } = status;
    public string Title { get; } = title;
    public string Detail { get; } = detail;
    public IReadOnlyDictionary<string, string[]>? Errors { get; } = errors;
}

public sealed class ValidationException(IReadOnlyDictionary<string, string[]> errors)
    : AppException(400, "Validation failed", "One or more validation errors occurred.", errors)
{
    public ValidationException(string field, string message)
        : this(new Dictionary<string, string[]> { [field] = [message] }) { }
}

public sealed class UnauthorizedAppException(string detail = "Authentication is required.")
    : AppException(401, "Unauthorized", detail);

public sealed class ForbiddenException(string detail = "You do not have permission to perform this action.")
    : AppException(403, "Forbidden", detail);

public sealed class NotFoundException(string detail = "The requested resource was not found.")
    : AppException(404, "Not found", detail);

public sealed class ConflictException(string detail, IReadOnlyDictionary<string, string[]>? errors = null)
    : AppException(409, "Conflict", detail, errors);

public sealed class GoneException(string detail)
    : AppException(410, "Gone", detail);
