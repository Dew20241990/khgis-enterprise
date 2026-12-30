using System.Text.Json;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>Registers whose fields are edited directly: points, vehicles, equipment, lighting and green spaces.</summary>
public static class AssetModule
{
    public sealed record Point(string? Code, string? Type, string? NameAr, string? NameFr, string? CommuneId, Guid? SectorId, double? Lat, double? Lng, string? LocationSource, string? Status, string? Notes, string? Version);
    public sealed record Vehicle(string? Code, string? Registration, string? Type, decimal? CapacityT, string? Status, Guid? DriverId, Guid? TeamId, string? Notes, string? Version);
    public sealed record Equipment(string? Code, string? NameAr, string? NameFr, string? Category, int? Quantity, Guid? TeamId, string? Status, string? Version);
    public sealed record Lighting(string? Code, string? PoleRef, string? LampRef, string? PoleType, string? LampTech, int? PowerW, string? CommuneId, Guid? SectorId, double? Lat, double? Lng, string? LocationSource, DateOnly? InstalledOn, Guid? TeamId, string? Notes, string? Version, Guid? StreetId, string? PoleCondition);
    public sealed record Green(string? Code, string? NameAr, string? NameFr, string? Type, string? CommuneId, Guid? SectorId, string? Vegetation, string? Irrigation, Guid? TeamId, string? Notes, string? Version, JsonElement? Geometry = null);
    public sealed record Boundary(JsonElement? Geometry);

