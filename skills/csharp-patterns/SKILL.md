---
name: csharp-patterns
description: Idiomatic C# and .NET patterns, best practices, and conventions for building robust, modern .NET applications.
origin: ECC
---

# C# Development Patterns

Idiomatic C# and .NET patterns for building robust, high-performance, and maintainable applications targeting .NET 8+.

## When to Activate

- Writing new C# code
- Reviewing C# code
- Refactoring existing .NET projects
- Designing APIs, services, or libraries in C#

## Core C# Idioms

### Records for Immutable Data

Prefer `record` types for data transfer objects and value objects. Use `with` expressions for non-destructive mutation.

```csharp
// Immutable value object
public record ProductId(Guid Value);

// DTO with required members (.NET 7+)
public record CreateOrderRequest
{
    public required Guid CustomerId { get; init; }
    public required IReadOnlyList<OrderLine> Lines { get; init; }
}

// Non-destructive mutation
var original = new CreateOrderRequest { CustomerId = id, Lines = lines };
var updated = original with { CustomerId = newId };
```

### Pattern Matching

Use switch expressions and property/positional patterns over chains of `if`/`else if`.

```csharp
// Switch expression with property pattern
string Describe(Shape shape) => shape switch
{
    Circle { Radius: > 10 } c  => $"Large circle r={c.Radius}",
    Circle c                   => $"Small circle r={c.Radius}",
    Rectangle { Width: var w, Height: var h } when w == h => "Square",
    Rectangle r                => $"Rectangle {r.Width}x{r.Height}",
    _                          => "Unknown shape"
};

// Positional pattern with deconstruct
string Classify(Point p) => p switch
{
    (0, 0)       => "Origin",
    (var x, 0)   => $"X-axis at {x}",
    (0, var y)   => $"Y-axis at {y}",
    (var x, var y) when x == y => "Diagonal",
    _            => "General"
};

// Type pattern in is-expression
if (ex is ValidationException { Errors: { Count: > 0 } errors })
{
    // errors is already typed here
}
```

### Nullable Reference Types (NRT)

Enable NRT in every project. Treat `#nullable enable` as a requirement, not optional.

```csharp
// csproj: <Nullable>enable</Nullable>

// Correct: annotate what can be null
public string? FindEmail(int userId) { ... }

// Correct: null-forgiving only when you have proven safety
var email = FindEmail(id)!; // justified by prior null check

// Avoid: suppressing the compiler without justification
var name = user!.Name; // bad if user may actually be null

// Use required + init to avoid nullable constructor pain
public class OrderService
{
    public required IOrderRepository Repository { get; init; }
    public required ILogger<OrderService> Logger { get; init; }
}
```

### LINQ: Method Syntax and Deferred Execution

Prefer method syntax. Understand that LINQ queries are lazy — enumerate them once.

```csharp
// Deferred execution: query is not run here
IEnumerable<Order> pending = orders.Where(o => o.Status == OrderStatus.Pending);

// Enumerate once, materialize when needed
List<Order> snapshot = pending.ToList();

// Bad: enumerating the same IEnumerable twice causes double DB query
if (results.Any()) Console.WriteLine(results.First()); // two queries

// Good: materialize first
var list = results.ToList();
if (list.Count > 0) Console.WriteLine(list[0]);

// Compiled query for hot EF Core paths
private static readonly Func<AppDbContext, int, Task<Order?>> GetOrderById =
    EF.CompileAsyncQuery((AppDbContext db, int id) =>
        db.Orders.FirstOrDefault(o => o.Id == id));
```

## Async/Await Patterns

### ConfigureAwait and ValueTask

