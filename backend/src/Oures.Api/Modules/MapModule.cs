using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>Editing of the map: new shapes, moving, archive, deletion, GeoJSON import and export, layer access and map providers.</summary>
public static class MapModule
{
    private enum Shape { Area, Line, Point }
    private sealed record Kind(string Table, Shape Shape, string Permission, string[] Types, string Prefix = "", int Pad = 4);
    private static readonly Dictionary<string, Kind> Kinds = new()
    {
        ["neighborhoods"] = new("neighborhoods", Shape.Area, "gis.edit", ["neighborhood", "district", "housing_estate", "industrial_zone", "rural"], "QRT"),
        ["streets"] = new("streets", Shape.Line, "gis.edit", ["street", "avenue", "road", "alley", "path", "national_road", "wilaya_road", "communal_road"], "RUE"),
        ["routes"] = new("routes", Shape.Line, "gis.edit", ["collection", "sweeping", "transfer"], "ITN"),
        ["assets"] = new("map_assets", Shape.Point, "gis.edit", ["other", "office", "depot", "workshop", "water_point", "electrical_cabinet", "tree", "bench", "sign",
            "administration", "court", "security", "civil_protection", "hospital", "clinic", "school", "university", "mosque", "cemetery", "post_office", "market", "youth_center", "sports", "bus_station", "taxi_station", "parking", "fuel_station"], "EQP"),
        ["points"] = new("collection_points", Shape.Point, "point.manage", ["public_point", "street_accumulation", "container_point", "illegal_dump", "black_spot", "emergency"], "PC"),
        ["lighting"] = new("lighting_assets", Shape.Point, "asset.manage", []),
        ["green"] = new("green_spaces", Shape.Area, "asset.manage", ["park", "garden", "green_area", "tree_zone", "planting_zone", "irrigation_zone", "maintenance_area"]),
        ["containers"] = new("containers", Shape.Point, "container.manage", []),
    };
    private static readonly string[] Own = ["neighborhoods", "streets", "routes", "assets"];
    private static Kind Of(string layer) => Kinds.TryGetValue(layer, out var k) ? k : throw new OpsException("NOT_FOUND");

    public sealed record Item(string? Code, string? NameAr, string? NameFr, string? Type, string? CommuneId, Guid? SectorId, JsonElement? Geometry, string? Source, string? Notes, string? Version);
    public sealed record Move(JsonElement? Geometry, string? Version, string? Reason);
    public sealed record ReasonBody(string? Reason);
    public sealed record ImportFeature(JsonElement? Geometry, JsonElement? Properties);
    public sealed record Import(string? Source, string? CommuneId, ImportFeature[]? Features, bool? DryRun, bool? SkipInvalid);
    public sealed record Layer(string[]? Roles, bool Shown);
    public sealed record Provider(string? Name, string? Kind, string? Url, string[]? OverlayUrls, string? Attribution, int? MaxZoom, bool? Enabled, bool? LicenceConfirmed, string? LicenceNote, int? Position, string? Version);

