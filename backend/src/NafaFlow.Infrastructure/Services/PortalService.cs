using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NafaFlow.Application;
using NafaFlow.Domain;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Services;

// Bridge so the portal can resolve the validated customer account lazily (public endpoints have none).
public interface ICurrentAccountAccessor
{
    Guid RequireAccountId();
}

// Customer portal. Tokens are hashed immediately and only the hash is stored; the tenant is resolved from the hash and
// everything is re-read inside the tenant lock before any decision. Customers never receive another customer's data:
// every query is rooted in CustomerAccountLinks of the authenticated account.
public sealed class PortalService(NafaFlowDbContext db, ICurrentUserAccessor staff, ICurrentAccountAccessor account,
    BusinessTransaction transaction, RecoveryEngine engine, AppointmentCancellation cancellation,
    IOptions<NafaFlowOptions> options) : IPortalService
{
    private readonly PasswordHasher<CustomerAccount> _hasher = new();

    // Verified against when the account is unknown so a miss costs the same as a wrong password
    private static readonly string DummyHash = new PasswordHasher<CustomerAccount>().HashPassword(new CustomerAccount(), "not-a-real-password-timing-only");

    // ---- Staff: create an invite --------------------------------------------------------------------------------------

    public async Task<PortalInviteCreatedDto> CreateInviteAsync(Guid customerId, CancellationToken ct)
    {
        var principal = staff.Require();
        var bid = principal.BusinessId;
        var (token, hash) = RecoveryEngine.NewToken();

        var expires = await transaction.RunAsync(bid, async _ =>
        {
            var now = engine.Now();
            var target = await db.Customers.AsNoTracking().Where(c => c.Id == customerId && c.BusinessId == bid)
                .Select(c => new { c.IsActive }).FirstOrDefaultAsync(ct)
                ?? throw new NotFoundException("Customer not found.");
            if (!target.IsActive) throw new ConflictException("This customer is inactive. Reactivate the customer before sending a portal invite.");
            if (await db.CustomerAccountLinks.AnyAsync(l => l.CustomerId == customerId && l.BusinessId == bid, ct))
                throw new ConflictException("This customer already has a portal account.");

            // A newer invite supersedes any earlier unused one
            var open = await db.PortalInvites
                .Where(i => i.BusinessId == bid && i.CustomerId == customerId && i.UsedAtUtc == null && i.ExpiresAtUtc > now)
                .ToListAsync(ct);
            foreach (var old in open) old.ExpiresAtUtc = now;

            var invite = new PortalInvite
            {
                Id = Guid.CreateVersion7(), BusinessId = bid, CustomerId = customerId, CreatedByUserId = principal.UserId,
                TokenHash = hash, ExpiresAtUtc = now + PortalRules.InviteLifetime, CreatedAtUtc = now,
            };
            db.PortalInvites.Add(invite);
            await db.SaveChangesAsync(ct);
            return invite.ExpiresAtUtc;
        }, ct);

        var url = $"{options.Value.PublicBaseUrl.TrimEnd('/')}/portal/invite/{token}";
        return new PortalInviteCreatedDto(url, expires);
    }

    // ---- Public: look at and accept an invite -------------------------------------------------------------------------

    public async Task<PortalInviteDto> GetInviteAsync(string token, CancellationToken ct)
    {
        var hash = RecoveryEngine.HashToken(token) ?? throw new NotFoundException("Invite not found.");
        var row = await (from i in db.PortalInvites.AsNoTracking()
                         where i.TokenHash == hash
                         join c in db.Customers on new { i.BusinessId, i.CustomerId } equals new { c.BusinessId, CustomerId = c.Id }
                         join b in db.Businesses on i.BusinessId equals b.Id
                         select new { i.ExpiresAtUtc, i.UsedAtUtc, c.Name, c.Email, c.IsActive, BusinessName = b.Name })
            .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Invite not found.");

        if (row.UsedAtUtc is not null) throw new ConflictException("This invite was already used.");
        if (!row.IsActive) throw new ConflictException("This invite is no longer available. Please contact the business.");
        if (row.ExpiresAtUtc <= engine.Now()) throw new GoneException("This invite has expired.");
        return new PortalInviteDto(row.BusinessName, PortalRules.FirstName(row.Name), string.IsNullOrWhiteSpace(row.Email), row.ExpiresAtUtc);
    }

    public async Task<PortalSignIn> AcceptInviteAsync(string token, PortalAcceptIn input, CancellationToken ct)
    {
        var hash = RecoveryEngine.HashToken(token) ?? throw new NotFoundException("Invite not found.");
        var found = await db.PortalInvites.AsNoTracking().Where(i => i.TokenHash == hash)
            .Select(i => new { i.Id, i.BusinessId }).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Invite not found.");
        var bid = found.BusinessId;

        var passwordErrors = new ErrorBag();
        AuthService.ValidatePassword(passwordErrors, input.Password);
        passwordErrors.ThrowIfAny();

        Guid accountId;
        try
        {
            accountId = await transaction.RunAsync(bid, async _ =>
            {
                var now = engine.Now();

                // Re-read inside the lock; never trust the pre-check
                var invite = await db.PortalInvites.FirstOrDefaultAsync(i => i.Id == found.Id && i.BusinessId == bid, ct)
                    ?? throw new NotFoundException("Invite not found.");
                if (invite.UsedAtUtc is not null) throw new ConflictException("This invite was already used.");
                if (invite.ExpiresAtUtc <= now) throw new GoneException("This invite has expired.");

                var customer = await db.Customers.AsNoTracking()
                    .FirstAsync(c => c.Id == invite.CustomerId && c.BusinessId == bid, ct);
                if (!customer.IsActive) throw new ConflictException("This invite is no longer available. Please contact the business.");
                if (await db.CustomerAccountLinks.AnyAsync(l => l.CustomerId == customer.Id, ct))
                    throw new ConflictException("This customer already has a portal account.");

                // The email on the customer record wins; a customer without one supplies it here
                var errors = new ErrorBag();
                var email = string.IsNullOrWhiteSpace(customer.Email)
                    ? Validate.Email(errors, "email", input.Email, required: true)
                    : customer.Email.Trim();
                errors.ThrowIfAny();
                var normalized = AuthService.Normalize(email!);

                var existing = await db.CustomerAccounts.FirstOrDefaultAsync(a => a.NormalizedEmail == normalized, ct);
                CustomerAccount target;
                if (existing is null)
                {
                    target = new CustomerAccount
                    {
                        Id = Guid.CreateVersion7(), Email = email!, NormalizedEmail = normalized, IsActive = true,
                        CreatedAtUtc = now, UpdatedAtUtc = now, PasswordHash = "",
                    };
                    target.PasswordHash = _hasher.HashPassword(target, input.Password!);
                    db.CustomerAccounts.Add(target);
                }
                else
                {
                    // Re-using an account (another business invited the same email) must prove ownership with its password:
                    // an invite alone never lets anyone set or replace the password of an existing account.
                    var verified = existing.IsActive
                        ? _hasher.VerifyHashedPassword(existing, existing.PasswordHash, input.Password!)
                        : PasswordVerificationResult.Failed;
                    if (verified == PasswordVerificationResult.Failed)
                        throw new UnauthorizedAppException("An account already exists for this email. Enter its existing password to link this business.");
                    target = existing;
                }

                db.CustomerAccountLinks.Add(new CustomerAccountLink
                {
                    Id = Guid.CreateVersion7(), AccountId = target.Id, BusinessId = bid, CustomerId = customer.Id, CreatedAtUtc = now,
                });
                invite.UsedAtUtc = now;
                invite.UsedByAccountId = target.Id;
                await db.SaveChangesAsync(ct);
                return target.Id;
            }, ct);
        }
        catch (DbUpdateException ex) when (BusinessTransaction.IsUniqueViolation(ex))
        {
            // Two businesses accepting for the same new email at the same instant: the loser retries
            throw new ConflictException("Another request is using this email right now. Please retry.");
        }

        return new PortalSignIn(accountId, await BuildSessionAsync(accountId, ct));
    }

    // ---- Customer session ---------------------------------------------------------------------------------------------

    public async Task<PortalSignIn> LoginAsync(PortalLoginIn input, CancellationToken ct)
    {
        var errors = new ErrorBag();
        if (string.IsNullOrWhiteSpace(input.Email)) errors.Add("email", "Email is required.");
        if (string.IsNullOrEmpty(input.Password)) errors.Add("password", "Password is required.");
        errors.ThrowIfAny();

        var normalized = AuthService.Normalize(input.Email!);
        var acct = await db.CustomerAccounts.FirstOrDefaultAsync(a => a.NormalizedEmail == normalized && a.IsActive, ct);
        PasswordVerificationResult result;
        if (acct is null)
        {
            _hasher.VerifyHashedPassword(new CustomerAccount(), DummyHash, input.Password!);   // same cost as a real check
            result = PasswordVerificationResult.Failed;
        }
        else result = _hasher.VerifyHashedPassword(acct, acct.PasswordHash, input.Password!);
        if (acct is null || result == PasswordVerificationResult.Failed)
            throw new UnauthorizedAppException("Invalid email or password.");

        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            acct.PasswordHash = _hasher.HashPassword(acct, input.Password!);
            await db.SaveChangesAsync(ct);
        }
        return new PortalSignIn(acct.Id, await BuildSessionAsync(acct.Id, ct));
    }

    public Task<PortalSessionDto> GetSessionAsync(CancellationToken ct) => BuildSessionAsync(account.RequireAccountId(), ct);

    public Task<bool> IsAccountValidAsync(Guid accountId, CancellationToken ct)
        => db.CustomerAccounts.AsNoTracking().AnyAsync(a => a.Id == accountId && a.IsActive, ct);

    private async Task<PortalSessionDto> BuildSessionAsync(Guid accountId, CancellationToken ct)
    {
        var acct = await db.CustomerAccounts.AsNoTracking().FirstOrDefaultAsync(a => a.Id == accountId && a.IsActive, ct)
            ?? throw new UnauthorizedAppException();
        var links = await (from l in db.CustomerAccountLinks.AsNoTracking()
                           where l.AccountId == accountId
                           join b in db.Businesses on l.BusinessId equals b.Id
                           join c in db.Customers on new { l.BusinessId, l.CustomerId } equals new { c.BusinessId, CustomerId = c.Id }
                           where c.IsActive
                           orderby b.Name, b.Id
                           select new { BusinessId = b.Id, BusinessName = b.Name, CustomerName = c.Name }).ToListAsync(ct);
        return new PortalSessionDto(acct.Email,
            links.Select(l => new PortalBusinessDto(l.BusinessId, l.BusinessName, PortalRules.FirstName(l.CustomerName))).ToList());
    }

    // ---- Customer appointments ----------------------------------------------------------------------------------------

    // Object initializer (not a constructor) so filters compose into SQL
    private sealed class Row
    {
        public Guid Id { get; init; }
        public string BusinessName { get; init; } = "";
        public string ServiceName { get; init; } = "";
        public string StaffName { get; init; } = "";
        public DateTimeOffset StartAtUtc { get; init; }
        public DateTimeOffset EndAtUtc { get; init; }
        public decimal Price { get; init; }
        public string Status { get; init; } = "";
        public string PaymentStatus { get; init; } = "";

        public PortalAppointmentDto ToDto(DateTimeOffset now) => new(Id, BusinessName, ServiceName, PortalRules.FirstName(StaffName),
            StartAtUtc, EndAtUtc, Price, "PKR", Status, Status == AppointmentStatus.Confirmed && StartAtUtc > now, PaymentStatus);
    }

    // Rooted in the account's links: another customer's appointment (even in the same business, even with the same email)
    // can never match because the join requires the exact (BusinessId, CustomerId) pair linked to this account.
    private IQueryable<Row> OwnRows(Guid accountId) =>
        from l in db.CustomerAccountLinks.AsNoTracking()
        where l.AccountId == accountId
        join cu in db.Customers on new { l.BusinessId, l.CustomerId } equals new { cu.BusinessId, CustomerId = cu.Id }
        where cu.IsActive
        join a in db.Appointments on new { l.BusinessId, l.CustomerId } equals new { a.BusinessId, a.CustomerId }
        join b in db.Businesses on a.BusinessId equals b.Id
        join sv in db.Services on a.ServiceId equals sv.Id
        join st in db.StaffMembers on a.StaffId equals st.Id
        select new Row { Id = a.Id, BusinessName = b.Name, ServiceName = sv.Name, StaffName = st.Name, StartAtUtc = a.StartAtUtc, EndAtUtc = a.EndAtUtc, Price = a.Price, Status = a.Status, PaymentStatus = a.PaymentStatus };

    public async Task<PageResult<PortalAppointmentDto>> ListAppointmentsAsync(string? scope, int? page, int? pageSize, CancellationToken ct)
    {
        var accountId = account.RequireAccountId();
        var errors = new ErrorBag();
        scope ??= PortalRules.ScopeUpcoming;
        if (!PortalRules.Scopes.Contains(scope)) errors.Add("scope", "Scope must be upcoming, past or all.");
        errors.ThrowIfAny();

        var now = engine.Now();
        var (p, size) = Validate.Paging(page, pageSize);
        var query = OwnRows(accountId);
        if (scope == PortalRules.ScopeUpcoming) query = query.Where(a => a.StartAtUtc > now && a.Status == AppointmentStatus.Confirmed);
        else if (scope == PortalRules.ScopePast) query = query.Where(a => !(a.StartAtUtc > now && a.Status == AppointmentStatus.Confirmed));

        var total = await query.CountAsync(ct);
        var ordered = scope == PortalRules.ScopeUpcoming
            ? query.OrderBy(a => a.StartAtUtc).ThenBy(a => a.Id)
            : query.OrderByDescending(a => a.StartAtUtc).ThenBy(a => a.Id);
        var rows = await ordered.Skip((p - 1) * size).Take(size).ToListAsync(ct);
        return new PageResult<PortalAppointmentDto>(rows.Select(r => r.ToDto(now)).ToList(), total, p, size);
    }

    public async Task<PortalAppointmentDto> CancelAppointmentAsync(Guid id, PortalCancelIn input, CancellationToken ct)
    {
        var accountId = account.RequireAccountId();
        var errors = new ErrorBag();
        var reason = input.Reason?.Trim() ?? "";
        if (reason.Length == 0) errors.Add("reason", "A reason is required.");
        else if (reason.Length > PortalRules.CancelReasonMax) errors.Add("reason", $"Must be at most {PortalRules.CancelReasonMax} characters.");
        errors.ThrowIfAny();

        // Ownership: the appointment must belong to a Customer row linked to this account; anything else is a 404
        var bid = await (from a in db.Appointments.AsNoTracking()
                         where a.Id == id
                         join l in db.CustomerAccountLinks on new { a.BusinessId, a.CustomerId } equals new { l.BusinessId, l.CustomerId }
                         join cu in db.Customers on new { l.BusinessId, l.CustomerId } equals new { cu.BusinessId, CustomerId = cu.Id }
                         where l.AccountId == accountId && cu.IsActive
                         select (Guid?)a.BusinessId).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Appointment not found.");

        await cancellation.CancelAsync(bid, id, PortalRules.CancelPrefix + reason, requireFuture: true, ct);

        var now = engine.Now();
        var row = await OwnRows(accountId).Where(r => r.Id == id).FirstAsync(ct);
        return row.ToDto(now);
    }
}
