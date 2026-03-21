---
name: dotnet-aspnet-patterns
description: ASP.NET Core, Entity Framework Core, OpenTelemetry, and .NET Aspire patterns for building production-ready .NET web applications.
origin: ECC
---

# ASP.NET Core & .NET Patterns

## When to Use

Apply these patterns when building ASP.NET Core web APIs, background services, or distributed systems with .NET 8/9. Reference specific sections when designing middleware pipelines, configuring observability, or setting up local development orchestration with .NET Aspire.

---

## 1. Minimal APIs vs Controllers

Prefer Minimal APIs for microservices and focused APIs. Use controllers when you need rich filter pipelines, complex model binding, or a large team familiar with MVC conventions.

### Route Groups and Typed Results

```csharp
// Program.cs
var products = app.MapGroup("/products")
    .WithTags("Products")
    .RequireAuthorization();

products.MapGet("/", async (IProductService svc, CancellationToken ct) =>
    TypedResults.Ok(await svc.GetAllAsync(ct)));

products.MapGet("/{id:int}", async (int id, IProductService svc, CancellationToken ct) =>
    await svc.GetByIdAsync(id, ct) is { } product
        ? TypedResults.Ok(product)
        : TypedResults.NotFound());

products.MapPost("/", async (CreateProductRequest req, IProductService svc, CancellationToken ct) =>
{
    var product = await svc.CreateAsync(req, ct);
    return TypedResults.CreatedAtRoute(product, "GetProductById", new { id = product.Id });
})
.WithName("CreateProduct")
.Produces<ProductResponse>(StatusCodes.Status201Created)
.ProducesValidationProblem();
```

### Endpoint Filters

```csharp
// Validation filter applied to a group
products.AddEndpointFilter<ValidationFilter<CreateProductRequest>>();

public sealed class ValidationFilter<T> : IEndpointFilter
{
    private readonly IValidator<T> _validator;

    public ValidationFilter(IValidator<T> validator) => _validator = validator;

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var argument = ctx.Arguments.OfType<T>().FirstOrDefault();
        if (argument is not null)
        {
            var result = await _validator.ValidateAsync(argument);
            if (!result.IsValid)
                return TypedResults.ValidationProblem(result.ToDictionary());
        }
        return await next(ctx);
    }
}
```

---

## 2. Middleware Pipeline

### Custom Middleware

Ordering matters: exception handling first, then auth, then routing, then endpoints.

```csharp
// Implement IMiddleware for DI-friendly middleware
public sealed class CorrelationIdMiddleware : IMiddleware
{
    private const string HeaderName = "X-Correlation-Id";

    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var correlationId = context.Request.Headers[HeaderName].FirstOrDefault()
            ?? Guid.NewGuid().ToString("N");

        context.Items["CorrelationId"] = correlationId;
        context.Response.Headers[HeaderName] = correlationId;

        using (Serilog.Context.LogContext.PushProperty("CorrelationId", correlationId))
        {
            await next(context);
        }
    }
}

// Registration
builder.Services.AddTransient<CorrelationIdMiddleware>();
app.UseMiddleware<CorrelationIdMiddleware>();
```

### Short-Circuiting

```csharp
app.Use(async (context, next) =>
{
    if (context.Request.Path == "/internal" && !context.Connection.LocalIpAddress?.IsLoopback() == true)
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return; // short-circuit, do not call next
    }
    await next(context);
});
```

### Recommended Ordering

```csharp
app.UseExceptionHandler("/error");
app.UseHsts();
app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<CorrelationIdMiddleware>();
app.MapControllers();
```

---

## 3. Authentication and Authorization

### JWT Bearer Setup

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.Authority = builder.Configuration["Auth:Authority"];
        options.Audience = builder.Configuration["Auth:Audience"];
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30)
        };
    });
```

### Policy-Based Authorization

```csharp
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("SeniorEditor", policy =>
        policy.RequireClaim("role", "editor")
              .RequireClaim("seniority", "senior"));
});

// On endpoint
products.MapDelete("/{id:int}", ...)
    .RequireAuthorization("SeniorEditor");
```

### Resource-Based Authorization

```csharp
public sealed class DocumentOwnerRequirement : IAuthorizationRequirement { }

public sealed class DocumentAuthorizationHandler
    : AuthorizationHandler<DocumentOwnerRequirement, Document>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        DocumentOwnerRequirement requirement,
        Document resource)
    {
        if (context.User.FindFirstValue(ClaimTypes.NameIdentifier) == resource.OwnerId)
            context.Succeed(requirement);

        return Task.CompletedTask;
    }
}

