using System.Security.Cryptography;
using System.Text;
using Oures.Api.Data;

namespace Oures.Api.Infrastructure;

public static class Http
{
    public static Caller Me(this HttpContext c)
    {
        var me = c.Items[nameof(Caller)] as Caller ?? throw new OpsException("UNAUTHENTICATED");
        // Until the first password is replaced, an account can do nothing but replace it.
        if (me.MustChangePassword && !c.Request.Path.StartsWithSegments("/api/v1/auth")) throw new OpsException("PASSWORD_CHANGE_REQUIRED");
        return me;
    }
    public static string Ip(this HttpContext c) => c.Connection.RemoteIpAddress?.MapToIPv4().ToString() ?? "";
    public static IResult Json(string json, int status = 200) => Results.Text(json, "application/json", Encoding.UTF8, status);

    /// <summary>
    /// Runs one business command: permission first, then everything in a single transaction. With an Idempotency-Key, a
    /// repeated request returns the first answer instead of running again; the key is stored in the same transaction.
    /// </summary>
    public static IResult Command(this HttpContext c, string permission, string action, Func<Tx, string> work)
    {
        var me = c.Me();
        me.Require(permission);
        var db = c.RequestServices.GetRequiredService<Db>();
        Guid? key = null; byte[]? sha = null;
        if (c.Request.Headers.TryGetValue("Idempotency-Key", out var raw) && raw.Count > 0)
        {
            key = Guid.TryParse(raw[0], out var g) ? g : throw new OpsException("INVALID_VALUE", ("field", "Idempotency-Key"));
            sha = c.Items["body-sha"] as byte[] ?? SHA256.HashData([]);
        }
        return Json(db.Run(me, c.Ip(), c.TraceIdentifier, tx =>
        {
            if (key is not null && tx.Exec("INSERT INTO ops.idempotency_keys (key, user_id, request_sha256) VALUES ($1, $2, $3::bytea) ON CONFLICT DO NOTHING", key, me.Id, sha) == 0)
            {
                var old = tx.One("SELECT request_sha256 = $3::bytea AS same, response FROM ops.idempotency_keys WHERE key = $1 AND user_id = $2", key, me.Id, sha)!;
                if (!old.Bool("same")) throw new OpsException("IDEMPOTENCY_MISMATCH");
                return old["response"]!;
            }
            tx.Action(action);
            var json = work(tx);
            if (key is not null) tx.Exec("UPDATE ops.idempotency_keys SET status_code = 200, response = $3::jsonb WHERE key = $1 AND user_id = $2", key, me.Id, json);
            return json;
        }));
    }
    public static T Query<T>(this HttpContext c, string permission, Func<Tx, T> work)
    {
        var me = c.Me();
        me.Require(permission);
        return c.RequestServices.GetRequiredService<Db>().Run(me, c.Ip(), c.TraceIdentifier, work);
    }

    /// <summary>Fingerprint of the request, so a key cannot be reused for something else.</summary>
    public static async Task HashBody(HttpContext c, RequestDelegate next)
    {
        if (c.Request.Method == "POST" && c.Request.Headers.ContainsKey("Idempotency-Key"))
        {
            c.Request.EnableBuffering();
            using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            sha.AppendData(Encoding.UTF8.GetBytes(c.Request.Path + "\n"));
            var buffer = new byte[8192]; int n;
            while ((n = await c.Request.Body.ReadAsync(buffer)) > 0) sha.AppendData(buffer, 0, n);
            c.Request.Body.Position = 0;
            c.Items["body-sha"] = sha.GetHashAndReset();
        }
        await next(c);
    }
}

public static class Check
{
    public static string Text(string? v, string field, int max = 2000)
    {
        var s = v?.Trim() ?? "";
        return s == "" ? throw new OpsException("REQUIRED", ("field", field)) : s.Length > max ? throw new OpsException("INVALID_VALUE", ("field", field)) : s;
    }
    public static string Opt(string? v, string field, int max = 2000) { var s = v?.Trim() ?? ""; return s.Length > max ? throw new OpsException("INVALID_VALUE", ("field", field)) : s; }
    public static string Reason(string? v) => string.IsNullOrWhiteSpace(v) ? throw new OpsException("REASON_REQUIRED") : v.Trim();
    public static string Of(string? v, string field, params string[] allowed) => v is not null && allowed.Contains(v) ? v : throw new OpsException(v is null ? "REQUIRED" : "INVALID_VALUE", ("field", field));
    public static string Time(string? v, string field) => v is not null && TimeOnly.TryParseExact(v, "HH:mm", out _) ? v : throw new OpsException("INVALID_VALUE", ("field", field));
    /// <summary>WKT point, or null when no position is given.</summary>
    public static string? Point(double? lat, double? lng)
    {
        if (lat is null && lng is null) return null;
        if (lat is not >= -90 or not <= 90 || lng is not >= -180 or not <= 180) throw new OpsException("LOCATION_INVALID");
        return FormattableString.Invariant($"SRID=4326;POINT({lng} {lat})");
    }
    public static string Source(string? point, string? source) => point is null ? "UNKNOWN" : source is "MOBILE_GPS" or "GPS_DEVICE" ? source : "MANUAL";
}
