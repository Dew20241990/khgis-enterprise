using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using Oures.Api.Data;

namespace Oures.Api.Infrastructure;

/// <summary>Short-lived HS256 access tokens. Roles are not trusted from the token: they are read from the database at each request.</summary>
public sealed class Tokens(byte[] key)
{
    public static readonly TimeSpan AccessLife = TimeSpan.FromMinutes(10);
    public static readonly TimeSpan RefreshLife = TimeSpan.FromDays(7);
    private static readonly string Header = B64("""{"alg":"HS256","typ":"JWT"}"""u8.ToArray());
    private static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    private static byte[] UnB64(string s) { s = s.Replace('-', '+').Replace('_', '/'); return Convert.FromBase64String(s.PadRight((s.Length + 3) / 4 * 4, '=')); }
    private string Sign(string head) => B64(HMACSHA256.HashData(key, Encoding.ASCII.GetBytes(head)));

    public string Issue(Guid user, Guid stamp)
    {
        var exp = DateTimeOffset.UtcNow.Add(AccessLife).ToUnixTimeSeconds();
        var head = Header + "." + B64(JsonSerializer.SerializeToUtf8Bytes(new { iss = "oures", sub = user, stamp, exp }));
        return head + "." + Sign(head);
    }
    public (Guid User, Guid Stamp)? Read(string token)
    {
        var p = token.Split('.');
        // The algorithm is fixed by the server; a token announcing another one is refused.
        if (p.Length != 3 || p[0] != Header || !CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(p[0] + "." + p[1])), Encoding.ASCII.GetBytes(p[2]))) return null;
        try
        {
            var j = JsonDocument.Parse(UnB64(p[1])).RootElement;
            if (j.GetProperty("iss").GetString() != "oures" || j.GetProperty("exp").GetInt64() <= DateTimeOffset.UtcNow.ToUnixTimeSeconds()) return null;
            return (j.GetProperty("sub").GetGuid(), j.GetProperty("stamp").GetGuid());
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or FormatException or InvalidOperationException) { return null; }
    }
    public static (string Token, byte[] Hash) NewRefresh() { var t = B64(RandomNumberGenerator.GetBytes(32)); return (t, Hash(t)); }
    public static byte[] Hash(string token) => SHA256.HashData(Encoding.UTF8.GetBytes(token));
}

public static class Passwords
{
    private static readonly PasswordHasher<string> Hasher = new(Options.Create(new PasswordHasherOptions { IterationCount = 210_000 }));
    private static readonly string Dummy = Hasher.HashPassword("", Guid.NewGuid().ToString());
    public static string Hash(string p) => Hasher.HashPassword("", p);
    /// <summary>Takes the same time whether or not the account exists.</summary>
    public static bool Verify(string? hash, string p) => Hasher.VerifyHashedPassword("", hash ?? Dummy, p) != PasswordVerificationResult.Failed && hash is not null;
    public static void Check(string? p, string username)
    {
        if (p is null || p.Length < 10 || p.Length > 128 || p.Distinct().Count() < 5 || p.Contains(username, StringComparison.OrdinalIgnoreCase)) throw new OpsException("PASSWORD_WEAK");
    }
}

public sealed class BearerHandler(IOptionsMonitor<AuthenticationSchemeOptions> o, ILoggerFactory l, UrlEncoder e, Tokens tokens, Db db) : AuthenticationHandler<AuthenticationSchemeOptions>(o, l, e)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var h = Request.Headers.Authorization.ToString();
        if (!h.StartsWith("Bearer ", StringComparison.Ordinal)) return Task.FromResult(AuthenticateResult.NoResult());
        if (tokens.Read(h[7..]) is not { } t) return Task.FromResult(AuthenticateResult.Fail("token"));
        var caller = db.Run(null, null, null, tx => Load(tx, t.User, t.Stamp));
        if (caller is null) return Task.FromResult(AuthenticateResult.Fail("account"));
        Context.Items[nameof(Caller)] = caller;
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Name, caller.Username)], Scheme.Name)), Scheme.Name)));
    }
    protected override Task HandleChallengeAsync(AuthenticationProperties p) => throw new OpsException("UNAUTHENTICATED");

    public static Caller? Load(Tx tx, Guid user, Guid? stamp)
    {
        var u = tx.One("SELECT u.username, u.must_change_password m, e.id emp FROM auth.users u LEFT JOIN ops.employees e ON e.user_id = u.id WHERE u.id = $1 AND u.is_active AND ($2::uuid IS NULL OR u.security_stamp = $2::uuid)", user, stamp);
        if (u is null) return null;
        var roles = tx.Many("SELECT role_code FROM auth.user_roles WHERE user_id = $1", user).Select(r => r[0]!).ToList();
        var perms = tx.Many("SELECT DISTINCT p.permission_code FROM auth.role_permissions p JOIN auth.user_roles r USING (role_code) WHERE r.user_id = $1", user).Select(r => r[0]!).ToHashSet();
        return new Caller(user, u.Str("username"), perms, roles, u.MaybeId("emp"), u.Bool("m"));
    }
}