    /// <summary>Checks a shape on the server, whatever the browser did, and returns it as EWKT.</summary>
    private static string Geometry(Tx tx, Shape shape, JsonElement? g)
    {
        if (shape == Shape.Area) return GeographyModule.Area(tx, g);
        if (g is not { ValueKind: JsonValueKind.Object } o || !o.TryGetProperty("type", out var t)) throw new OpsException("GEOM_INVALID");
        var ok = shape == Shape.Point ? t.GetString() == "Point" : t.GetString() is "LineString" or "MultiLineString";
        if (!ok) throw new OpsException("GEOM_INVALID");
        var r = tx.One("SELECT ST_IsEmpty(x) empty, ST_XMin(x) >= -180 AND ST_XMax(x) <= 180 AND ST_YMin(x) >= -90 AND ST_YMax(x) <= 90 inside, ST_IsValid(x) ok, ST_Length(x) len, ST_NPoints(x) n FROM (SELECT ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) x) q", o.GetRawText())!;
        if (r["empty"] != "f") throw new OpsException("GEOM_EMPTY");
        if (r["inside"] != "t") throw new OpsException("IMPORT_CRS");
        if (shape == Shape.Point) return tx.Scalar("SELECT ST_AsEWKT(ST_ReducePrecision(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 0.0000001), 15)", o.GetRawText())!;
        if (r["ok"] != "t" || r["len"] == "0") throw new OpsException("GEOM_INVALID");
        return tx.Scalar("SELECT ST_AsEWKT(ST_Multi(ST_ReducePrecision(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 0.0000001)), 15)", o.GetRawText())!;
    }
    /// <summary>The sector given, or for areas and points the one they stand in; always of the same commune.</summary>
    private static string? Sector(Tx tx, Guid? given, string geom, Shape shape, string commune)
    {
        if (given is { } g) return tx.Is("SELECT EXISTS (SELECT 1 FROM ops.sectors WHERE id = $1 AND commune_id = $2)", g, commune) ? g.ToString() : throw new OpsException("INVALID_VALUE", ("field", "sectorId"));
        return shape == Shape.Line ? null : tx.Scalar("SELECT id FROM ops.sectors WHERE id = ops.sector_at(ST_PointOnSurface($1::geometry)) AND commune_id = $2", geom, commune);
    }
    private static string Insert(Tx tx, string layer, Kind k, Item r)
    {
        var geom = Geometry(tx, k.Shape, r.Geometry); var commune = Check.Text(r.CommuneId, "communeId", 60);
        return tx.Scalar($"INSERT INTO ops.{k.Table} (code, name_ar, name_fr, type, commune_id, sector_id, geom, source, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6::uuid,$7::geometry,$8,$9,$10) RETURNING id", string.IsNullOrWhiteSpace(r.Code) ? tx.Ref(k.Prefix, k.Pad) : Check.Text(r.Code, "code", 40),
            Check.Text(r.NameAr, "nameAr", 160), Check.Opt(r.NameFr, "nameFr", 160), Check.Of(r.Type ?? k.Types[0], "type", k.Types), commune, Sector(tx, r.SectorId, geom, k.Shape, commune), geom, Check.Text(r.Source, "source", 300), Check.Opt(r.Notes, "notes"), tx.Me.Id)!;
    }
    /// <summary>What still uses the record, so that it is not taken away from running work.</summary>
    private static void NotInUse(Tx tx, string layer, Guid id)
    {
        var order = tx.Scalar("SELECT ref FROM ops.work_orders WHERE target_id = $1 AND status IN ('REPORTED','VALIDATED','ORDERED','ASSIGNED','IN_PROGRESS','SUBMITTED') LIMIT 1", id)
            ?? tx.Scalar("SELECT code FROM ops.maintenance_plans WHERE target_id = $1 AND status = 'ACTIVE' LIMIT 1", id)
            ?? (layer is "points" or "routes" ? tx.Scalar("SELECT ref FROM ops.collection_tours t WHERE status IN ('PLANNED','ASSIGNED','IN_PROGRESS') AND (route_id = $1 OR EXISTS (SELECT 1 FROM ops.tour_points p WHERE p.tour_id = t.id AND p.point_id = $1)) LIMIT 1", id) : null);
        if (order is not null) throw new OpsException("ASSET_IN_USE", ("ref", order));
    }
    private static Row Record(Tx tx, string layer, Guid id) { var x = tx.Lock(Of(layer).Table, id); if (layer != "containers" && x["archived_at"] is not null) throw new OpsException("RECORD_ARCHIVED"); return x; }

    /// <summary>No new work on an archived record.</summary>
    public static Row Live(string table, Row x) => table is "collection_points" or "lighting_assets" or "green_spaces" && x["archived_at"] is not null ? throw new OpsException("RECORD_ARCHIVED") : x;

    /// <summary>Roles may be kept away from a layer. Returns null when refused, otherwise a filter ("" for none).</summary>
    public static string? Access(Tx tx, string resource)
    {
        if (tx.Me.Roles.Contains("SYSTEM_ADMIN")) return "";
        if (resource == "featureQuality")
        {
            // The reliability of a layer is as closed as the layer itself.
            var closed = tx.Many("SELECT DISTINCT resource FROM ops.map_layers WHERE roles IS NOT NULL AND NOT roles && $1::text[]", (object)tx.Me.Roles.ToArray()).Select(r => r[0]!).Where(x => x.All(char.IsAsciiLetter)).ToArray();
            return closed.Length == 0 ? "" : $" AND doc->>'layer' NOT IN ('{string.Join("','", closed)}')";
        }
        var hidden = tx.Many("SELECT id FROM ops.map_layers WHERE resource = $1 AND roles IS NOT NULL AND NOT roles && $2::text[]", resource, tx.Me.Roles.ToArray()).Select(r => r[0]!).ToArray();
        if (hidden.Length == 0) return "";
        if (resource != "points" || hidden.Length == 2) return null;
        return $" AND (doc->>'type' IN ('illegal_dump','black_spot')) = {(hidden[0] == "points" ? "true" : "false")}";
    }