```csharp
// Library code: always ConfigureAwait(false) to avoid deadlocks
public async Task<Order?> GetOrderAsync(int id, CancellationToken ct = default)
{
    var order = await _repository.FindAsync(id, ct).ConfigureAwait(false);
    return order;
}

// ValueTask for hot paths that often complete synchronously
public ValueTask<bool> IsAvailableAsync(int productId)
{
    if (_cache.TryGetValue(productId, out var cached))
        return ValueTask.FromResult(cached); // no heap allocation

    return FetchFromDatabaseAsync(productId);
}

// Never async void - use async Task
// Bad:
public async void OnButtonClick() { await DoWorkAsync(); }

// Good:
public async Task OnButtonClickAsync() { await DoWorkAsync(); }
```

### CancellationToken Propagation

Pass `CancellationToken` through every async call. Never swallow `OperationCanceledException`.

```csharp
public async Task ProcessBatchAsync(
    IEnumerable<int> ids,
    CancellationToken ct = default)
{
    await Parallel.ForEachAsync(ids, ct, async (id, token) =>
    {
        var item = await _repo.GetAsync(id, token).ConfigureAwait(false);
        await _processor.HandleAsync(item, token).ConfigureAwait(false);
    });
}
```

### Async Streams

Use `IAsyncEnumerable<T>` to stream data without buffering the entire result set.

```csharp
public async IAsyncEnumerable<Order> StreamPendingOrdersAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    await foreach (var order in _db.Orders
        .Where(o => o.Status == OrderStatus.Pending)
        .AsAsyncEnumerable()
        .WithCancellation(ct))
    {
        yield return order;
    }
}

// Consumer
await foreach (var order in service.StreamPendingOrdersAsync(ct))
{
    await ProcessAsync(order, ct);
}
```

## Dependency Injection

### Constructor Injection and IServiceCollection Extensions

```csharp
// Keep registration in extension methods for discoverability
public static class OrderingServiceExtensions
{
    public static IServiceCollection AddOrdering(
        this IServiceCollection services,
        IConfiguration config)
    {
        services.Configure<OrderingOptions>(config.GetSection("Ordering"));
        services.AddScoped<IOrderRepository, EfOrderRepository>();
        services.AddScoped<IOrderService, OrderService>();
        return services;
    }
}

// Program.cs
builder.Services.AddOrdering(builder.Configuration);
```

### Keyed Services (.NET 8+)

```csharp
// Registration
services.AddKeyedScoped<IPaymentGateway, StripeGateway>("stripe");
services.AddKeyedScoped<IPaymentGateway, PayPalGateway>("paypal");

// Consumption via attribute
public class CheckoutService(
    [FromKeyedServices("stripe")] IPaymentGateway gateway) { }

// Or via IServiceProvider
var gateway = provider.GetRequiredKeyedService<IPaymentGateway>("stripe");
```

### Lifetime Pitfalls

```csharp
// Bad: capturing a Scoped service inside a Singleton causes a captive dependency
services.AddSingleton<MySingleton>(); // holds reference to scoped DbContext — wrong

// Good: inject IServiceScopeFactory to create a scope on demand
public class MySingleton(IServiceScopeFactory scopeFactory)
{
    public async Task DoWorkAsync(CancellationToken ct)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        // use db safely within this scope
    }
}
```

## Options Pattern

### Choosing the Right Interface

| Interface | Reloads? | Scoped? | Use when |
|-----------|----------|---------|----------|
| `IOptions<T>` | No | Singleton | Static config, startup-only values |
| `IOptionsSnapshot<T>` | Yes | Scoped | Per-request config in web apps |
| `IOptionsMonitor<T>` | Yes | Singleton | Long-running services needing live reload |

```csharp
// Define with validation attributes
public class SmtpOptions
{
    public const string Section = "Smtp";

    [Required, MinLength(1)]
    public required string Host { get; init; }

    [Range(1, 65535)]
    public int Port { get; init; } = 587;

    public bool UseSsl { get; init; } = true;
}

// Register with validation on startup
services
    .AddOptions<SmtpOptions>()
    .BindConfiguration(SmtpOptions.Section)
    .ValidateDataAnnotations()
    .ValidateOnStart(); // fail fast at startup

// Consume in a scoped service
public class EmailService(IOptionsSnapshot<SmtpOptions> options)
{
    public Task SendAsync(string to, string subject, string body)
    {
        var smtp = options.Value; // refreshed per request
        // ...
    }
}
```

