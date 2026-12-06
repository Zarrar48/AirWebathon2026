using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using NafaFlow.Application;
using NafaFlow.Infrastructure.Persistence;
using NafaFlow.Infrastructure.Services;

namespace NafaFlow.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddNafaFlowInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<NafaFlowOptions>(configuration.GetSection(NafaFlowOptions.Section));

        // No retrying execution strategy: tenant-lock transactions are user-managed and must not be replayed implicitly
        services.AddDbContext<NafaFlowDbContext>(options =>
            options.UseSqlServer(configuration.GetConnectionString("DefaultConnection")));

        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<BusinessTransaction>();
        services.AddScoped<RecoveryEngine>();
        services.AddScoped<AppointmentCancellation>();
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IUserService, UserService>();
        services.AddScoped<IBusinessService, BusinessService>();
        services.AddScoped<IBusinessLogoService, BusinessLogoService>();
        services.AddScoped<ICatalogService, CatalogService>();
        services.AddScoped<ICustomerService, CustomerService>();
        services.AddScoped<IAppointmentService, AppointmentService>();
        services.AddScoped<IWaitlistService, WaitlistService>();
        services.AddScoped<IRecoveryService, RecoveryService>();
        services.AddScoped<IPublicOfferService, PublicOfferService>();
        services.AddScoped<IPortalService, PortalService>();
        services.AddScoped<IDashboardService, DashboardService>();
        services.AddScoped<ICancellationRiskService, CancellationRiskService>();
        services.AddScoped<IDatabaseProbe, DatabaseProbe>();
        services.AddHostedService<DemoSeeder>();
        return services;
    }
}
