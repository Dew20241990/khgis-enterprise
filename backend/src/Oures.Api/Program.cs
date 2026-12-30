using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.FileProviders;
using Oures.Api.Data;
using Oures.Api.Infrastructure;
using Oures.Api.Modules;

var b = WebApplication.CreateBuilder(args);
string Env(string name) => Environment.GetEnvironmentVariable(name) is { Length: > 0 } v ? v : throw new InvalidOperationException($"{name} is not set");

var connection = Env("OURES_DB");
if (args is ["create-admin", var adminName])
{
    // First account of a new installation. The password is read from standard input so it never appears in the process list.
    var password = Console.In.ReadLine();
    using var setup = new Db(connection, LoggerFactory.Create(l => l.AddConsole()).CreateLogger<Db>());
    try
    {
        Passwords.Check(password, adminName);
        setup.Run(null, null, null, tx =>
        {
            if (tx.Is("SELECT EXISTS (SELECT 1 FROM auth.user_roles r JOIN auth.users u ON u.id = r.user_id WHERE r.role_code = 'SYSTEM_ADMIN' AND u.is_active)")) throw new OpsException("ADMIN_EXISTS");
            var id = AuthModule.Create(tx, adminName, adminName, password!, true);
            AuthModule.SetRoles(tx, id, ["SYSTEM_ADMIN"]);
            return tx.Exec("SELECT audit.write('create', 'users', $1, $2)", id, adminName);
        });
    }
    catch (OpsException e) { Console.Error.WriteLine(e.Code); return 1; }
    Console.WriteLine($"Administrator '{adminName}' created. The password must be changed at first sign-in.");
    return 0;
}

var jwtKey = Convert.FromBase64String(Env("OURES_JWT_KEY"));
if (jwtKey.Length < 32) throw new InvalidOperationException("OURES_JWT_KEY must decode to at least 32 bytes");
b.Services.AddSingleton(new Tokens(jwtKey));
b.Services.AddSingleton(s => new Db(connection, s.GetRequiredService<ILogger<Db>>()));
b.Services.AddSingleton(new FileStore(Env("OURES_FILES")));
b.Services.AddAuthentication("Bearer").AddScheme<AuthenticationSchemeOptions, BearerHandler>("Bearer", null);
// Deny by default: an endpoint without its own rule requires a signed-in account.
b.Services.AddAuthorizationBuilder().SetFallbackPolicy(new AuthorizationPolicyBuilder("Bearer").RequireAuthenticatedUser().Build());
b.Services.ConfigureHttpJsonOptions(o => { o.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow; o.SerializerOptions.AllowDuplicateProperties = false; });
b.Services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
b.Services.AddRateLimiter(o =>
{
    o.AddPolicy("login", c => RateLimitPartition.GetFixedWindowLimiter(c.Ip(), _ => new FixedWindowRateLimiterOptions { PermitLimit = int.TryParse(Environment.GetEnvironmentVariable("OURES_LOGIN_PER_MINUTE"), out var n) ? n : 20, Window = TimeSpan.FromMinutes(1) }));
    o.OnRejected = async (x, ct) => { x.HttpContext.Response.StatusCode = 429; await x.HttpContext.Response.WriteAsJsonAsync(new { code = "TOO_MANY_REQUESTS", @params = new { } }, ct); };
});
b.Services.Configure<ForwardedHeadersOptions>(o =>
{
    // Only the reverse proxy named in the configuration may state the client address.
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    foreach (var n in (Environment.GetEnvironmentVariable("OURES_TRUSTED_PROXY") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries)) o.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(n.Trim()));
});
b.WebHost.ConfigureKestrel(k => { k.AddServerHeader = false; k.Limits.MaxRequestBodySize = 4 * 1024 * 1024; });

var app = b.Build();
app.UseForwardedHeaders();
app.Use(async (c, next) =>
{
    var h = c.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff"; h["X-Frame-Options"] = "DENY"; h["Referrer-Policy"] = "same-origin"; h["Permissions-Policy"] = "camera=(self), geolocation=(self), microphone=()";
    h["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    if (c.Request.Path.StartsWithSegments("/api")) h.CacheControl = "no-store";
    await next();
});
app.Use((c, next) => Errors.Handle(c, next));

var web = Environment.GetEnvironmentVariable("OURES_WEB_ROOT");
if (Directory.Exists(web)) app.UseStaticFiles(new StaticFileOptions { FileProvider = new PhysicalFileProvider(Path.GetFullPath(web)) });
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.Use((c, next) => Http.HashBody(c, next));

app.MapGet("/health/live", () => Results.Ok(new { status = "live" })).AllowAnonymous();
app.MapGet("/health/ready", (Db db, FileStore files) =>
{
    var version = db.Run(null, null, null, tx => tx.Scalar("SELECT max(version) FROM public.schema_migrations"));
    return files.Writable() ? Results.Ok(new { status = "ready", schema = version }) : Results.Json(new { status = "files_unavailable" }, statusCode: 503);
}).AllowAnonymous();

var api = app.MapGroup("/api/v1");
AuthModule.Map(api); ReadModule.Map(api); PeopleModule.Map(api); GeographyModule.Map(api); AssetModule.Map(api); TourModule.Map(api); ContainerModule.Map(api); FieldModule.Map(api); OrderModule.Map(api); FleetModule.Map(api); WasteModule.Map(api); MapModule.Map(api); TrackingModule.Map(api); CartographyModule.Map(api);
app.Map("/api/{**rest}", () => { throw new OpsException("NOT_FOUND"); }).AllowAnonymous();
if (Directory.Exists(web)) app.MapFallback(async c => { c.Response.ContentType = "text/html; charset=utf-8"; c.Response.Headers.CacheControl = "no-cache"; await c.Response.SendFileAsync(Path.GetFullPath(Path.Combine(web, "index.html"))); }).AllowAnonymous();
app.Run();
return 0;