## IDisposable / IAsyncDisposable

### Implement Correctly

```csharp
// For classes owning unmanaged resources or IDisposable members
public sealed class ResourceManager : IAsyncDisposable
{
    private readonly SemaphoreSlim _semaphore = new(1, 1);
    private bool _disposed;

    public async ValueTask DisposeAsync()
    {
        if (_disposed) return;
        _disposed = true;

        await _semaphore.WaitAsync().ConfigureAwait(false);
        _semaphore.Release();
        _semaphore.Dispose();
    }
}

// Prefer using declarations over try/finally
public async Task ProcessAsync(CancellationToken ct)
{
    await using var connection = new SqlConnection(_connectionString);
    await connection.OpenAsync(ct).ConfigureAwait(false);
    // connection is disposed at end of scope
}
```

## Immutability

### Frozen Collections (.NET 8+)

```csharp
using System.Collections.Frozen;

// Build once, freeze for lock-free reads
private static readonly FrozenDictionary<string, int> StatusCodes =
    new Dictionary<string, int>
    {
        ["pending"]   = 0,
        ["approved"]  = 1,
        ["rejected"]  = 2,
    }.ToFrozenDictionary();

// FrozenSet for membership tests
private static readonly FrozenSet<string> AllowedExtensions =
    new[] { ".jpg", ".png", ".webp" }.ToFrozenSet(StringComparer.OrdinalIgnoreCase);
```

### Init-Only Setters

```csharp
public class InvoiceSettings
{
    public string Currency { get; init; } = "USD";
    public int DueDays { get; init; } = 30;
}

// Can set during object initializer, never after
var settings = new InvoiceSettings { Currency = "EUR" };
// settings.Currency = "GBP"; // compile error
```

## Error Handling

### Result Pattern

Avoid exceptions for expected failure paths. Return a discriminated union.

```csharp
public readonly record struct Result<T>
{
    public T? Value { get; }
    public string? Error { get; }
    public bool IsSuccess => Error is null;

    private Result(T value) { Value = value; Error = null; }
    private Result(string error) { Value = default; Error = error; }

    public static Result<T> Ok(T value) => new(value);
    public static Result<T> Fail(string error) => new(error);
}

// Usage
public async Task<Result<Order>> PlaceOrderAsync(CreateOrderRequest request, CancellationToken ct)
{
    if (!await _inventory.HasStockAsync(request.Lines, ct))
        return Result<Order>.Fail("Insufficient stock");

    var order = await _repository.CreateAsync(request, ct);
    return Result<Order>.Ok(order);
}

// Consumer
var result = await service.PlaceOrderAsync(request, ct);
if (!result.IsSuccess)
    return TypedResults.UnprocessableEntity(result.Error);
```

### ProblemDetails in Minimal APIs

```csharp
// Register in Program.cs
builder.Services.AddProblemDetails();

// Minimal API endpoint
app.MapPost("/orders", async (
    CreateOrderRequest request,
    IOrderService service,
    CancellationToken ct) =>
{
    var result = await service.PlaceOrderAsync(request, ct);

    return result.IsSuccess
        ? TypedResults.Created($"/orders/{result.Value!.Id}", result.Value)
        : TypedResults.UnprocessableEntity(new ProblemDetails
        {
            Title = "Order could not be placed",
            Detail = result.Error,
            Status = StatusCodes.Status422UnprocessableEntity
        });
});

// Global exception handler for unexpected errors
app.UseExceptionHandler(exceptionApp =>
    exceptionApp.Run(async context =>
    {
        context.Response.StatusCode = 500;
        await context.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Title = "An unexpected error occurred",
            Status = 500
        });
    }));
```

