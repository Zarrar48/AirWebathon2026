using System;
using System.Collections.Generic;

namespace NafaFlow.Infrastructure.Persistence.Generated;

public partial class CustomerAccountLink
{
    public Guid Id { get; set; }

    public Guid AccountId { get; set; }

    public Guid BusinessId { get; set; }

    public Guid CustomerId { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public virtual CustomerAccount Account { get; set; } = null!;

    public virtual Business Business { get; set; } = null!;

    public virtual Customer Customer { get; set; } = null!;
}
