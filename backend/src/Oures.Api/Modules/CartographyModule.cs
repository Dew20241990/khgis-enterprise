using System.Text.Json;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>How far each map record can be trusted, and the reference maps laid under the records.</summary>
public static class CartographyModule
{
    public sealed record Quality(string? Status, string? Source, DateOnly? DigitizedOn, double? AccuracyM, string? SourceCrs, string? Reference);
    public sealed record Control(string? Label, double? Lng, double? Lat, double? ErrorM);
    public sealed record Reference(string? Name, Guid? FileId, double[]? Bounds, string? Source, string? LicenceNote, string? MapDate, string? Status, string? Method, string? SourceCrs, Control[]? ControlPoints, double? RmseM, double? MaxErrorM, string? Notes, bool? Enabled, string? Version);

    /// <summary>Layer of the API → table and permission to edit it.</summary>
    private static readonly Dictionary<string, (string Table, string Permission)> Layers = new()
    {
        ["communeBoundaries"] = ("geo.commune_boundaries", "geo.import"), ["sectors"] = ("ops.sectors", "sector.manage"), ["neighborhoods"] = ("ops.neighborhoods", "gis.edit"), ["streets"] = ("ops.streets", "gis.edit"), ["routes"] = ("ops.routes", "gis.edit"), ["assets"] = ("ops.map_assets", "gis.edit"),
        ["points"] = ("ops.collection_points", "point.manage"), ["containers"] = ("ops.containers", "container.manage"), ["lighting"] = ("ops.lighting_assets", "asset.manage"), ["green"] = ("ops.green_spaces", "asset.manage"), ["centers"] = ("ops.unloading_centers", "waste.configure"),
    };
    private const string Official = "VERIFIED_OFFICIAL";
    private static string Crs(string? v) => v is null or "" ? "EPSG:4326" : System.Text.RegularExpressions.Regex.IsMatch(v, "^EPSG:[0-9]{4,6}$") ? v : throw new OpsException("INVALID_VALUE", ("field", "sourceCrs"));

    /// <summary>Records the state of one shape. Only an account allowed to verify may make it official, or take that away.</summary>
    public static void Save(Tx tx, string layer, Guid id, Quality q)
    {
        var status = Check.Of(q.Status, "verification", Official, "REFERENCE_DIGITIZED", "PRELIMINARY", "UNVERIFIED");
        var before = tx.Scalar("SELECT status FROM ops.feature_quality WHERE layer = $1 AND record_id = $2 FOR UPDATE", layer, id);
        if (status == Official || before == Official) tx.Me.Require("gis.verify");
        var reference = Check.Opt(q.Reference, "reference", 500); if (status == Official && reference == "") throw new OpsException("REQUIRED", ("field", "reference"));
        if (q.DigitizedOn is { } d && !tx.Is("SELECT $1::date <= current_date", d)) throw new OpsException("INVALID_VALUE", ("field", "digitizedOn"));
        if (q.AccuracyM is < 0 or > 1_000_000) throw new OpsException("INVALID_VALUE", ("field", "accuracyM"));
        tx.Exec("""
            INSERT INTO ops.feature_quality (layer, record_id, status, source, digitized_on, accuracy_m, source_crs, reference, set_by) VALUES ($1,$2,$3,$4,$5::date,$6::real,$7,$8,$9)
            ON CONFLICT (layer, record_id) DO UPDATE SET status = excluded.status, source = excluded.source, digitized_on = excluded.digitized_on, accuracy_m = excluded.accuracy_m, source_crs = excluded.source_crs, reference = excluded.reference, set_by = excluded.set_by
            """, layer, id, status, Check.Opt(q.Source, "source", 300), q.DigitizedOn, q.AccuracyM, Crs(q.SourceCrs), reference, tx.Me.Id);
        if (layer == "communeBoundaries") tx.Exec("UPDATE geo.commune_boundaries SET status = $2 WHERE id = $1 AND status NOT IN ('REPLACED', $2)", id, status == Official ? "VERIFIED" : "PENDING");
    }