### Custom Exceptions

Reserve exceptions for truly unexpected states. Always provide a message.

```csharp
// Mark domain exceptions as sealed
public sealed class OrderNotFoundException(int orderId)
    : Exception($"Order {orderId} was not found.");

public sealed class InvalidOrderStateException(int orderId, string currentState, string expectedState)
    : Exception($"Order {orderId} is in state '{currentState}', expected '{expectedState}'.");
```

## Source Generators

### When to Use

Source generators eliminate reflection-based overhead and surface errors at compile time. Prefer them for:

- JSON serialization via `System.Text.Json` (`[JsonSerializable]`)
- Logging via `ILogger` (`LoggerMessage.Define` or `[LoggerMessage]`)
- Regex compilation (`[GeneratedRegex]`)
- DI registration scanning (community generators)

```csharp
// Compile-time JSON serialization — AOT safe, zero reflection
[JsonSerializable(typeof(Order))]
[JsonSerializable(typeof(List<Order>))]
internal partial class AppJsonContext : JsonSerializerContext { }

// Register in minimal API
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.TypeInfoResolverChain.Insert(0, AppJsonContext.Default));

// Compile-time log methods — no boxing, no format string parsing at runtime
public static partial class Log
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Order {OrderId} placed by {CustomerId}")]
    public static partial void OrderPlaced(ILogger logger, int orderId, Guid customerId);
}

// Compile-time regex
public static partial class Validators
{
    [GeneratedRegex(@"^\+?[1-9]\d{7,14}$", RegexOptions.Compiled)]
    public static partial Regex PhoneNumber();
}
```

### Incremental Generators

For library authors writing custom generators, always use `IIncrementalGenerator` (not `ISourceGenerator`). Incremental generators only re-run when relevant syntax changes, making IDE performance acceptable.

## Quick Reference: C# Idioms

| Idiom | Recommendation |
|-------|---------------|
| Immutable data | Use `record` + `init` + `with` |
| Null safety | Enable NRT; annotate `?` explicitly |
| Pattern matching | Prefer `switch` expressions over `if`/`else if` chains |
| Async | Always propagate `CancellationToken`; `ConfigureAwait(false)` in libraries |
| Synchronous hot paths | Return `ValueTask` to avoid heap allocation |
| Expected failures | Return `Result<T>` instead of throwing |
| Unexpected failures | Throw sealed domain exceptions with clear messages |
| Configuration | Use `IOptions<T>` hierarchy; validate on start |
| DI registration | Group in extension methods; watch lifetime mismatches |
| High-read dictionaries | Use `FrozenDictionary` / `FrozenSet` |
| Serialization in APIs | Use source-generated `JsonSerializerContext` |
| Logging | Use `[LoggerMessage]` source-generated methods |

## Anti-Patterns to Avoid

```csharp
// Bad: async void (exceptions are unobservable)
public async void Load() { await FetchAsync(); }

// Bad: .Result / .Wait() — deadlocks in sync contexts
var data = GetDataAsync().Result;

// Bad: catching Exception without rethrowing or logging
try { await DoWorkAsync(); } catch (Exception) { }

// Bad: mutable shared state in Singleton
public class CacheSingleton { public List<string> Items = new(); } // not thread-safe

// Bad: LINQ over large result sets without pagination
var all = await _db.Orders.ToListAsync(); // loads entire table

// Bad: IOptions<T> in Singleton when config can reload — use IOptionsMonitor<T>
public class BackgroundWorker(IOptions<WorkerOptions> options) { } // stale after reload

// Bad: suppressing NRT without justification
var name = user!.Name; // hides real nullability problem
```

**Remember**: Modern C# rewards explicitness — explicit nullability, explicit lifetimes, explicit async boundaries. When in doubt, make the intent visible in the type system rather than in comments.
