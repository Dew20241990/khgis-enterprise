using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class ContainerModule
{
    private const int MaxBatch = 500;
    public sealed record Batch(int Count, string? Type, int CapacityL, string? Material, string? CommuneId, string? Notes);
    public sealed record Ids(Guid[]? TargetIds);
    public sealed record QrRequest(string? TargetType, Guid[]? TargetIds);
    public sealed record Printed(string[]? Codes);
    public sealed record Distribution(Guid[]? TargetIds, DateOnly? Date, string? To, string? Neighborhood);
    public sealed record Installation(double? Lat, double? Lng, string? LocationSource, DateOnly? Date, string? Neighborhood, Guid? TeamId, int[]? CollectionDays);
    public sealed record Survey(string? Type, int CapacityL, string? Material, string? CommuneId, double? Lat, double? Lng, string? LocationSource, DateOnly? SurveyedOn, string? Neighborhood, string? Notes);
    public sealed record StatusChange(string? Status, string? Reason);
    public sealed record Replacement(Guid NewContainerId, string? Reason);

    private static Guid[] Some(Guid[]? ids) => ids is { Length: > 0 and <= MaxBatch } ? ids.Distinct().ToArray() : throw new OpsException("BATCH_SIZE", ("max", MaxBatch));
    private static string List(Tx tx, IEnumerable<Guid> ids) => tx.Scalar("SELECT coalesce(jsonb_agg(doc ORDER BY doc->>'code'), '[]') FROM api.containers WHERE id = ANY ($1::text[])", ids)!;

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/containers", (Batch r, HttpContext c) => c.Command("container.manage", "create", tx =>
        {
            if (r.Count is < 1 or > MaxBatch) throw new OpsException("BATCH_SIZE", ("max", MaxBatch));
            var ids = tx.Many("INSERT INTO ops.containers (type, capacity_l, material, commune_id, notes) SELECT $2,$3::int,$4,$5,$6 FROM generate_series(1, $1::int) RETURNING id", r.Count, Check.Of(r.Type, "type", "wheeled_bin", "metal_skip", "underground", "sorting", "other"), r.CapacityL, Check.Of(r.Material, "material", "hdpe", "galvanized", "steel", "other"), Check.Text(r.CommuneId, "communeId"), Check.Opt(r.Notes, "notes")).Select(x => x.Id("id"));
            return List(tx, ids);
        }));
        // A container already in the street: recorded where it was seen, in service, without any invented delivery.
        api.MapPost("/containers/survey", (Survey r, HttpContext c) => c.Command("container.manage", "survey", tx =>
        {
            var p = Check.Point(r.Lat, r.Lng) ?? throw new OpsException("LOCATION_REQUIRED");
            if (r.SurveyedOn is null || !tx.Is("SELECT $1::date <= current_date", r.SurveyedOn)) throw new OpsException("INVALID_VALUE", ("field", "surveyedOn"));
            return tx.Doc("containers", tx.Scalar("INSERT INTO ops.containers (type, capacity_l, material, commune_id, geom, location_source, surveyed_on, neighborhood, notes, status, sector_id) VALUES ($1,$2,$3,$4,$5::geometry,$6,$7,$8,$9,'ACTIVE',(SELECT id FROM ops.sectors WHERE id = ops.sector_at($5::geometry) AND commune_id = $4)) RETURNING id",
                Check.Of(r.Type, "type", "wheeled_bin", "metal_skip", "underground", "sorting", "other"), r.CapacityL, Check.Of(r.Material, "material", "hdpe", "galvanized", "steel", "other"), Check.Text(r.CommuneId, "communeId", 60), p, Check.Source(p, r.LocationSource), r.SurveyedOn, Check.Opt(r.Neighborhood, "neighborhood", 200), Check.Opt(r.Notes, "notes"))!);
        }));
        api.MapPost("/qr-codes", (QrRequest r, HttpContext c) => c.Command(r.TargetType == "container" ? "container.manage" : "asset.manage", "qr", tx =>
        {
            var (table, column) = r.TargetType switch { "container" => ("containers", "container_id"), "lighting" => ("lighting_assets", "lighting_id"), "green" => ("green_spaces", "green_id"), _ => throw new OpsException("INVALID_VALUE", ("field", "targetType")) };
            var ids = Some(r.TargetIds);
            if (tx.Exec($"INSERT INTO ops.qr_codes (code, {column}, created_by) SELECT code, id, $2 FROM ops.{table} WHERE id = ANY ($1::uuid[]) AND code ~ '^OU-NAD-(KH|EP|EV)-\\d{{3,}}$'", ids, tx.Me.Id) != ids.Length) throw new OpsException("INVALID_REFERENCE");
            if (table == "containers") tx.Exec("UPDATE ops.containers SET status = 'QR_GENERATED' WHERE id = ANY ($1::uuid[]) AND surveyed_on IS NULL", ids);
            return tx.Scalar("SELECT jsonb_agg(doc ORDER BY id) FROM api.\"qrCodes\" WHERE (doc->>'targetId')::uuid = ANY ($1::uuid[])", ids)!;
        }));
        api.MapPost("/qr-codes/printed", (Printed r, HttpContext c) => c.Command(c.Me().Can("container.manage") ? "container.manage" : "asset.manage", "print", tx =>
        {
            var codes = (r.Codes ?? []).Distinct().ToArray();
            if (codes.Length is 0 or > MaxBatch || tx.Exec("UPDATE ops.qr_codes SET print_count = print_count + 1, last_printed_at = now() WHERE code = ANY ($1::text[])", (object)codes) != codes.Length) throw new OpsException("INVALID_REFERENCE");
            return "{}";
        }));
        api.MapPost("/containers/ready", (Ids r, HttpContext c) => c.Command("container.manage", "status", tx =>
        {
            var ids = Some(r.TargetIds);
            if (tx.One("SELECT c.code FROM ops.containers c LEFT JOIN ops.qr_codes q ON q.container_id = c.id WHERE c.id = ANY ($1::uuid[]) AND coalesce(q.print_count, 0) = 0 LIMIT 1", ids) is { } bad) throw new OpsException("LABEL_NOT_PRINTED", ("code", bad[0]));
            tx.Exec("UPDATE ops.containers SET status = 'READY_FOR_DISTRIBUTION' WHERE id = ANY ($1::uuid[])", ids);
            return List(tx, ids);
        }));
        api.MapPost("/containers/distribute", (Distribution r, HttpContext c) => c.Command("container.deploy", "distribute", tx =>
        {
            var ids = Some(r.TargetIds);
            if (r.Date is null || !tx.Is("SELECT $1::date <= current_date", r.Date)) throw new OpsException("INVALID_VALUE", ("field", "distributedOn"));
            tx.Exec("UPDATE ops.containers SET status='DISTRIBUTED', distributed_on=$2, distributed_to=$3, neighborhood=$4 WHERE id = ANY ($1::uuid[])", ids, r.Date, Check.Text(r.To, "distributedTo", 200), Check.Opt(r.Neighborhood, "neighborhood", 200));
            return List(tx, ids);
        }));
        api.MapPost("/containers/{id:guid}/install", (Guid id, Installation r, HttpContext c) => c.Command("container.deploy", "install", tx =>
        {
            var k = tx.Lock("containers", id);
            var p = Check.Point(r.Lat, r.Lng) ?? throw new OpsException("LOCATION_REQUIRED");
            if (r.Date is null || !tx.Is("SELECT $1::date <= current_date AND $1::date >= coalesce($2::date, $1::date)", r.Date, k["distributed_on"])) throw new OpsException("INVALID_VALUE", ("field", "installedOn"));
            AssetModule.TeamOf(tx, r.TeamId, "cleanliness");
            tx.Exec("UPDATE ops.containers c SET status='INSTALLED', geom=$2::geometry, location_source=$3, installed_on=$4, neighborhood=coalesce(nullif($5, ''), neighborhood), team_id=$6, collection_days=$7, sector_id=ops.sector_at($2::geometry), commune_id=coalesce((SELECT commune_id FROM ops.sectors WHERE id = ops.sector_at($2::geometry)), c.commune_id) WHERE id=$1",
                id, p, Check.Source(p, r.LocationSource), r.Date, Check.Opt(r.Neighborhood, "neighborhood", 200), r.TeamId, (r.CollectionDays ?? []).Where(d => d is >= 0 and <= 6).Distinct().Order());
            return tx.Doc("containers", id);
        }));
        api.MapPost("/containers/{id:guid}/activate", (Guid id, HttpContext c) => c.Command("container.deploy", "activate", tx => { tx.Lock("containers", id); tx.Exec("UPDATE ops.containers SET status='ACTIVE' WHERE id=$1", id); return tx.Doc("containers", id); }));
        api.MapPost("/containers/{id:guid}/status", (Guid id, StatusChange r, HttpContext c) => c.Command(r.Status == "RETIRED" ? "container.manage" : "container.deploy", "status", tx =>
        {
            tx.Lock("containers", id);
            tx.Exec("UPDATE ops.containers SET status=$2, notes=$3 WHERE id=$1", id, Check.Of(r.Status, "status", "MAINTENANCE", "DAMAGED", "MISSING", "RETIRED"), Check.Reason(r.Reason));
            return tx.Doc("containers", id);
        }));
        api.MapPost("/containers/{id:guid}/replace", (Guid id, Replacement r, HttpContext c) => c.Command("container.manage", "replace", tx =>
        {
            tx.Lock("containers", id);
            if (id == r.NewContainerId || tx.Lock("containers", r.NewContainerId)["status"] is not ("READY_FOR_DISTRIBUTION" or "DISTRIBUTED")) throw new OpsException("INVALID_REFERENCE");
            tx.Exec("UPDATE ops.containers SET status='REPLACED', replaced_by_id=$2, notes=$3 WHERE id=$1", id, r.NewContainerId, Check.Reason(r.Reason));
            return tx.Doc("containers", id);
        }));
    }
}