// In endpoint handler
var authResult = await authService.AuthorizeAsync(user, document, new DocumentOwnerRequirement());
if (!authResult.Succeeded) return TypedResults.Forbid();
```

---

## 4. Entity Framework Core

### DbContext Design

```csharp
public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Order> Orders => Set<Order>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);
    }
}

// IEntityTypeConfiguration keeps configuration cohesive
public sealed class ProductConfiguration : IEntityTypeConfiguration<Product>
{
    public void Configure(EntityTypeBuilder<Product> builder)
    {
        builder.HasKey(p => p.Id);
        builder.Property(p => p.Name).HasMaxLength(200).IsRequired();
        builder.OwnsOne(p => p.Price, money =>
        {
            money.Property(m => m.Amount).HasColumnName("Price").HasPrecision(18, 4);
            money.Property(m => m.Currency).HasColumnName("Currency").HasMaxLength(3);
        });
        builder.HasIndex(p => p.Sku).IsUnique();
    }
}
```

### Migrations

```bash
# Add migration
dotnet ef migrations add AddProductSkuIndex --project src/Infrastructure --startup-project src/Api

# Apply at startup (dev only - use dedicated migration runner in production)
dotnet ef database update
```

Apply migrations at startup for development; in production use a migration runner or `MigrationHostedService`.

### Query Optimization

```csharp
// Use AsNoTracking for read-only queries
var products = await db.Products
    .AsNoTracking()
    .Where(p => p.IsActive)
    .Select(p => new ProductSummary(p.Id, p.Name, p.Price.Amount))
    .ToListAsync(ct);

// AsSplitQuery to avoid cartesian explosion on collections
var orders = await db.Orders
    .Include(o => o.Lines)
    .Include(o => o.Tags)
    .AsSplitQuery()
    .ToListAsync(ct);

// Compiled queries for hot paths
private static readonly Func<AppDbContext, int, Task<Product?>> GetProductById =
    EF.CompileAsyncQuery((AppDbContext db, int id) =>
        db.Products.FirstOrDefault(p => p.Id == id));
```

### Value Converters

```csharp
builder.Property(p => p.Status)
    .HasConversion(
        v => v.ToString(),
        v => Enum.Parse<ProductStatus>(v));
```

---

## 5. Background Services

### BackgroundService with Periodic Timer (.NET 8+)

```csharp
public sealed class MetricsSyncService(
    IServiceScopeFactory scopeFactory,
    ILogger<MetricsSyncService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5));

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            await using var scope = scopeFactory.CreateAsyncScope();
            var service = scope.ServiceProvider.GetRequiredService<IMetricsSync>();

            try
            {
                await service.SyncAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Metrics sync failed");
            }
        }
    }
}

// Registration
builder.Services.AddHostedService<MetricsSyncService>();
```

---

## 6. Configuration

### Hierarchy and IOptions

```csharp
// appsettings.json < appsettings.{Environment}.json < Environment Variables < User Secrets

// Bind strongly typed options
builder.Services.AddOptions<DatabaseOptions>()
    .BindConfiguration("Database")
    .ValidateDataAnnotations()
    .ValidateOnStart();

public sealed class DatabaseOptions
{
    [Required] public string ConnectionString { get; init; } = string.Empty;
    [Range(1, 500)] public int MaxPoolSize { get; init; } = 100;
}

// Consume via IOptions<T> (singleton lifetime) or IOptionsSnapshot<T> (per-request)
public sealed class ProductRepository(IOptions<DatabaseOptions> opts) { }
```

### User Secrets (Development)

```bash
dotnet user-secrets init
dotnet user-secrets set "Database:ConnectionString" "Host=localhost;..."
```

---

## 7. Health Checks

```csharp
builder.Services.AddHealthChecks()
    .AddDbContextCheck<AppDbContext>("database")
    .AddRedis(builder.Configuration["Redis:ConnectionString"]!, "redis")
    .AddCheck<ExternalApiHealthCheck>("payment-gateway", tags: ["external"]);

app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false // liveness: just returns 200 if app is up
});

app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready") || check.Tags.Count == 0,
    ResponseWriter = UIResponseWriter.WriteHealthCheckUIResponse
});

// Custom health check
public sealed class ExternalApiHealthCheck(HttpClient client) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context, CancellationToken ct)
    {
        try
        {
            using var response = await client.GetAsync("/ping", ct);
            return response.IsSuccessStatusCode
                ? HealthCheckResult.Healthy()
                : HealthCheckResult.Degraded($"Status: {response.StatusCode}");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy(exception: ex);
        }
    }
}
```

---

## 8. OpenAPI

### .NET 9 Microsoft.AspNetCore.OpenApi

```csharp
builder.Services.AddOpenApi(options =>
{
    options.AddDocumentTransformer<BearerSecuritySchemeTransformer>();
});

