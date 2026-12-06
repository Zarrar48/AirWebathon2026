using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using NafaFlow.Infrastructure.Persistence.Generated;

namespace NafaFlow.Infrastructure.Persistence;

public partial class NafaFlowDbContext : DbContext
{
    public NafaFlowDbContext(DbContextOptions<NafaFlowDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Appointment> Appointments { get; set; }

    public virtual DbSet<Business> Businesses { get; set; }

    public virtual DbSet<BusinessLogo> BusinessLogos { get; set; }

    public virtual DbSet<Customer> Customers { get; set; }

    public virtual DbSet<CustomerAccount> CustomerAccounts { get; set; }

    public virtual DbSet<CustomerAccountLink> CustomerAccountLinks { get; set; }

    public virtual DbSet<PortalInvite> PortalInvites { get; set; }

    public virtual DbSet<RecoveryCase> RecoveryCases { get; set; }

    public virtual DbSet<RecoveryOffer> RecoveryOffers { get; set; }

    public virtual DbSet<SchemaVersion> SchemaVersions { get; set; }

    public virtual DbSet<Service> Services { get; set; }

    public virtual DbSet<StaffMember> StaffMembers { get; set; }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<WaitlistEntry> WaitlistEntries { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Appointment>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.CustomerId, e.StartAtUtc }, "IX_Appointments_Customer");

            entity.HasIndex(e => new { e.BusinessId, e.StaffId, e.StartAtUtc }, "IX_Appointments_Staff");

            entity.HasIndex(e => new { e.BusinessId, e.StartAtUtc, e.Id }, "IX_Appointments_Start");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_Appointments_Tenant").IsUnique();

