---
name: csharp-testing
description: C# and .NET testing patterns using xUnit, FluentAssertions, Moq/NSubstitute, Testcontainers, and coverage tools.
origin: ECC
---

# C# Testing Patterns

Comprehensive .NET testing patterns for writing reliable, maintainable tests following TDD methodology with xUnit, FluentAssertions, NSubstitute, Testcontainers, and Coverlet.

## When to Use

- Writing new C# classes or services in a .NET project
- Adding test coverage to existing ASP.NET Core endpoints
- Setting up integration tests against real databases or caches
- Following TDD workflow in .NET projects
- Configuring Coverlet for code coverage reporting

## How It Works

1. **Identify target code** — Find the method, class, or endpoint to test
2. **Write a failing xUnit test** — Choose `[Fact]` for single-case or `[Theory]` for parameterized tests
3. **Mock dependencies** — Use NSubstitute to isolate the unit under test
4. **Run tests (RED)** — Verify the test fails before implementing
5. **Implement code (GREEN)** — Write minimal code to pass the test
6. **Refactor** — Improve the implementation while keeping tests green
7. **Check coverage** — Run `dotnet test --collect:"XPlat Code Coverage"` and verify 80%+

## Examples

- **xUnit fundamentals** — `[Fact]`, `[Theory]`, fixtures, output in [xUnit Fundamentals](#xunit-fundamentals)
- **FluentAssertions** — Readable assertions, async, custom extensions in [FluentAssertions](#fluentassertions)
- **NSubstitute** — Mocking, argument matching, verification in [NSubstitute](#nsubstitute)
- **Integration testing** — `WebApplicationFactory`, overriding DI in [ASP.NET Core Integration Testing](#aspnet-core-integration-testing)
- **Testcontainers** — PostgreSQL, Redis containers in [Testcontainers](#testcontainers)
- **Bogus** — Fake data generation with `Faker<T>` in [Bogus Fake Data](#bogus-fake-data)
- **Verify** — Snapshot testing in [Verify Snapshot Testing](#verify-snapshot-testing)
- **Coverage** — Coverlet + ReportGenerator in [Coverage with Coverlet](#coverage-with-coverlet)

---

### xUnit Fundamentals

#### [Fact] vs [Theory]

```csharp
public class CalculatorTests
{
    [Fact]
    public void Add_TwoPositiveIntegers_ReturnsSum()
    {
        Calculator.Add(2, 3).Should().Be(5);
    }

    [Theory]
    [InlineData(2, 3, 5)]
    [InlineData(-1, -2, -3)]
    [InlineData(0, 5, 5)]
    public void Add_InlineData_ReturnsExpectedSum(int a, int b, int expected)
    {
        Calculator.Add(a, b).Should().Be(expected);
    }

    // [MemberData]: cases from a static property
    public static IEnumerable<object[]> DivisionCases =>
    [
        [10, 2, 5.0],
        [9, 3, 3.0],
    ];

    [Theory]
    [MemberData(nameof(DivisionCases))]
    public void Divide_MemberData_ReturnsQuotient(int a, int b, double expected)
    {
        Calculator.Divide(a, b).Should().BeApproximately(expected, 0.001);
    }

    // [ClassData]: cases from IEnumerable class
    [Theory]
    [ClassData(typeof(InvalidEmailData))]
    public void Validate_InvalidEmails_ReturnsFailure(string email)
    {
        EmailValidator.Validate(email).IsFailure.Should().BeTrue();
    }
}

public class InvalidEmailData : IEnumerable<object[]>
{
    public IEnumerator<object[]> GetEnumerator()
    {
        yield return [""];
        yield return ["notanemail"];
        yield return ["missingtld@x"];
    }

    IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
}
```

#### IClassFixture and CollectionFixture

```csharp
// Shared expensive setup within a class
public class DatabaseFixture : IAsyncLifetime
{
    public AppDbContext DbContext { get; private set; } = null!;

    public async Task InitializeAsync()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase("TestDb").Options;
        DbContext = new AppDbContext(options);
        await DbContext.Database.EnsureCreatedAsync();
    }

    public async Task DisposeAsync() => await DbContext.DisposeAsync();
}

public class UserRepositoryTests(DatabaseFixture fixture)
    : IClassFixture<DatabaseFixture>
{
    [Fact]
    public async Task AddAsync_ValidUser_PersistsToDatabase()
    {
        var repo = new UserRepository(fixture.DbContext);
        var user = new User { Name = "Alice", Email = "alice@example.com" };

        await repo.AddAsync(user);

        fixture.DbContext.Users.Should()
            .ContainSingle(u => u.Email == "alice@example.com");
    }
}

// Shared across multiple test classes
[CollectionDefinition("Database")]
public class DatabaseCollection : ICollectionFixture<DatabaseFixture> { }

[Collection("Database")]
public class OrderRepositoryTests(DatabaseFixture fixture)
{
    [Fact]
    public async Task FindByUserId_ReturnsOrders()
    {
        var repo = new OrderRepository(fixture.DbContext);
        var orders = await repo.FindByUserIdAsync("user-1");
        orders.Should().NotBeNull();
    }
}
```

#### ITestOutputHelper

```csharp
public class DiagnosticTests(ITestOutputHelper output)
{
    [Fact]
    public async Task Process_LargePayload_CompletesWithinSla()
    {
        var sw = Stopwatch.StartNew();
        await PaymentProcessor.ProcessAsync(BuildLargePayload());
        sw.Stop();

        output.WriteLine($"Elapsed: {sw.ElapsedMilliseconds}ms");
        sw.ElapsedMilliseconds.Should().BeLessThan(200);
    }
}
```

---

### FluentAssertions

```csharp
using FluentAssertions;

// Equality, nulls, types
result.Should().Be(42);
obj.Should().BeNull();
obj.Should().BeOfType<UserDto>();
obj.Should().BeAssignableTo<IEntity>();

// Strings
name.Should().StartWith("Al").And.EndWith("ice");
name.Should().MatchRegex(@"^[A-Z][a-z]+$");
name.Should().NotBeNullOrWhiteSpace();

// Collections
list.Should().HaveCount(3).And.Contain("item");
list.Should().BeEquivalentTo(expected);       // order-independent deep equality
list.Should().ContainInOrder("a", "b", "c");
list.Should().OnlyContain(x => x > 0);

// Numbers
price.Should().BeInRange(1.0, 100.0);
value.Should().BeApproximately(3.14, 0.01);

// Exceptions
Action act = () => validator.Validate(null!);
act.Should().Throw<ArgumentNullException>().WithMessage("*name*");

Func<Task> asyncAct = async () => await service.GetAsync("bad-id");
await asyncAct.Should().ThrowAsync<NotFoundException>().WithMessage("*not found*");

// Deep equality ignoring fields
actual.Should().BeEquivalentTo(expected, o => o
    .Excluding(u => u.CreatedAt)
    .Excluding(u => u.UpdatedAt));
```

#### Custom Assertion Extensions

```csharp
public static class UserAssertionExtensions
{
    public static AndConstraint<ObjectAssertions> BeActive(this ObjectAssertions assertions)
    {
        var user = assertions.Subject as User;
        user.Should().NotBeNull();
        user!.IsActive.Should().BeTrue(because: "user should be active");
        user.LastLogin.Should().NotBeNull();
        return new AndConstraint<ObjectAssertions>(assertions);
    }
}

user.Should().BeActive();
```

---

### NSubstitute

NSubstitute is preferred over Moq for its clean, no-lambda-required API.

```csharp
using NSubstitute;

public class UserServiceTests
{
    private readonly IUserRepository _repository = Substitute.For<IUserRepository>();
    private readonly UserService _sut;

    public UserServiceTests() => _sut = new UserService(_repository);

    [Fact]
    public async Task GetUserAsync_ExistingId_ReturnsUser()
    {
        var expected = new User { Id = "1", Name = "Alice" };
        _repository.FindByIdAsync("1").Returns(expected);

        var result = await _sut.GetUserAsync("1");

        result.Should().BeEquivalentTo(expected);
    }

    [Fact]
    public async Task GetUserAsync_UnknownId_ThrowsNotFoundException()
    {
        _repository.FindByIdAsync(Arg.Any<string>()).Returns((User?)null);

        await ((Func<Task>)(() => _sut.GetUserAsync("x")))
            .Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task CreateUserAsync_ValidRequest_SavesUser()
    {
        _repository.SaveAsync(Arg.Any<User>()).Returns(x => x.Arg<User>());

        await _sut.CreateUserAsync(new CreateUserRequest("Bob", "bob@example.com"));

        await _repository.Received(1).SaveAsync(
            Arg.Is<User>(u => u.Name == "Bob" && u.Email == "bob@example.com"));
    }

    [Fact]
    public async Task DeleteUserAsync_NeverCallsSave()
    {
        await _sut.DeleteUserAsync("1");

        await _repository.Received(1).DeleteAsync("1");
        await _repository.DidNotReceive().SaveAsync(Arg.Any<User>());
    }

    [Fact]
    public async Task CreateUserAsync_CapturesArgument()
    {
        User? captured = null;
        _repository.SaveAsync(Arg.Do<User>(u => captured = u)).Returns(Task.CompletedTask);

        await _sut.CreateUserAsync(new CreateUserRequest("Carol", "carol@example.com"));

        captured!.Name.Should().Be("Carol");
    }
}
```

---

### ASP.NET Core Integration Testing

```csharp
public class CustomWebApplicationFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureTestServices(services =>
        {
            // Swap real DB for in-memory
            var descriptor = services.Single(
                d => d.ServiceType == typeof(DbContextOptions<AppDbContext>));
            services.Remove(descriptor);
            services.AddDbContext<AppDbContext>(o =>
                o.UseInMemoryDatabase("IntegrationTestDb"));

            services.AddSingleton(Substitute.For<IEmailSender>());
        });
    }
}

public class UsersApiTests(CustomWebApplicationFactory factory)
    : IClassFixture<CustomWebApplicationFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    [Fact]
    public async Task GetUsers_ReturnsOkWithList()
    {
        var response = await _client.GetAsync("/api/users");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var users = await response.Content.ReadFromJsonAsync<List<UserDto>>();
        users.Should().NotBeNull();
    }

    [Fact]
    public async Task CreateUser_ValidPayload_ReturnsCreated()
    {
        var response = await _client.PostAsJsonAsync("/api/users",
            new { Name = "Dave", Email = "dave@example.com" });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        response.Headers.Location.Should().NotBeNull();
    }

    [Fact]
    public async Task CreateUser_MissingEmail_ReturnsBadRequest()
    {
        var response = await _client.PostAsJsonAsync("/api/users", new { Name = "Dave" });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        problem!.Errors.Should().ContainKey("Email");
    }
}
```

---

### Testcontainers

```xml
<PackageReference Include="Testcontainers.PostgreSql" Version="3.*" />
<PackageReference Include="Testcontainers.Redis" Version="3.*" />
<PackageReference Include="Testcontainers.MsSql" Version="3.*" />
```

```csharp
[CollectionDefinition("Postgres")]
public class PostgresCollection : ICollectionFixture<PostgreSqlFixture> { }

public class PostgreSqlFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder()
        .WithImage("postgres:16-alpine")
        .WithDatabase("testdb").WithUsername("test").WithPassword("test")
        .Build();

    public AppDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(_container.GetConnectionString()).Options);

    public async Task InitializeAsync()
    {
        await _container.StartAsync();
        await using var ctx = CreateContext();
        await ctx.Database.MigrateAsync();
    }

    public async Task DisposeAsync() => await _container.DisposeAsync();
}

[Collection("Postgres")]
public class UserRepositoryIntegrationTests(PostgreSqlFixture fixture)
{
    [Fact]
    public async Task AddAndFind_RoundTrip_PersistsCorrectly()
    {
        await using var context = fixture.CreateContext();
        var repo = new UserRepository(context);
        var user = new User { Id = Guid.NewGuid().ToString(), Name = "Eve", Email = "eve@example.com" };

        await repo.AddAsync(user);
        var found = await repo.FindByIdAsync(user.Id);

        found.Should().BeEquivalentTo(user);
    }
}
```

---

### Bogus Fake Data

```csharp
using Bogus;

public static class TestData
{
    private static readonly Faker<User> UserFaker = new Faker<User>()
        .RuleFor(u => u.Id, f => f.Random.Guid().ToString())
        .RuleFor(u => u.Name, f => f.Name.FullName())
        .RuleFor(u => u.Email, (f, u) => f.Internet.Email(u.Name))
        .RuleFor(u => u.CreatedAt, f => f.Date.Past(2));

    private static readonly Faker<Order> OrderFaker = new Faker<Order>()
        .RuleFor(o => o.Id, f => f.Random.Guid().ToString())
        .RuleFor(o => o.TotalAmount, f => f.Finance.Amount(1, 500))
        .RuleFor(o => o.Status, f => f.PickRandom<OrderStatus>());

    public static User CreateUser(Action<User>? configure = null)
    {
        var user = UserFaker.Generate();
        configure?.Invoke(user);
        return user;
    }

    public static List<User> CreateUsers(int count) => UserFaker.Generate(count);
    public static Order CreateOrder(string? userId = null)
    {
        var order = OrderFaker.Generate();
        order.UserId = userId ?? new Faker().Random.Guid().ToString();
        return order;
    }
}

// Usage in tests — pin a seed for reproducibility
[Fact]
public async Task GetOrdersByUser_ExistingUser_ReturnsOrders()
{
    Randomizer.Seed = new Random(42);

    var user = TestData.CreateUser();
    var orders = TestData.CreateUsers(0)  // just for typing; generate orders below
        .Select(_ => TestData.CreateOrder(user.Id)).ToList();

    _repository.FindOrdersByUserIdAsync(user.Id).Returns(orders);

    var result = await _sut.GetOrdersByUserAsync(user.Id);

    result.Should().OnlyContain(o => o.UserId == user.Id);
}
```

---

### Verify Snapshot Testing

```csharp
// NuGet: Verify.Xunit

[UsesVerify]
public class UserSerializationTests
{
    [Fact]
    public async Task SerializeUser_ProducesExpectedJson()
    {
        var user = new UserDto
        {
            Id = "user-1",
            Name = "Alice",
            Email = "alice@example.com",
            CreatedAt = new DateTime(2025, 1, 15, 10, 0, 0, DateTimeKind.Utc),
        };

        await Verify(user);
        // First run: creates *.verified.json snapshot file
        // Subsequent runs: diffs against the snapshot
    }

    [Fact]
    public async Task CreateUser_ApiResponse_MatchesSnapshot()
    {
        var response = await _client.PostAsJsonAsync("/api/users",
            new { Name = "Bob", Email = "bob@example.com" });

        var content = await response.Content.ReadAsStringAsync();

        await Verify(content)
            .ScrubMember("id")        // ignore auto-generated IDs
            .ScrubMember("createdAt") // ignore timestamps
            .ScrubMember("traceId");
    }
}
```

---

### Coverage with Coverlet

```bash
# Collect coverage
dotnet test --collect:"XPlat Code Coverage" --results-directory ./coverage

# Generate HTML report
dotnet tool install -g dotnet-reportgenerator-globaltool
reportgenerator \
  -reports:"coverage/**/coverage.cobertura.xml" \
  -targetdir:"coverage/report" \
  -reporttypes:Html

open coverage/report/index.html
```

```xml
<!-- coverlet.runsettings -->
<?xml version="1.0" encoding="utf-8" ?>
<RunSettings>
  <DataCollectionRunSettings>
    <DataCollectors>
      <DataCollector friendlyName="XPlat code coverage">
        <Configuration>
          <Format>cobertura</Format>
          <Threshold>80</Threshold>
          <ThresholdType>line,branch</ThresholdType>
          <Exclude>[*.Tests]*,[*]*.Migrations.*</Exclude>
          <ExcludeByAttribute>GeneratedCodeAttribute,CompilerGeneratedAttribute</ExcludeByAttribute>
        </Configuration>
      </DataCollector>
    </DataCollectors>
  </DataCollectionRunSettings>
</RunSettings>
```

| Code Type               | Target     |
|-------------------------|------------|
| Domain / business logic | 100%       |
| Application services    | 90%+       |
| Infrastructure / repos  | 80%+       |
| Generated / migration code | Exclude |

---

### Test Organization

#### File Structure

```
src/
  MyApp.Api/Controllers/UsersController.cs
  MyApp.Domain/Entities/User.cs
tests/
  MyApp.Api.Tests/Controllers/UsersControllerTests.cs   <- mirrors src
  MyApp.Domain.Tests/Entities/UserTests.cs
  MyApp.IntegrationTests/UsersApiTests.cs               <- HTTP-level tests
```

#### Naming and Arrange/Act/Assert

```csharp
// Naming convention: MethodUnderTest_Scenario_ExpectedResult
public class UserServiceTests
{
    [Fact]
    public async Task GetUserAsync_ExistingId_ReturnsUser() { }

    [Fact]
    public async Task GetUserAsync_UnknownId_ThrowsNotFoundException() { }

    [Fact]
    public async Task CreateUserAsync_DuplicateEmail_ThrowsConflictException() { }

    // Arrange / Act / Assert structure
    [Fact]
    public async Task CreateOrderAsync_ValidRequest_ReturnsConfirmedOrder()
    {
        // Arrange
        var user = TestData.CreateUser();
        _userRepository.FindByIdAsync(user.Id).Returns(user);
        _inventoryService.IsAvailableAsync("prod-1", 2).Returns(true);
        _paymentService.ChargeAsync(Arg.Any<PaymentRequest>())
            .Returns(new PaymentResult(Success: true, TransactionId: "txn-123"));

        // Act
        var order = await _sut.CreateOrderAsync(
            new CreateOrderRequest(user.Id, [new OrderItem("prod-1", 2)]));

        // Assert
        order.Status.Should().Be(OrderStatus.Confirmed);
        order.UserId.Should().Be(user.Id);
        await _paymentService.Received(1).ChargeAsync(Arg.Any<PaymentRequest>());
    }
}
```

---

### Best Practices

**DO:**
- Write tests first (TDD — RED before GREEN)
- Use `[Theory]` with `[InlineData]` / `[MemberData]` for parameterized cases
- Prefer NSubstitute over Moq for its cleaner API
- Use `BeEquivalentTo` for deep object comparison ignoring irrelevant fields
- Use `IClassFixture<T>` for expensive setup shared within a class
- Use Testcontainers instead of SQLite for integration tests against real engines
- Use Bogus with a fixed `Randomizer.Seed` for reproducible test data
- Mirror the production folder structure in the test project

**DON'T:**
- Test implementation details — test observable behavior
- Mock simple data classes or value objects — instantiate them directly
- Use `Thread.Sleep` in async tests — use `CancellationToken` or `Task.Delay`
- Skip the RED phase of TDD — a test that never fails proves nothing
- Suppress nullability warnings in test code with `!` without justification
- Share mutable state between tests without resetting it in a fixture

**Remember**: Tests are living documentation. A well-named `[Fact]` or `[Theory]` tells the reader exactly what contract the production code must uphold.