app.MapOpenApi();          // serves /openapi/v1.json
app.UseSwaggerUI(c => c.SwaggerEndpoint("/openapi/v1.json", "API v1"));

// Annotate endpoints
products.MapPost("/", Handler)
    .WithSummary("Create a product")
    .WithDescription("Creates a new product and returns the created resource.")
    .WithOpenApi(op =>
    {
        op.Deprecated = false;
        return op;
    });
```

---

## 9. Structured Logging with Serilog

```csharp
// Program.cs - bootstrap logger first
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateBootstrapLogger();

builder.Host.UseSerilog((ctx, services, config) => config
    .ReadFrom.Configuration(ctx.Configuration)
    .ReadFrom.Services(services)
    .Enrich.FromLogContext()
    .Enrich.WithMachineName()
    .Enrich.WithEnvironmentName()
    .WriteTo.Console(new CompactJsonFormatter())
    .WriteTo.Seq(ctx.Configuration["Seq:Url"]!));

// Request logging middleware
app.UseSerilogRequestLogging(options =>
{
    options.MessageTemplate = "HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms";
    options.EnrichDiagnosticContext = (diagnosticContext, httpContext) =>
    {
        diagnosticContext.Set("CorrelationId", httpContext.Items["CorrelationId"]);
        diagnosticContext.Set("UserAgent", httpContext.Request.Headers.UserAgent.ToString());
    };
});
```

---

## 10. OpenTelemetry

### Full Setup in Program.cs

```csharp
var serviceName = "ProductsApi";
var serviceVersion = "1.0.0";

// Define ActivitySource for custom traces
var activitySource = new ActivitySource(serviceName, serviceVersion);
builder.Services.AddSingleton(activitySource);

builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource
        .AddService(serviceName, serviceVersion: serviceVersion)
        .AddAttributes(new Dictionary<string, object>
        {
            ["deployment.environment"] = builder.Environment.EnvironmentName
        }))
    .WithTracing(tracing => tracing
        .AddAspNetCoreInstrumentation(options =>
        {
            options.RecordException = true;
            options.Filter = ctx => ctx.Request.Path != "/health/live";
        })
        .AddHttpClientInstrumentation()
        .AddEntityFrameworkCoreInstrumentation(options => options.SetDbStatementForText = true)
        .AddSource(serviceName)
        .AddOtlpExporter())
    .WithMetrics(metrics => metrics
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddRuntimeInstrumentation()
        .AddMeter(serviceName)
        .AddOtlpExporter())
    .WithLogging(logging => logging
        .AddOtlpExporter());
```

### Custom Spans and Baggage

```csharp
public sealed class ProductService(ActivitySource activitySource, AppDbContext db)
{
    public async Task<Product?> GetByIdAsync(int id, CancellationToken ct)
    {
        using var activity = activitySource.StartActivity("ProductService.GetById");
        activity?.SetTag("product.id", id);
        activity?.SetBaggage("tenant.id", TenantContext.Current);

        var product = await db.Products.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == id, ct);

        activity?.SetTag("product.found", product is not null);
        return product;
    }
}
```

### Custom Metrics

```csharp
public sealed class ProductMetrics
{
    private readonly Counter<long> _created;
    private readonly Histogram<double> _processingTime;
    private readonly ObservableGauge<int> _activeProducts;
    private readonly AppDbContext _db;

    public ProductMetrics(IMeterFactory meterFactory, AppDbContext db)
    {
        _db = db;
        var meter = meterFactory.Create("ProductsApi", "1.0.0");
        _created = meter.CreateCounter<long>("products.created", description: "Number of products created");
        _processingTime = meter.CreateHistogram<double>("products.processing_time_ms", unit: "ms");
        _activeProducts = meter.CreateObservableGauge<int>(
            "products.active_count",
            () => _db.Products.Count(p => p.IsActive));
    }

    public void RecordCreated(string category) =>
        _created.Add(1, new TagList { { "category", category } });

    public IDisposable MeasureProcessing() =>
        new ProcessingTimer(_processingTime, Stopwatch.StartNew());

    private sealed class ProcessingTimer(Histogram<double> histogram, Stopwatch stopwatch) : IDisposable
    {
        public void Dispose() => histogram.Record(stopwatch.Elapsed.TotalMilliseconds);
    }
}

