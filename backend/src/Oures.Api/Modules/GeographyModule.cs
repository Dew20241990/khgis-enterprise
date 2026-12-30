using System.Text.Json;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class GeographyModule
{
    public sealed record SectorCreate(string? Code, string? NameAr, string? NameFr, string? CommuneId, Guid? ManagerId, JsonElement? Geometry, string? Source, bool? AcceptOverlap);
    public sealed record SectorUpdate(string? NameAr, string? NameFr, Guid? ManagerId, string? Status, string? Version);
    public sealed record BoundaryUpdate(JsonElement? Geometry, int GeometryVersion, string? Reason, bool? AcceptOverlap);
    public sealed record Part(string? Code, string? NameAr, string? NameFr);
    public sealed record Split(double[][]? Line, Part[]? Parts);
    public sealed record Merge(Guid[]? SectorIds, Part? Part);
    public sealed record CommuneImport(JsonElement? Geometry, string? Source, string? FileName, bool? Verified);
    public sealed record Withdrawal(string? Reason);
    public sealed record Membership(string? Source);

    /// <summary>Validated WGS 84 area as EWKT, on a 1 cm grid so shared borders match exactly.</summary>
    public static string Area(Tx tx, JsonElement? g)
    {
        if (g is not { ValueKind: JsonValueKind.Object } o || !o.TryGetProperty("type", out var t) || t.GetString() is not ("Polygon" or "MultiPolygon")) throw new OpsException("GEOM_INVALID");
        var r = tx.One("SELECT ST_IsValid(x) ok, ST_IsEmpty(x) OR ST_Area(x) = 0 empty, ST_XMin(x) >= -180 AND ST_XMax(x) <= 180 AND ST_YMin(x) >= -90 AND ST_YMax(x) <= 90 inside FROM (SELECT ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) x) q", o.GetRawText())!;
        if (r["inside"] != "t") throw new OpsException("IMPORT_CRS");
        if (r["ok"] != "t") throw new OpsException("GEOM_SELF_INTERSECT");
        if (r["empty"] != "f") throw new OpsException("GEOM_EMPTY");
        return tx.Scalar("SELECT ST_AsEWKT(ST_Multi(ST_CollectionExtract(ST_ReducePrecision(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 0.0000001), 3)), 15)", o.GetRawText()) ?? throw new OpsException("GEOM_EMPTY");
    }
    private static Guid Insert(Tx tx, string? code, string? ar, string? fr, string? commune, object? manager, string geom, string? source, bool accept) =>
        Guid.Parse(tx.Scalar("INSERT INTO ops.sectors (code, name_ar, name_fr, commune_id, manager_id, geom, source, overlap_accepted) VALUES ($1,$2,$3,$4,$5::uuid,$6::geometry,$7,$8) RETURNING id",
            string.IsNullOrWhiteSpace(code) ? tx.Ref("SEC", 3) : Check.Text(code, "code", 40), Check.Text(ar, "nameAr", 120), Check.Opt(fr, "nameFr", 120), commune ?? throw new OpsException("REQUIRED", ("field", "communeId")), manager, geom, Check.Text(source, "source", 200), accept)!);
    private static void Supersede(Tx tx, Guid[] ids)
    {
        tx.Action("supersede");
        tx.Exec("UPDATE ops.sectors SET status = 'SUPERSEDED' WHERE id = ANY ($1::uuid[])", ids);
        tx.Action("end");
        tx.Exec("UPDATE ops.sector_assignments SET status = CASE WHEN start_date >= current_date THEN 'CANCELLED' ELSE 'ENDED' END, end_date = CASE WHEN start_date >= current_date THEN end_date ELSE current_date - 1 END WHERE sector_id = ANY ($1::uuid[]) AND status = 'ACTIVE' AND (end_date IS NULL OR end_date >= current_date)", ids);
    }
    /// <summary>Assets and unfinished orders follow the new boundaries; finished operations keep the sector they were recorded with.</summary>
    private static void Relocate(Tx tx, Guid[] ids)
    {
        tx.Action("relocate");
        foreach (var (table, column) in new[] { ("collection_points", "point_id"), ("containers", "container_id"), ("lighting_assets", "lighting_id") })
        {
            tx.Exec($"UPDATE ops.{table} SET sector_id = ops.sector_at(geom) WHERE (sector_id = ANY ($1::uuid[]) OR geom && (SELECT ST_Union(geom) FROM ops.sectors WHERE id = ANY ($1::uuid[]) OR id IN (SELECT sector_id FROM ops.sector_parents WHERE parent_id = ANY ($1::uuid[])))) AND (geom IS NOT NULL OR EXISTS (SELECT 1 FROM ops.sectors s WHERE s.id = sector_id AND s.status = 'SUPERSEDED')) AND sector_id IS DISTINCT FROM ops.sector_at(geom)", ids);
            tx.Exec($"UPDATE ops.work_orders o SET sector_id = s.id, sector_code = s.code, sector_version = s.geometry_version FROM ops.{table} x JOIN ops.sectors s ON s.id = x.sector_id WHERE x.id = o.{column} AND o.sector_id = ANY ($1::uuid[]) AND o.sector_id <> s.id AND o.status IN ('REPORTED','VALIDATED','ORDERED','ASSIGNED','IN_PROGRESS')", ids);
        }
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/sectors", (SectorCreate r, HttpContext c) => c.Command("sector.manage", "create", tx =>
        {
            var id = Insert(tx, r.Code, r.NameAr, r.NameFr, r.CommuneId, r.ManagerId, Area(tx, r.Geometry), r.Source, r.AcceptOverlap == true);
            Relocate(tx, [id]);
            return tx.Doc("sectors", id);
        }));
        api.MapPut("/sectors/{id:guid}", (Guid id, SectorUpdate r, HttpContext c) => c.Command("sector.manage", "update", tx =>
        {
            PeopleModule.Fresh(tx, "sectors", id, r.Version);
            tx.Exec("UPDATE ops.sectors SET name_ar=$2, name_fr=$3, manager_id=$4, status=$5 WHERE id=$1", id, Check.Text(r.NameAr, "nameAr", 120), Check.Opt(r.NameFr, "nameFr", 120), r.ManagerId, Check.Of(r.Status, "status", "ACTIVE", "INACTIVE"));
            return tx.Doc("sectors", id);
        }));
        api.MapPut("/sectors/{id:guid}/boundary", (Guid id, BoundaryUpdate r, HttpContext c) => c.Command("sector.manage", "boundary", tx =>
        {
            tx.Lock("sectors", id);
            tx.Set("ops.reason", Check.Reason(r.Reason));
            tx.Exec("UPDATE ops.sectors SET geom=$2::geometry, geometry_version=$3, overlap_accepted=$4 WHERE id=$1", id, Area(tx, r.Geometry), r.GeometryVersion + 1, r.AcceptOverlap == true);
            Relocate(tx, [id]);
            return tx.Doc("sectors", id);
        }));
        api.MapPost("/sectors/{id:guid}/split", (Guid id, Split r, HttpContext c) => c.Command("sector.manage", "derive", tx =>
        {
            var s = tx.Lock("sectors", id);
            if (s["status"] != "ACTIVE") throw new OpsException("SECTOR_NOT_ACTIVE", ("code", s["code"]));
            if (r.Parts is not { Length: 2 } || r.Line is not { Length: >= 2 } || r.Line.Any(p => p.Length != 2)) throw new OpsException("SPLIT_LINE");
            var line = "SRID=4326;LINESTRING(" + string.Join(",", r.Line.Select(p => Check.Point(p[1], p[0])!["SRID=4326;POINT(".Length..^1])) + ")";
            var parts = tx.Many("SELECT ST_AsEWKT(ST_Multi(ST_ReducePrecision(d.geom, 0.0000001)), 15) FROM ST_Dump(ST_CollectionExtract(ST_Split((SELECT ST_GeometryN(geom, 1) FROM ops.sectors WHERE id = $1 AND ST_NumGeometries(geom) = 1), $2::geometry), 3)) d", id, line);
            if (parts.Count != 2) throw new OpsException("SPLIT_LINE");
            Supersede(tx, [id]);
            tx.Action("derive");
            var made = parts.Select((g, i) => Insert(tx, r.Parts[i].Code, r.Parts[i].NameAr, r.Parts[i].NameFr, s["commune_id"], s["manager_id"], g[0]!, s["source"], false)).ToArray();
            tx.Exec("INSERT INTO ops.sector_parents SELECT unnest($1::uuid[]), $2", made, id);
            Relocate(tx, [id]);
            return $"[{string.Join(",", made.Select(m => tx.Doc("sectors", m)))}]";
        }));
        api.MapPost("/sectors/merge", (Merge r, HttpContext c) => c.Command("sector.manage", "derive", tx =>
        {
            var ids = (r.SectorIds ?? []).Distinct().Order().ToArray();
            if (ids.Length < 2) throw new OpsException("MERGE_COUNT");
            var all = ids.Select(i => tx.Lock("sectors", i)).ToList();
            if (all.FirstOrDefault(s => s["status"] != "ACTIVE") is { } off) throw new OpsException("SECTOR_NOT_ACTIVE", ("code", off["code"]));
            if (all.Select(s => s["commune_id"]).Distinct().Count() > 1) throw new OpsException("MERGE_COMMUNE");
            var g = tx.One("SELECT ST_NumGeometries(g) n, ST_AsEWKT(g, 15) t FROM (SELECT ST_Multi(ST_Union(geom, 0.0000001)) g FROM ops.sectors WHERE id = ANY ($1::uuid[])) q", ids)!;
            if (g["n"] != "1") throw new OpsException("MERGE_NOT_ADJACENT");
            Supersede(tx, ids);
            tx.Action("derive");
            var id = Insert(tx, r.Part?.Code, r.Part?.NameAr, r.Part?.NameFr, all[0]["commune_id"], all[0]["manager_id"], g["t"]!, all[0]["source"], false);
            tx.Exec("INSERT INTO ops.sector_parents SELECT $1, unnest($2::uuid[])", id, ids);
            Relocate(tx, ids);
            return tx.Doc("sectors", id);
        }));
        api.MapGet("/communes/{id}/uncovered", (string id, HttpContext c) => Http.Json(c.Query("ops.view", tx =>
            tx.Scalar("SELECT jsonb_build_object('hasBoundary', EXISTS (SELECT 1 FROM geo.commune_boundaries WHERE commune_id = $1 AND status <> 'REPLACED'), 'areaM2', round(coalesce(ST_Area(g::geography), 0)), 'geometry', api.gj(g)) FROM (SELECT ops.uncovered_area($1) g) q", id)!)));
        api.MapPut("/communes/{id}/boundary", (string id, CommuneImport r, HttpContext c) => c.Command("geo.import", "import", tx =>
        {
            if (!tx.Is("SELECT EXISTS (SELECT 1 FROM geo.communes WHERE id = $1)", id)) throw new OpsException("NOT_FOUND");
            var geom = Area(tx, r.Geometry);
            tx.Exec("UPDATE geo.commune_boundaries SET status = 'REPLACED' WHERE commune_id = $1 AND status <> 'REPLACED'", id);
            var made = tx.Scalar("INSERT INTO geo.commune_boundaries (commune_id, geom, source, file_name, status, imported_by) VALUES ($1,$2::geometry,$3,$4,$5,$6) RETURNING id", id, geom, Check.Text(r.Source, "source", 300), Check.Opt(r.FileName, "fileName", 200), r.Verified == true ? "VERIFIED" : "PENDING", tx.Me.Id)!;
            CartographyModule.Save(tx, "communeBoundaries", Guid.Parse(made), new(r.Verified == true ? "VERIFIED_OFFICIAL" : "UNVERIFIED", r.Source, null, null, null, r.Verified == true ? r.Source : ""));
            return tx.Doc("communeBoundaries", made);
        }));
        api.MapPost("/communes/{id}/boundary/archive", (string id, Withdrawal r, HttpContext c) => c.Command("geo.import", "archive", tx =>
        {
            if (tx.Exec("UPDATE geo.commune_boundaries SET status = 'REPLACED', withdrawn_reason = $2 WHERE commune_id = $1 AND status <> 'REPLACED'", id, Check.Reason(r.Reason)) == 0) throw new OpsException("NOT_FOUND");
            return tx.Doc("communes", id);
        }));
        api.MapPost("/communes/{id}/confirm", (string id, Membership r, HttpContext c) => c.Command("geo.import", "validate", tx =>
        {
            if (tx.Exec("UPDATE geo.communes SET membership_status = 'CONFIRMED', membership_source = $2 WHERE id = $1", id, Check.Text(r.Source, "source", 300)) == 0) throw new OpsException("NOT_FOUND");
            return tx.Doc("communes", id);
        }));
    }
}