    /// <summary>Inserts or updates one row; column names come from this file only, values are always parameters.</summary>
    private static string Save(Tx tx, string table, string resource, Guid? id, string? version, string prefix, int pad, string? code, params (string Col, object? Value, string Cast)[] v)
    {
        var all = new List<(string Col, object? Value, string Cast)> { ("code", string.IsNullOrWhiteSpace(code) ? id is null ? tx.Ref(prefix, pad) : tx.Scalar($"SELECT code FROM ops.{table} WHERE id = $1", id) : Check.Text(code, "code", 40), "text") };
        all.AddRange(v);
        var args = all.Select(x => x.Value).ToList();
        if (id is { } i)
        {
            PeopleModule.Fresh(tx, table, i, version);
            if (table is "collection_points" or "lighting_assets" or "green_spaces" && tx.Is($"SELECT archived_at IS NOT NULL FROM ops.{table} WHERE id = $1", i)) throw new OpsException("RECORD_ARCHIVED");
            tx.Exec($"UPDATE ops.{table} SET {string.Join(", ", all.Select((x, n) => $"{x.Col} = ${n + 1}::{x.Cast}"))} WHERE id = ${all.Count + 1}::uuid", [.. args, i]);
            return tx.Doc(resource, i);
        }
        return tx.Doc(resource, tx.Scalar($"INSERT INTO ops.{table} ({string.Join(", ", all.Select(x => x.Col))}) VALUES ({string.Join(", ", all.Select((x, n) => $"${n + 1}::{x.Cast}"))}) RETURNING id", [.. args])!);
    }
    private static string Need(string? v, string field) => Check.Text(v, field, 60);
    /// <summary>The sector given, or the one that contains the position; it must belong to the commune.</summary>
    private static string? Sector(Tx tx, Guid? given, string? point, string? commune)
    {
        var id = given?.ToString() ?? (point is null ? null : tx.Scalar("SELECT ops.sector_at($1::geometry)", point));
        if (id is not null && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.sectors WHERE id = $1::uuid AND commune_id = $2)", id, commune)) throw new OpsException("INVALID_VALUE", ("field", "sectorId"));
        return id;
    }
    public static void TeamOf(Tx tx, Guid? team, string activity) { if (team is not null && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.teams WHERE id = $1::uuid AND activity = $2)", team, activity)) throw new OpsException("TEAM_ACTIVITY"); }

    internal static string SavePoint(Tx tx, Guid? id, Point r)
    {
        var p = Check.Point(r.Lat, r.Lng); var type = Need(r.Type, "type"); var spot = type is "black_spot" or "illegal_dump";
        var old = id is { } i ? tx.Lock("collection_points", i) : null;
        return Save(tx, "collection_points", "points", id, r.Version, "PC", 4, r.Code, ("type", type, "text"), ("name_ar", Check.Text(r.NameAr, "nameAr", 160), "text"), ("name_fr", Check.Opt(r.NameFr, "nameFr", 160), "text"), ("commune_id", Need(r.CommuneId, "communeId"), "text"),
            ("sector_id", Sector(tx, r.SectorId, p, r.CommuneId), "uuid"), ("geom", p, "geometry"), ("location_source", Check.Source(p, r.LocationSource), "text"), ("status", r.Status ?? "ACTIVE", "text"), ("spot_state", spot ? old?["spot_state"] ?? "OPEN" : null, "text"), ("notes", Check.Opt(r.Notes, "notes"), "text"));
    }
    private static string SaveVehicle(Tx tx, Guid? id, Vehicle r)
    {
        if (r.DriverId is not null && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.employees WHERE id = $1::uuid AND function = 'driver' AND status = 'ACTIVE')", r.DriverId)) throw new OpsException("DRIVER_FUNCTION");
        return Save(tx, "vehicles", "vehicles", id, r.Version, "VH", 3, r.Code, ("registration", Check.Text(r.Registration, "registration", 40), "text"), ("type", Need(r.Type, "type"), "text"), ("capacity_t", r.CapacityT, "numeric"), ("status", r.Status ?? "OPERATIONAL", "text"), ("driver_id", r.DriverId, "uuid"), ("team_id", r.TeamId, "uuid"), ("notes", Check.Opt(r.Notes, "notes"), "text"));
    }
    private static string SaveEquipment(Tx tx, Guid? id, Equipment r) => Save(tx, "equipment", "equipment", id, r.Version, "MAT", 4, r.Code, ("name_ar", Check.Text(r.NameAr, "nameAr", 160), "text"), ("name_fr", Check.Opt(r.NameFr, "nameFr", 160), "text"), ("category", Need(r.Category, "category"), "text"), ("quantity", r.Quantity ?? throw new OpsException("REQUIRED", ("field", "quantity")), "int"), ("team_id", r.TeamId, "uuid"), ("status", r.Status ?? "AVAILABLE", "text"));
    internal static string SaveLighting(Tx tx, Guid? id, Lighting r)
    {
        TeamOf(tx, r.TeamId, "lighting");
        var p = Check.Point(r.Lat, r.Lng);
        return Save(tx, "lighting_assets", "lighting", id, r.Version, "OU-NAD-EP", 6, r.Code, ("pole_ref", Check.Opt(r.PoleRef, "poleRef", 60), "text"), ("lamp_ref", Check.Opt(r.LampRef, "lampRef", 60), "text"), ("pole_type", Need(r.PoleType, "poleType"), "text"), ("lamp_tech", Need(r.LampTech, "lampTech"), "text"), ("power_w", r.PowerW, "int"), ("commune_id", Need(r.CommuneId, "communeId"), "text"),
            ("sector_id", Sector(tx, r.SectorId, p, r.CommuneId), "uuid"), ("geom", p, "geometry"), ("location_source", Check.Source(p, r.LocationSource), "text"), ("installed_on", r.InstalledOn, "date"), ("street_id", r.StreetId, "uuid"), ("pole_condition", Check.Of(r.PoleCondition ?? "UNVERIFIED", "poleCondition", "UNVERIFIED", "GOOD", "DAMAGED", "LEANING", "MISSING"), "text"), ("team_id", r.TeamId, "uuid"), ("notes", Check.Opt(r.Notes, "notes"), "text"));
    }
    internal static string SaveGreen(Tx tx, Guid? id, Green r)
    {
        TeamOf(tx, r.TeamId, "green");
        var doc = Save(tx, "green_spaces", "green", id, r.Version, "OU-NAD-EV", 5, r.Code, ("name_ar", Check.Text(r.NameAr, "nameAr", 160), "text"), ("name_fr", Check.Opt(r.NameFr, "nameFr", 160), "text"), ("type", Need(r.Type, "type"), "text"), ("commune_id", Need(r.CommuneId, "communeId"), "text"), ("sector_id", Sector(tx, r.SectorId, null, r.CommuneId), "uuid"),
            ("vegetation", Check.Opt(r.Vegetation, "vegetation", 300), "text"), ("irrigation", r.Irrigation ?? "none", "text"), ("team_id", r.TeamId, "uuid"), ("notes", Check.Opt(r.Notes, "notes"), "text"));
        // Drawn on the map: the register entry and its boundary are saved together or not at all.
        if (id is not null || r.Geometry is not { ValueKind: JsonValueKind.Object }) return doc;
        var made = Guid.Parse(JsonDocument.Parse(doc).RootElement.GetProperty("id").GetString()!); var geom = GeographyModule.Area(tx, r.Geometry);
        tx.Exec("UPDATE ops.green_spaces SET geom = $2::geometry, sector_id = coalesce(sector_id, (SELECT id FROM ops.sectors WHERE id = ops.sector_at(ST_PointOnSurface($2::geometry)) AND commune_id = $3)) WHERE id = $1", made, geom, r.CommuneId);
        return tx.Doc("green", made);
    }
    private static void Pair<T>(RouteGroupBuilder api, string path, string permission, Func<Tx, Guid?, T, string> save)
    {
        api.MapPost(path, (T r, HttpContext c) => c.Command(permission, "create", tx => save(tx, null, r)));
        api.MapPut(path + "/{id:guid}", (Guid id, T r, HttpContext c) => c.Command(permission, "update", tx => save(tx, id, r)));
    }
    public static void Map(RouteGroupBuilder api)
    {
        Pair<Point>(api, "/points", "point.manage", SavePoint);
        Pair<Vehicle>(api, "/vehicles", "fleet.manage", SaveVehicle);
        Pair<Equipment>(api, "/equipment", "fleet.manage", SaveEquipment);
        Pair<Lighting>(api, "/lighting", "asset.manage", SaveLighting);
        Pair<Green>(api, "/green", "asset.manage", SaveGreen);
        api.MapPut("/green/{id:guid}/boundary", (Guid id, Boundary r, HttpContext c) => c.Command("asset.manage", "boundary", tx =>
        {
            tx.Lock("green_spaces", id);
            tx.Exec("UPDATE ops.green_spaces SET geom = $2::geometry WHERE id = $1", id, GeographyModule.Area(tx, r.Geometry));
            return tx.Doc("green", id);
        }));
    }
}
