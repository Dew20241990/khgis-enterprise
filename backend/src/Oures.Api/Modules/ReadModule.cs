using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>Paginated reading of every resource, and the change feed that keeps screens up to date.</summary>
public static class ReadModule
{
    private static readonly Dictionary<string, string> Resources = new()
    {
        ["communes"] = "ops.view", ["communeBoundaries"] = "ops.view", ["sectors"] = "ops.view", ["sectorVersions"] = "ops.view", ["employees"] = "ops.view", ["teams"] = "ops.view", ["assignments"] = "ops.view",
        ["vehicles"] = "ops.view", ["gpsDevices"] = "report.view", ["vehicleLocations"] = "ops.view", ["fuel"] = "report.view", ["equipment"] = "ops.view", ["points"] = "ops.view", ["containers"] = "ops.view", ["qrCodes"] = "ops.view",
        ["tours"] = "ops.view", ["waste"] = "ops.view", ["wasteCorrections"] = "ops.view", ["wasteCategories"] = "ops.view", ["centers"] = "ops.view", ["interventions"] = "ops.view", ["workOrders"] = "ops.view", ["plans"] = "ops.view", ["lighting"] = "ops.view", ["green"] = "ops.view",
        ["neighborhoods"] = "ops.view", ["streets"] = "ops.view", ["routes"] = "ops.view", ["assets"] = "ops.view", ["outlines"] = "ops.view", ["mapLayers"] = "ops.view", ["mapProviders"] = "ops.view", ["featureQuality"] = "ops.view", ["referenceMaps"] = "ops.view",
        ["audit"] = "audit.view", ["users"] = "user.manage", ["roles"] = "user.manage",
    };
    private static readonly Dictionary<string, string> Layers = new() { ["points"] = "collection_points", ["containers"] = "containers", ["lighting"] = "lighting_assets", ["green"] = "green_spaces", ["sectors"] = "sectors", ["interventions"] = "interventions", ["neighborhoods"] = "neighborhoods", ["streets"] = "streets", ["routes"] = "routes", ["assets"] = "map_assets" };

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/resources/{name}", (string name, int? page, int? pageSize, DateOnly? from, HttpContext c) =>
        {
            if (!Resources.TryGetValue(name, out var permission)) throw new OpsException("NOT_FOUND");
            int size = Math.Clamp(pageSize ?? 100, 1, 1000), index = Math.Max(page ?? 1, 1);
            return Http.Json(c.Query(permission, tx =>
            {
                var layer = MapModule.Access(tx, name) ?? throw new OpsException("FORBIDDEN");
                // Telephone numbers are shown only to those who manage people.
                var doc = name == "employees" && !tx.Me.Can("team.manage") ? "doc || '{\"phone\":\"\"}'" : "doc";
                var order = name == "audit" ? "at DESC, id DESC" : "at, id";
                var r = tx.One($"SELECT (SELECT count(*) FROM api.\"{name}\" WHERE ($3::date IS NULL OR at >= $3::date){layer}) total, coalesce((SELECT jsonb_agg({doc} ORDER BY {order}) FROM (SELECT * FROM api.\"{name}\" WHERE ($3::date IS NULL OR at >= $3::date){layer} ORDER BY {order} LIMIT $1::int OFFSET $2::int) x), '[]') items", size, (index - 1) * (long)size, from)!;
                return $"{{\"items\":{r["items"]},\"page\":{index},\"pageSize\":{size},\"total\":{r["total"]}}}";
            }));
        });
        api.MapGet("/resources/{name}/{id}", (string name, string id, HttpContext c) =>
        {
            if (!Resources.TryGetValue(name, out var permission)) throw new OpsException("NOT_FOUND");
            return Http.Json(c.Query(permission, tx => MapModule.Access(tx, name) is { } f && (f == "" || tx.Is($"SELECT EXISTS (SELECT 1 FROM api.\"{name}\" WHERE id = $1{f})", id)) ? tx.Doc(name, id) : throw new OpsException("FORBIDDEN")));
        });
        // Bounding-box search through the spatial index.
        api.MapGet("/map/{layer}", (string layer, double west, double south, double east, double north, int? limit, HttpContext c) =>
        {
            if (!Layers.TryGetValue(layer, out var table)) throw new OpsException("NOT_FOUND");
            if (Check.Point(south, west) is null || Check.Point(north, east) is null || west >= east || south >= north) throw new OpsException("LOCATION_INVALID");
            return Http.Json(c.Query("ops.view", tx => tx.Scalar($"SELECT jsonb_build_object('items', coalesce(jsonb_agg(v.doc), '[]')) FROM (SELECT id FROM ops.{table} WHERE geom && ST_MakeEnvelope($1::float8, $2::float8, $3::float8, $4::float8, 4326) LIMIT $5::int) t JOIN api.\"{layer}\" v ON v.id = t.id::text WHERE true{MapModule.Access(tx, layer) ?? throw new OpsException("FORBIDDEN")}", west, south, east, north, Math.Clamp(limit ?? 2000, 1, 5000))!));
        });
        // What changed since the last visit: the client reloads only the resources named here.
        api.MapGet("/changes", (long? since, HttpContext c) => Results.Ok(c.Query("ops.view", tx => new
        {
            cursor = long.Parse(tx.Scalar("SELECT coalesce(max(id), 0) FROM audit.log")!),
            tables = since is null ? [] : tx.Many("SELECT DISTINCT entity FROM audit.log WHERE id > $1::bigint", since).Select(r => r[0]!).ToArray(),
        })));
        api.MapGet("/scan/{code}", (string code, HttpContext c) => Http.Json(c.Query("ops.view", tx =>
        {
            var value = code.Trim().ToUpperInvariant();
            if (!System.Text.RegularExpressions.Regex.IsMatch(value, @"^OU-NAD-(KH|EP|EV)-\d{3,10}$")) throw new OpsException("CODE_INVALID");
            var (type, res, table) = value[7..9] switch { "KH" => ("container", "containers", "containers"), "EP" => ("lighting", "lighting", "lighting_assets"), _ => ("green", "green", "green_spaces") };
            var id = tx.Scalar($"SELECT id FROM ops.{table} WHERE code = $1", value) ?? throw new OpsException("CODE_UNKNOWN", ("code", value));
            return $"{{\"targetType\":\"{type}\",\"target\":{tx.Doc(res, id)}}}";
        })));
        api.MapGet("/notifications", (HttpContext c) => Http.Json(c.Query("ops.view", tx => tx.Scalar("SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'level', level, 'subject', subject, 'link', link, 'createdAt', created_at, 'readAt', read_at) ORDER BY created_at DESC), '[]') FROM (SELECT * FROM ops.notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50) n", tx.Me.Id)!)));
        api.MapPost("/notifications/read", (HttpContext c) => c.Command("ops.view", "update", tx => { tx.Exec("UPDATE ops.notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", tx.Me.Id); return "{}"; }));
    }
    /// <summary>Tells an employee's account about something it must act on. Employees without an account are skipped.</summary>
    public static void Notify(Tx tx, object? employeeId, string kind, string level, string subject, string link) =>
        tx.Exec("INSERT INTO ops.notifications (user_id, kind, level, subject, link) SELECT user_id, $2, $3, $4, $5 FROM ops.employees WHERE id = $1::uuid AND user_id IS NOT NULL", employeeId, kind, level, subject, link);
}