    public static void Map(RouteGroupBuilder api)
    {
        foreach (var layer in Own)
        {
            var k = Kinds[layer];
            api.MapPost($"/features/{layer}", (Item r, HttpContext c) => c.Command(k.Permission, "create", tx => tx.Doc(layer, Insert(tx, layer, k, r))));
            api.MapPut($"/features/{layer}/{{id:guid}}", (Guid id, Item r, HttpContext c) => c.Command(k.Permission, "update", tx =>
            {
                var x = Record(tx, layer, id); PeopleModule.Fresh(tx, k.Table, id, r.Version); var commune = Check.Text(r.CommuneId, "communeId", 60);
                tx.Exec($"UPDATE ops.{k.Table} SET name_ar=$2, name_fr=$3, type=$4, commune_id=$5, sector_id=$6::uuid, source=$7, notes=$8 WHERE id=$1", id, Check.Text(r.NameAr, "nameAr", 160), Check.Opt(r.NameFr, "nameFr", 160), Check.Of(r.Type, "type", k.Types), commune, r.SectorId is null ? null : Sector(tx, r.SectorId, "", k.Shape, commune), Check.Text(r.Source, "source", 300), Check.Opt(r.Notes, "notes"));
                return tx.Doc(layer, id);
            }));
        }
        api.MapPut("/features/{layer}/{id:guid}/geometry", (string layer, Guid id, Move r, HttpContext c) => c.Command(Of(layer).Permission, "move", tx =>
        {
            var k = Of(layer); var x = Record(tx, layer, id); PeopleModule.Fresh(tx, k.Table, id, r.Version); tx.Set("ops.reason", Check.Opt(r.Reason, "reason", 500));
            if (layer == "containers" && x["status"] is not ("INSTALLED" or "ACTIVE" or "MAINTENANCE" or "DAMAGED" or "MISSING")) throw new OpsException("INVALID_TRANSITION");
            var geom = Geometry(tx, k.Shape, r.Geometry); var source = k.Shape == Shape.Point && layer != "assets" ? ", location_source = 'MANUAL'" : ""; var sector = k.Shape == Shape.Line ? "" : ", sector_id = $3::uuid";
            object?[] args = k.Shape == Shape.Line ? [id, geom] : [id, geom, Sector(tx, null, geom, k.Shape, x["commune_id"]!)];
            tx.Exec($"UPDATE ops.{k.Table} SET geom = $2::geometry{source}{sector} WHERE id = $1", args);
            return tx.Doc(layer, id);
        }));
        api.MapGet("/features/{id:guid}/history", (Guid id, HttpContext c) => Http.Json(c.Query("ops.view", tx => tx.Scalar("SELECT coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'geometry', api.gj(geom), 'reason', reason, 'changedBy', api.uname(changed_by), 'changedAt', changed_at) ORDER BY id DESC), '[]') FROM ops.geometry_history WHERE record_id = $1", id)!)));
        api.MapPost("/features/{layer}/{id:guid}/archive", (string layer, Guid id, ReasonBody r, HttpContext c) => c.Command(Archivable(layer).Permission, "archive", tx =>
        {
            Record(tx, layer, id); NotInUse(tx, layer, id);
            tx.Exec($"UPDATE ops.{Of(layer).Table} SET archived_at = now(), archive_reason = $2{(layer == "points" ? ", status = 'INACTIVE'" : "")} WHERE id = $1", id, Check.Reason(r.Reason));
            return tx.Doc(layer, id);
        }));
        api.MapPost("/features/{layer}/{id:guid}/restore", (string layer, Guid id, HttpContext c) => c.Command(Archivable(layer).Permission, "restore", tx =>
        {
            if (tx.Exec($"UPDATE ops.{Of(layer).Table} SET archived_at = NULL, archive_reason = ''{(layer == "points" ? ", status = 'ACTIVE'" : "")} WHERE id = $1 AND archived_at IS NOT NULL", id) == 0) throw new OpsException("NOT_FOUND");
            return tx.Doc(layer, id);
        }));
        // Only for a record entered by mistake: anything already used by an operation, order, tour or label can be archived, not deleted.
        api.MapPost("/features/{layer}/{id:guid}/delete", (string layer, Guid id, ReasonBody r, HttpContext c) => c.Command("gis.delete", "delete", tx =>
        {
            var k = Archivable(layer); tx.Me.Require(k.Permission); tx.Lock(k.Table, id); NotInUse(tx, layer, id);
            tx.Set("ops.reason", Check.Reason(r.Reason)); tx.Set("ops.delete", id.ToString());
            try { tx.Exec($"DELETE FROM ops.{k.Table} WHERE id = $1", id); } catch (PgException e) when (e.SqlState == "23503") { throw new OpsException("ASSET_IN_USE", ("ref", "")); }
            return "{}";
        }));
        api.MapPost("/map/import/{layer}", (string layer, Import r, HttpContext c) => c.Command(layer == "communeBoundaries" ? "geo.import" : Archivable(layer).Permission, "import", tx => ImportAll(tx, layer, r))).WithMetadata(new RequestSizeLimitAttribute(25 * 1024 * 1024));
        api.MapGet("/map/export/{layer}", (string layer, bool? archived, HttpContext c) =>
        {
            if (!Kinds.ContainsKey(layer) && layer is not ("sectors" or "communeBoundaries" or "centers")) throw new OpsException("NOT_FOUND");
            return Http.Json(c.Query("gis.export", tx =>
            {
                var where = Access(tx, layer) ?? throw new OpsException("FORBIDDEN");
                tx.Exec("SELECT audit.write('export', $1, '', $1)", layer);
                return tx.Scalar($"SELECT jsonb_build_object('type', 'FeatureCollection', 'name', $1::text, 'features', coalesce(jsonb_agg(jsonb_build_object('type', 'Feature', 'id', doc->>'id', 'geometry', CASE WHEN jsonb_typeof(doc->'geometry') = 'object' THEN doc->'geometry' WHEN jsonb_typeof(doc->'lat') = 'number' THEN jsonb_build_object('type', 'Point', 'coordinates', jsonb_build_array(doc->'lng', doc->'lat')) END, 'properties', doc - ARRAY['geometry','lat','lng','version','photoIds'] || coalesce((SELECT jsonb_build_object('verification', q.status, 'accuracyM', q.accuracy_m, 'digitizedOn', q.digitized_on, 'sourceCrs', q.source_crs, 'reference', q.reference) FROM ops.feature_quality q WHERE q.layer = $1 AND q.record_id::text = doc->>'id'), jsonb_build_object('verification', 'UNVERIFIED')))) FILTER (WHERE jsonb_typeof(doc->'geometry') = 'object' OR jsonb_typeof(doc->'lat') = 'number'), '[]')) FROM api.\"{layer}\" WHERE ($2::boolean OR doc->>'archivedAt' IS NULL){where}", layer, archived == true)!;
            }));
        });
        api.MapGet("/map/roles", (HttpContext c) => Http.Json(c.Query("gis.configure", tx => tx.Scalar("SELECT jsonb_agg(jsonb_build_object('code', code, 'nameAr', name_ar, 'nameFr', name_fr, 'nameEn', name_en) ORDER BY code) FROM auth.roles")!)));
        api.MapPut("/map/layers/{id}", (string id, Layer r, HttpContext c) => c.Command("gis.configure", "configure", tx =>
        {
            var roles = r.Roles is { Length: > 0 } ? r.Roles.Distinct().ToArray() : null;
            // Sectors, orders and operations carry the daily work of every account; hiding them would stop it.
            if (roles is not null && id is "sectors" or "orders" or "interventions" && roles is not null) throw new OpsException("LAYER_REQUIRED");
            if (roles is not null && tx.Scalar("SELECT count(*) FROM auth.roles WHERE code = ANY ($1::text[])", (object)roles) != roles.Length.ToString()) throw new OpsException("INVALID_VALUE", ("field", "roles"));
            if (tx.Exec("UPDATE ops.map_layers SET roles = $2::text[], shown = $3 WHERE id = $1", id, roles, r.Shown) == 0) throw new OpsException("NOT_FOUND");
            return tx.Doc("mapLayers", id);
        }));
        api.MapPost("/map/providers", (Provider r, HttpContext c) => c.Command("gis.configure", "create", tx => tx.Doc("mapProviders", tx.Scalar("INSERT INTO ops.map_providers (name, kind, url, overlay_urls, attribution, max_zoom, enabled, licence_confirmed, licence_note, position, code) VALUES ($1,$2,$3,$4::text[],$5,$6,$7,$8,$9,$10,$11) RETURNING id", [.. ProviderValues(r), tx.Ref("MAP", 2)])!)));
        api.MapPut("/map/providers/{id:guid}", (Guid id, Provider r, HttpContext c) => c.Command("gis.configure", "update", tx =>
        {
            PeopleModule.Fresh(tx, "map_providers", id, r.Version);
            tx.Exec("UPDATE ops.map_providers SET name=$1, kind=$2, url=$3, overlay_urls=$4::text[], attribution=$5, max_zoom=$6, enabled=$7, licence_confirmed=$8, licence_note=$9, position=$10 WHERE id=$11", [.. ProviderValues(r), id]);
            if (!tx.Is("SELECT EXISTS (SELECT 1 FROM ops.map_providers WHERE enabled)")) throw new OpsException("LAST_PROVIDER");
            return tx.Doc("mapProviders", id);
        }));
    }
    private static Kind Archivable(string layer) => layer == "containers" ? throw new OpsException("NOT_FOUND") : Of(layer); // containers have their own statuses
    private static object?[] ProviderValues(Provider r)
    {
        string Url(string? u, string field)
        {
            var s = Check.Text(u, field, 500);
            if (!s.StartsWith("https://", StringComparison.Ordinal) || !s.Contains("{z}") || !s.Contains("{x}") || !(s.Contains("{y}") || s.Contains("{-y}")) || !Uri.TryCreate(s.Replace("{", "").Replace("}", ""), UriKind.Absolute, out var uri)) throw new OpsException("MAP_URL");
            // Google and Bing imagery may only be used through their own interfaces.
            if (uri.Host is var h && (h.EndsWith("google.com") || h.EndsWith("googleapis.com") || h.EndsWith("gstatic.com") || h.EndsWith("virtualearth.net"))) throw new OpsException("MAP_TERMS");
            return s;
        }
        if (r.LicenceConfirmed == true && string.IsNullOrWhiteSpace(r.LicenceNote)) throw new OpsException("REQUIRED", ("field", "licenceNote"));
        return [Check.Text(r.Name, "name", 80), Check.Of(r.Kind, "kind", "streets", "satellite", "hybrid"), Url(r.Url, "url"), (r.OverlayUrls ?? []).Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => Url(x, "overlayUrls")).ToArray(), Check.Text(r.Attribution, "attribution", 300), r.MaxZoom ?? 19, r.Enabled ?? true, r.LicenceConfirmed == true, Check.Opt(r.LicenceNote, "licenceNote", 500), r.Position ?? 100];
    }

    private static string? Prop(JsonElement? p, params string[] names)
    {
        if (p is not { ValueKind: JsonValueKind.Object } o) return null;
        foreach (var n in names) if (o.TryGetProperty(n, out var v) && v.ValueKind is JsonValueKind.String or JsonValueKind.Number && v.ToString().Trim() is { Length: > 0 } s) return s;
        return null;
    }
    /// <summary>Each shape is checked on its own. By default one invalid shape cancels the whole file; a trial run saves nothing.</summary>
    private static string ImportAll(Tx tx, string layer, Import r)
    {
        var boundaries = layer == "communeBoundaries"; var k = boundaries ? new Kind("", Shape.Area, "geo.import", []) : Of(layer); var source = Check.Text(r.Source, "source", 300); var list = r.Features ?? [];
        if (list.Length is 0 or > 5000) throw new OpsException(list.Length == 0 ? "IMPORT_EMPTY" : "BATCH_SIZE", ("max", 5000));
        var communes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var x in tx.Many("SELECT id, name_ar, name_fr FROM geo.communes")) foreach (var n in new[] { x[0]!, x[1]!, x[2]! }) communes[n] = x[0]!;
        var errors = new List<object>(); var ids = new List<string>();
        tx.Exec("SAVEPOINT whole"); tx.Exec("SELECT set_config('statement_timeout', '120s', true)");
        for (var i = 0; i < list.Length; i++)
        {
            tx.Exec("SAVEPOINT one"); var p = list[i].Properties;
            try
            {
                var named = Prop(p, "communeId", "commune", "COMMUNE", "baladiya"); var commune = named is null ? r.CommuneId : communes.TryGetValue(named, out var found) ? found : throw new OpsException("INVALID_VALUE", ("field", "communeId"));
                var geom = Geometry(tx, k.Shape, list[i].Geometry);
                // A file cannot declare its own content official: that is a later decision of an authorised account.
                var state = Prop(p, "verification") ?? "UNVERIFIED"; if (state == "VERIFIED_OFFICIAL") throw new OpsException("QUALITY_NOT_IMPORTABLE");
                CartographyModule.Quality quality = new(state, source, Prop(p, "digitizedOn") is { } on ? DateOnly.TryParse(on, out var d) ? d : throw new OpsException("INVALID_VALUE", ("field", "digitizedOn")) : null, Prop(p, "accuracyM") is { } acc ? double.TryParse(acc, System.Globalization.CultureInfo.InvariantCulture, out var m) ? m : throw new OpsException("INVALID_VALUE", ("field", "accuracyM")) : null, Prop(p, "sourceCrs"), null);
                if (boundaries)
                {
                    if (commune is null) throw new OpsException("REQUIRED", ("field", "communeId"));
                    // A boundary already there is never replaced by a file; it is changed one by one, with its reason.
                    if (tx.Is("SELECT EXISTS (SELECT 1 FROM geo.commune_boundaries WHERE commune_id = $1 AND status <> 'REPLACED')", commune)) throw new OpsException("BOUNDARY_EXISTS");
                    var b = tx.Scalar("INSERT INTO geo.commune_boundaries (commune_id, geom, source, file_name, status, imported_by) VALUES ($1,$2::geometry,$3,'','PENDING',$4) RETURNING id", commune, geom, source, tx.Me.Id)!;
                    CartographyModule.Save(tx, layer, Guid.Parse(b), quality); ids.Add(b); tx.Exec("RELEASE SAVEPOINT one"); continue;
                }
                if (tx.Is($"SELECT EXISTS (SELECT 1 FROM ops.{k.Table} WHERE geom && $1::geometry AND ST_Equals(geom, $1::geometry) AND archived_at IS NULL)", geom)) throw new OpsException("GEOM_DUPLICATE");
                string? code = Prop(p, "code", "CODE"), ar = Prop(p, "nameAr", "name_ar", "name:ar", "name", "NAME", "nom", "NOM"), fr = Prop(p, "nameFr", "name_fr", "name:fr", "name", "NAME", "nom", "NOM"), type = Prop(p, "type"), notes = Prop(p, "notes", "description");
                double[]? at = k.Shape == Shape.Point ? list[i].Geometry!.Value.GetProperty("coordinates").EnumerateArray().Take(2).Select(v => v.GetDouble()).ToArray() : null;
                string id;
                if (Own.Contains(layer)) id = Insert(tx, layer, k, new(code, ar, fr, type, commune, null, list[i].Geometry, source, notes, null));
                else
                {
                    var doc = layer switch
                    {
                        "points" => AssetModule.SavePoint(tx, null, new(code, type ?? "public_point", ar, fr, commune, null, at![1], at[0], "MANUAL", null, notes, null)),
                        "lighting" => AssetModule.SaveLighting(tx, null, new(code, Prop(p, "poleRef", "ref"), Prop(p, "lampRef"), Prop(p, "poleType") ?? "other", Prop(p, "lampTech") ?? "other", int.TryParse(Prop(p, "powerW"), out var w) ? w : null, commune, null, at![1], at[0], "MANUAL", null, null, notes, null, null, null)),
                        _ => AssetModule.SaveGreen(tx, null, new(code, ar, fr, type ?? "green_area", commune, null, Prop(p, "vegetation"), null, null, notes, null)),
                    };
                    id = JsonDocument.Parse(doc).RootElement.GetProperty("id").GetString()!;
                    if (layer == "green") tx.Exec("UPDATE ops.green_spaces SET geom = $2::geometry WHERE id = $1::uuid", id, geom);
                }
                CartographyModule.Save(tx, layer, Guid.Parse(id), quality); ids.Add(id); tx.Exec("RELEASE SAVEPOINT one");
            }
            catch (Exception e) when (e is OpsException or PgException)
            {
                tx.Exec("ROLLBACK TO SAVEPOINT one"); var known = e as OpsException ?? Errors.From((PgException)e) ?? new OpsException("GEOM_INVALID");
                errors.Add(new { index = i, code = known.Code, @params = known.Params });
            }
        }
        var keep = r.DryRun != true && (errors.Count == 0 || r.SkipInvalid == true);
        if (!keep) tx.Exec("ROLLBACK TO SAVEPOINT whole");
        return JsonSerializer.Serialize(new { total = list.Length, valid = ids.Count, saved = keep ? ids.Count : 0, errors = errors.Take(200), ids = keep ? ids : [] });
    }
}