            entity.HasIndex(e => e.RecoveryCaseId, "UX_Appointments_RecoveryCaseId")
                .IsUnique()
                .HasFilter("([RecoveryCaseId] IS NOT NULL)");

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_Appointments_Id");
            entity.Property(e => e.CancelReason).HasMaxLength(500);
            entity.Property(e => e.CancelledAtUtc).HasPrecision(0);
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Appointments_CreatedAtUtc");
            entity.Property(e => e.EndAtUtc).HasPrecision(0);
            entity.Property(e => e.Notes).HasMaxLength(500);
            entity.Property(e => e.PaidAtUtc).HasPrecision(0);
            entity.Property(e => e.PaymentStatus)
                .HasMaxLength(10)
                .HasDefaultValue("unpaid", "DF_Appointments_PaymentStatus");
            entity.Property(e => e.Price).HasColumnType("decimal(18, 2)");
            entity.Property(e => e.RowVersion)
                .IsRowVersion()
                .IsConcurrencyToken();
            entity.Property(e => e.StartAtUtc).HasPrecision(0);
            entity.Property(e => e.Status)
                .HasMaxLength(20)
                .HasDefaultValue("confirmed", "DF_Appointments_Status");
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Appointments_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.Appointments)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Appointments_Businesses");

            entity.HasOne(d => d.Customer).WithMany(p => p.Appointments)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.CustomerId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Appointments_Customers");

            entity.HasOne(d => d.RecoveryCase).WithMany(p => p.Appointments)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.RecoveryCaseId })
                .HasConstraintName("FK_Appointments_RecoveryCases");

            entity.HasOne(d => d.Service).WithMany(p => p.Appointments)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.ServiceId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Appointments_Services");

            entity.HasOne(d => d.StaffMember).WithMany(p => p.Appointments)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.StaffId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Appointments_Staff");
        });

        modelBuilder.Entity<Business>(entity =>
        {
            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_Businesses_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Businesses_CreatedAtUtc");
            entity.Property(e => e.Currency)
                .HasMaxLength(3)
                .IsUnicode(false)
                .IsFixedLength()
                .HasDefaultValue("PKR", "DF_Businesses_Currency");
            entity.Property(e => e.Name).HasMaxLength(100);
            entity.Property(e => e.TimeZone)
                .HasMaxLength(64)
                .HasDefaultValue("Asia/Karachi", "DF_Businesses_TimeZone");
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Businesses_UpdatedAtUtc");
            entity.Property(e => e.WorkEndMinute).HasDefaultValue((short)1260, "DF_Businesses_WorkEndMinute");
            entity.Property(e => e.WorkStartMinute).HasDefaultValue((short)540, "DF_Businesses_WorkStartMinute");
        });

        modelBuilder.Entity<BusinessLogo>(entity =>
        {
            entity.HasKey(e => e.BusinessId);

            entity.Property(e => e.BusinessId).ValueGeneratedNever();
            entity.Property(e => e.ContentType).HasMaxLength(32);
            entity.Property(e => e.Sha256)
                .HasMaxLength(32)
                .IsFixedLength();
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_BusinessLogos_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithOne(p => p.BusinessLogo)
                .HasForeignKey<BusinessLogo>(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_BusinessLogos_Businesses");
        });

        modelBuilder.Entity<Customer>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.Name, e.Id }, "IX_Customers_Business");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_Customers_Tenant").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_Customers_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Customers_CreatedAtUtc");
            entity.Property(e => e.Email).HasMaxLength(254);
            entity.Property(e => e.IsActive).HasDefaultValue(true, "DF_Customers_IsActive");
            entity.Property(e => e.Name).HasMaxLength(100);
            entity.Property(e => e.Phone).HasMaxLength(16);
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Customers_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.Customers)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Customers_Businesses");
        });

        modelBuilder.Entity<CustomerAccount>(entity =>
        {
            entity.HasIndex(e => e.NormalizedEmail, "UX_CustomerAccounts_NormalizedEmail").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_CustomerAccounts_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_CustomerAccounts_CreatedAtUtc");
            entity.Property(e => e.Email).HasMaxLength(254);
            entity.Property(e => e.IsActive).HasDefaultValue(true, "DF_CustomerAccounts_IsActive");
            entity.Property(e => e.NormalizedEmail).HasMaxLength(254);
            entity.Property(e => e.PasswordHash).HasMaxLength(512);
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_CustomerAccounts_UpdatedAtUtc");
        });

        modelBuilder.Entity<CustomerAccountLink>(entity =>
        {
            entity.HasIndex(e => e.AccountId, "IX_CustomerAccountLinks_Account");

            entity.HasIndex(e => e.CustomerId, "UX_CustomerAccountLinks_Customer").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_CustomerAccountLinks_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_CustomerAccountLinks_CreatedAtUtc");

            entity.HasOne(d => d.Account).WithMany(p => p.CustomerAccountLinks)
                .HasForeignKey(d => d.AccountId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_CustomerAccountLinks_Accounts");

            entity.HasOne(d => d.Business).WithMany(p => p.CustomerAccountLinks)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_CustomerAccountLinks_Businesses");

            entity.HasOne(d => d.Customer).WithMany(p => p.CustomerAccountLinks)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.CustomerId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_CustomerAccountLinks_Customers");
        });

        modelBuilder.Entity<PortalInvite>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.CustomerId, e.UsedAtUtc, e.ExpiresAtUtc }, "IX_PortalInvites_Customer");

            entity.HasIndex(e => e.TokenHash, "UX_PortalInvites_TokenHash").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_PortalInvites_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_PortalInvites_CreatedAtUtc");
            entity.Property(e => e.ExpiresAtUtc).HasPrecision(0);
            entity.Property(e => e.TokenHash)
                .HasMaxLength(32)
                .IsFixedLength();
            entity.Property(e => e.UsedAtUtc).HasPrecision(0);

            entity.HasOne(d => d.Business).WithMany(p => p.PortalInvites)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_PortalInvites_Businesses");

            entity.HasOne(d => d.UsedByAccount).WithMany(p => p.PortalInvites)
                .HasForeignKey(d => d.UsedByAccountId)
                .HasConstraintName("FK_PortalInvites_Accounts");

            entity.HasOne(d => d.User).WithMany(p => p.PortalInvites)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.CreatedByUserId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_PortalInvites_Users");

            entity.HasOne(d => d.Customer).WithMany(p => p.PortalInvites)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.CustomerId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_PortalInvites_Customers");
        });

        modelBuilder.Entity<RecoveryCase>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.Status }, "IX_RecoveryCases_Status");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_RecoveryCases_Tenant").IsUnique();

            entity.HasIndex(e => e.OriginalAppointmentId, "UX_RecoveryCases_OriginalAppointmentId").IsUnique();

            entity.HasIndex(e => e.ReplacementAppointmentId, "UX_RecoveryCases_ReplacementAppointmentId")
                .IsUnique()
                .HasFilter("([ReplacementAppointmentId] IS NOT NULL)");

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_RecoveryCases_Id");
            entity.Property(e => e.CloseReason).HasMaxLength(500);
            entity.Property(e => e.CloseReasonCode).HasMaxLength(24);
            entity.Property(e => e.ClosedAtUtc).HasPrecision(0);
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_RecoveryCases_CreatedAtUtc");
            entity.Property(e => e.RowVersion)
                .IsRowVersion()
                .IsConcurrencyToken();
            entity.Property(e => e.Status)
                .HasMaxLength(16)
                .HasDefaultValue("open", "DF_RecoveryCases_Status");
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_RecoveryCases_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.RecoveryCases)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_RecoveryCases_Businesses");

            entity.HasOne(d => d.Appointment).WithMany(p => p.RecoveryCaseAppointments)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.OriginalAppointmentId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_RecoveryCases_OriginalAppointment");

            entity.HasOne(d => d.AppointmentNavigation).WithMany(p => p.RecoveryCaseAppointmentNavigations)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.ReplacementAppointmentId })
                .HasConstraintName("FK_RecoveryCases_ReplacementAppointment");
        });

        modelBuilder.Entity<RecoveryOffer>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.RecoveryCaseId, e.Status, e.ExpiresAtUtc }, "IX_RecoveryOffers_Case");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_RecoveryOffers_Tenant").IsUnique();

            entity.HasIndex(e => e.RecoveryCaseId, "UX_RecoveryOffers_AcceptedPerCase")
                .IsUnique()
                .HasFilter("([Status]=N'accepted')");

            entity.HasIndex(e => new { e.RecoveryCaseId, e.WaitlistEntryId }, "UX_RecoveryOffers_CaseCandidate").IsUnique();

            entity.HasIndex(e => e.RecoveryCaseId, "UX_RecoveryOffers_PendingPerCase")
                .IsUnique()
                .HasFilter("([Status]=N'pending')");

            entity.HasIndex(e => e.TokenHash, "UX_RecoveryOffers_TokenHash").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_RecoveryOffers_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_RecoveryOffers_CreatedAtUtc");
            entity.Property(e => e.ExpiresAtUtc).HasPrecision(0);
            entity.Property(e => e.RespondedAtUtc).HasPrecision(0);
            entity.Property(e => e.RowVersion)
                .IsRowVersion()
                .IsConcurrencyToken();
            entity.Property(e => e.Status)
                .HasMaxLength(16)
                .HasDefaultValue("pending", "DF_RecoveryOffers_Status");
            entity.Property(e => e.TokenHash)
                .HasMaxLength(32)
                .IsFixedLength();
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_RecoveryOffers_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.RecoveryOffers)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_RecoveryOffers_Businesses");

            entity.HasOne(d => d.RecoveryCase).WithMany(p => p.RecoveryOffers)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.RecoveryCaseId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_RecoveryOffers_Cases");

            entity.HasOne(d => d.WaitlistEntry).WithMany(p => p.RecoveryOffers)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.WaitlistEntryId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_RecoveryOffers_Waitlist");
        });

        modelBuilder.Entity<SchemaVersion>(entity =>
        {
            entity.HasKey(e => e.ScriptName);

            entity.Property(e => e.ScriptName).HasMaxLength(200);
            entity.Property(e => e.AppliedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_SchemaVersions_AppliedAtUtc");
        });

        modelBuilder.Entity<Service>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.Name, e.Id }, "IX_Services_Business");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_Services_Tenant").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_Services_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Services_CreatedAtUtc");
            entity.Property(e => e.IsActive).HasDefaultValue(true, "DF_Services_IsActive");
            entity.Property(e => e.Name).HasMaxLength(100);
            entity.Property(e => e.Price).HasColumnType("decimal(18, 2)");
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Services_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.Services)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Services_Businesses");
        });

        modelBuilder.Entity<StaffMember>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.Name, e.Id }, "IX_StaffMembers_Business");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_StaffMembers_Tenant").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_StaffMembers_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_StaffMembers_CreatedAtUtc");
            entity.Property(e => e.IsActive).HasDefaultValue(true, "DF_StaffMembers_IsActive");
            entity.Property(e => e.Name).HasMaxLength(100);
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_StaffMembers_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.StaffMembers)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_StaffMembers_Businesses");
        });

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_Users_Tenant").IsUnique();

            entity.HasIndex(e => e.NormalizedEmail, "UX_Users_NormalizedEmail").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_Users_Id");
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Users_CreatedAtUtc");
            entity.Property(e => e.Email).HasMaxLength(254);
            entity.Property(e => e.IsActive).HasDefaultValue(true, "DF_Users_IsActive");
            entity.Property(e => e.Name).HasMaxLength(100);
            entity.Property(e => e.NormalizedEmail).HasMaxLength(254);
            entity.Property(e => e.PasswordHash).HasMaxLength(512);
            entity.Property(e => e.Role).HasMaxLength(16);
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_Users_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.Users)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_Users_Businesses");
        });

        modelBuilder.Entity<WaitlistEntry>(entity =>
        {
            entity.HasIndex(e => new { e.BusinessId, e.ServiceId, e.Status }, "IX_WaitlistEntries_Service");

            entity.HasIndex(e => new { e.BusinessId, e.Id }, "UQ_WaitlistEntries_Tenant").IsUnique();

            entity.Property(e => e.Id).HasDefaultValueSql("(newsequentialid())", "DF_WaitlistEntries_Id");
            entity.Property(e => e.AvailableFromUtc).HasPrecision(0);
            entity.Property(e => e.AvailableToUtc).HasPrecision(0);
            entity.Property(e => e.CreatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_WaitlistEntries_CreatedAtUtc");
            entity.Property(e => e.Priority)
                .HasMaxLength(16)
                .HasDefaultValue("normal", "DF_WaitlistEntries_Priority");
            entity.Property(e => e.RowVersion)
                .IsRowVersion()
                .IsConcurrencyToken();
            entity.Property(e => e.Status)
                .HasMaxLength(16)
                .HasDefaultValue("waiting", "DF_WaitlistEntries_Status");
            entity.Property(e => e.UpdatedAtUtc)
                .HasPrecision(0)
                .HasDefaultValueSql("(todatetimeoffset(sysutcdatetime(),'+00:00'))", "DF_WaitlistEntries_UpdatedAtUtc");

            entity.HasOne(d => d.Business).WithMany(p => p.WaitlistEntries)
                .HasForeignKey(d => d.BusinessId)
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_WaitlistEntries_Businesses");

            entity.HasOne(d => d.Customer).WithMany(p => p.WaitlistEntries)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.CustomerId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_WaitlistEntries_Customers");

            entity.HasOne(d => d.StaffMember).WithMany(p => p.WaitlistEntries)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.PreferredStaffId })
                .HasConstraintName("FK_WaitlistEntries_Staff");

            entity.HasOne(d => d.Service).WithMany(p => p.WaitlistEntries)
                .HasPrincipalKey(p => new { p.BusinessId, p.Id })
                .HasForeignKey(d => new { d.BusinessId, d.ServiceId })
                .OnDelete(DeleteBehavior.ClientSetNull)
                .HasConstraintName("FK_WaitlistEntries_Services");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