builder.Services.AddSingleton<ProductMetrics>();
```

### OTLP Exporter Configuration

```json
// appsettings.json
{
  "OpenTelemetry": {
    "Endpoint": "http://localhost:4317"
  }
}
```

```csharp
// Environment variable override
// OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4317
```

---

## 11. .NET Aspire

### AppHost Project Structure

```
MyApp.sln
├── src/
│   ├── MyApp.Api/             (ASP.NET Core Web API)
│   ├── MyApp.Worker/          (Background worker)
│   └── MyApp.ServiceDefaults/ (Shared Aspire defaults)
└── aspire/
    └── MyApp.AppHost/         (Aspire orchestration)
```

### AppHost Program.cs

```csharp
var builder = DistributedApplication.CreateBuilder(args);

// Infrastructure resources
var postgres = builder.AddPostgres("postgres")
    .WithDataVolume()
    .WithPgAdmin();

var redis = builder.AddRedis("redis")
    .WithRedisCommander();

var rabbitMq = builder.AddRabbitMQ("messaging")
    .WithManagementPlugin();

var db = postgres.AddDatabase("appdb");

// Application projects
var api = builder.AddProject<Projects.MyApp_Api>("api")
    .WithReference(db)
    .WithReference(redis)
    .WithReference(rabbitMq)
    .WithEnvironment("Auth__Authority", "https://login.example.com");

builder.AddProject<Projects.MyApp_Worker>("worker")
    .WithReference(db)
    .WithReference(rabbitMq)
    .WithReference(api);  // enables service discovery: http://api

builder.Build().Run();
```

### ServiceDefaults (Shared Configuration)

```csharp
// MyApp.ServiceDefaults/Extensions.cs
public static class ServiceDefaultsExtensions
{
    public static IHostApplicationBuilder AddServiceDefaults(this IHostApplicationBuilder builder)
    {
        builder.ConfigureOpenTelemetry();  // wired automatically by Aspire
        builder.AddDefaultHealthChecks();
        builder.Services.AddServiceDiscovery();
        builder.Services.ConfigureHttpClientDefaults(http =>
        {
            http.AddStandardResilienceHandler();
            http.AddServiceDiscovery();
        });
        return builder;
    }
}

// In each project's Program.cs
builder.AddServiceDefaults();
```

### Aspire Component Packages

```xml
<!-- In MyApp.Api/MyApp.Api.csproj -->
<PackageReference Include="Aspire.Npgsql.EntityFrameworkCore.PostgreSQL" Version="9.*" />
<PackageReference Include="Aspire.StackExchange.Redis" Version="9.*" />
<PackageReference Include="Aspire.RabbitMQ.Client" Version="9.*" />
```

```csharp
// Replaces manual DbContext + connection string wiring
builder.AddNpgsqlDbContext<AppDbContext>("appdb");
builder.AddRedisClient("redis");
builder.AddRabbitMQClient("messaging");
```

### Service Discovery

Aspire injects environment variables so services can reference each other by name:

```csharp
// HttpClient targeting the "api" project by Aspire name
builder.Services.AddHttpClient<IProductClient, ProductClient>(client =>
    client.BaseAddress = new Uri("http://api"));
// Aspire resolves "http://api" to the actual endpoint at runtime
```

### Aspire vs Docker Compose

| Concern | Aspire | Docker Compose |
|---|---|---|
| Language | C# (type-safe) | YAML |
| Service discovery | Built-in, automatic | Manual DNS / env vars |
| Observability | Dashboard included | Requires Grafana stack |
| Hot reload | Yes (dotnet watch) | No |
| Production deployment | Manifest to Kubernetes/ACA | Direct |
| Infrastructure resources | Containers or cloud resources | Containers only |

Use Aspire for .NET-first teams wanting integrated local observability and typed configuration. Use Docker Compose when the team is polyglot or existing tooling is Compose-based.

### Aspire Dashboard

The Aspire Dashboard runs automatically on `http://localhost:18888` during `dotnet run` on the AppHost. It provides:

- Distributed traces (OpenTelemetry)
- Metrics explorer
- Structured log stream
- Resource health and environment variables per service

No additional configuration is needed - Aspire sets `OTEL_EXPORTER_OTLP_ENDPOINT` on each child process automatically.

---

## Quick Reference

| Scenario | Pattern |
|---|---|
| Read-only EF query | `AsNoTracking().Select(projection)` |
| Hot-path EF query | `EF.CompileAsyncQuery(...)` |
| Multi-collection Include | `AsSplitQuery()` |
| Background work needing scoped services | `IServiceScopeFactory.CreateAsyncScope()` |
| Periodic background task (.NET 8+) | `PeriodicTimer` in `BackgroundService` |
| Custom trace span | `ActivitySource.StartActivity(...)` |
| Custom metric counter | `IMeterFactory` + `Counter<long>` |
| Local multi-service dev | .NET Aspire AppHost |
| Typed config with validation | `AddOptions<T>().BindConfiguration().ValidateOnStart()` |