    private static object?[] Values(Tx tx, Reference r)
    {
        if (r.Bounds is not { Length: 4 } b || b.Any(v => !double.IsFinite(v)) || b[0] >= b[2] || b[1] >= b[3] || b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90) throw new OpsException("INVALID_VALUE", ("field", "bounds"));
        var points = r.ControlPoints ?? [];
        // A map without control points and measured errors is only a picture: it is not laid on the earth.
        if (points.Length < 3 || points.Length > 200 || points.Any(p => p.Lng is null || p.Lat is null || p.ErrorM is null or < 0)) throw new OpsException("REFERENCE_CONTROL");
        if (r.RmseM is null or < 0 || r.MaxErrorM is null || r.MaxErrorM < r.RmseM) throw new OpsException("REFERENCE_CONTROL");
        if (r.FileId is not { } f || !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.files WHERE id = $1 AND media_type LIKE 'image/%')", f)) throw new OpsException("INVALID_REFERENCE");
        return [Check.Text(r.Name, "name", 160), f, FormattableString.Invariant($"SRID=4326;POLYGON(({b[0]} {b[1]},{b[2]} {b[1]},{b[2]} {b[3]},{b[0]} {b[3]},{b[0]} {b[1]}))"), Check.Text(r.Source, "source", 300), Check.Opt(r.LicenceNote, "licenceNote", 300), Check.Opt(r.MapDate, "mapDate", 40), Check.Of(r.Status ?? "UNVERIFIED", "status", "REFERENCE_DIGITIZED", "PRELIMINARY", "UNVERIFIED"),
            Check.Text(r.Method, "method", 300), Crs(r.SourceCrs), JsonSerializer.Serialize(points, JsonSerializerOptions.Web), r.RmseM, r.MaxErrorM, Check.Opt(r.Notes, "notes"), r.Enabled ?? true];
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPut("/map/quality/{layer}/{id:guid}", (string layer, Guid id, Quality r, HttpContext c) =>
        {
            var k = Layers.TryGetValue(layer, out var found) ? found : throw new OpsException("NOT_FOUND");
            return c.Command(c.Me().Can("gis.verify") ? "gis.verify" : k.Permission, "quality", tx =>
            {
                if (!tx.Is($"SELECT EXISTS (SELECT 1 FROM {k.Table} WHERE id = $1{(layer == "communeBoundaries" ? " AND status <> 'REPLACED'" : "")})", id)) throw new OpsException("NOT_FOUND");
                Save(tx, layer, id, r); return tx.Doc("featureQuality", $"{layer}:{id}");
            });
        });
        api.MapPost("/map/references", (Reference r, HttpContext c) => c.Command("gis.configure", "create", tx => tx.Doc("referenceMaps", tx.Scalar("INSERT INTO ops.reference_maps (name, file_id, extent, source, licence_note, map_date, status, method, source_crs, control_points, rmse_m, max_error_m, notes, enabled, created_by) VALUES ($1,$2,$3::geometry,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::real,$12::real,$13,$14,$15) RETURNING id", [.. Values(tx, r), tx.Me.Id])!)));
        api.MapPut("/map/references/{id:guid}", (Guid id, Reference r, HttpContext c) => c.Command("gis.configure", "update", tx =>
        {
            PeopleModule.Fresh(tx, "reference_maps", id, r.Version);
            tx.Exec("UPDATE ops.reference_maps SET name=$2, file_id=$3, extent=$4::geometry, source=$5, licence_note=$6, map_date=$7, status=$8, method=$9, source_crs=$10, control_points=$11::jsonb, rmse_m=$12::real, max_error_m=$13::real, notes=$14, enabled=$15 WHERE id=$1", [id, .. Values(tx, r)]);
            return tx.Doc("referenceMaps", id);
        }));
    }
}
