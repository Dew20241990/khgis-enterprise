using Microsoft.AspNetCore.Http.Features;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class FieldModule
{
    public static readonly Dictionary<string, string[]> Operations = new()
    {
        ["cleanliness"] = ["collection", "cleanup", "street_cleaning", "washing", "container_repair", "inspection"],
        ["lighting"] = ["lamp_replacement", "pole_replacement", "repair", "installation", "inspection"],
        ["green"] = ["irrigation", "pruning", "cleaning", "planting", "maintenance", "inspection"],
        ["fleet"] = ["repair", "servicing", "tyres", "inspection"],
    };
    private static readonly string[] NeedPhotos = ["cleanup", "lamp_replacement", "pole_replacement", "repair", "installation", "pruning", "planting", "maintenance", "container_repair"];
    /// <summary>Kind of target → table and column in work_orders / interventions.</summary>
    public static readonly Dictionary<string, (string Table, string Column)> Targets = new()
    {
        ["point"] = ("collection_points", "point_id"), ["container"] = ("containers", "container_id"), ["lighting"] = ("lighting_assets", "lighting_id"), ["green"] = ("green_spaces", "green_id"),
        ["vehicle"] = ("vehicles", "vehicle_id"), ["equipment"] = ("equipment", "equipment_id"), ["sector"] = ("sectors", "target_sector_id"),
    };
    public sealed record Location(double? Lat, double? Lng, string? Source, double? AccuracyM);
    public sealed record Report(Guid ClientKey, string? Activity, string? OpType, string? Outcome, string? TargetType, Guid? TargetId, Guid? SectorId, DateTimeOffset? PerformedAt, Location? Location, string? Notes, Guid? BeforePhotoId, Guid? AfterPhotoId, bool? QrScanned);
    public sealed record Context(Guid? TourId = null, Guid? OrderId = null, Guid? TeamId = null, Guid? EmployeeId = null);
    public sealed record Decision(bool Accept, string? Reason);

    public static Guid Record(Tx tx, Report r, Context x)
    {
        var activity = r.Activity ?? "";
        if (!Operations.TryGetValue(activity, out var ops) || !ops.Contains(r.OpType)) throw new OpsException("OPERATION_TYPE");
        if (r.ClientKey == Guid.Empty) throw new OpsException("REQUIRED", ("field", "clientKey"));
        var outcome = Check.Of(r.Outcome ?? "DONE", "outcome", "DONE", "PARTIAL", "NOT_DONE", "INACCESSIBLE");
        if (outcome is "DONE" or "PARTIAL" && NeedPhotos.Contains(r.OpType) && (r.BeforePhotoId is null || r.AfterPhotoId is null)) throw new OpsException("PHOTO_REQUIRED");
        if (r.BeforePhotoId is not null && r.BeforePhotoId == r.AfterPhotoId) throw new OpsException("PHOTO_SAME");
        foreach (var f in new[] { r.BeforePhotoId, r.AfterPhotoId })
            if (f is not null && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.files WHERE id = $1::uuid AND uploaded_by = $2 AND media_type LIKE 'image/%')", f, tx.Me.Id)) throw new OpsException("PHOTO_MISSING");

        var point = Check.Point(r.Location?.Lat, r.Location?.Lng);
        string? sector = null; var column = "point_id"; Guid? target = null;
        if (r.TargetType is not null)
        {
            if (r.TargetType == "sector" || !Targets.TryGetValue(r.TargetType, out var t)) { if (r.TargetType != "sector") throw new OpsException("INVALID_VALUE", ("field", "targetType")); sector = r.TargetId?.ToString(); }
            else
            {
                target = r.TargetId ?? throw new OpsException("REQUIRED", ("field", "targetId")); column = t.Column;
                var row = MapModule.Live(t.Table, tx.Lock(t.Table, target.Value));
                if (r.TargetType is not ("vehicle" or "equipment")) sector = row["sector_id"];
                if (r.TargetType == "container" && !(r.OpType is "collection" or "washing" ? new[] { "INSTALLED", "ACTIVE" } : ["INSTALLED", "ACTIVE", "MAINTENANCE", "DAMAGED", "MISSING"]).Contains(row["status"])) throw new OpsException("CONTAINER_NOT_IN_SERVICE", ("code", row["code"]));
            }
        }
        else if (point is null && r.SectorId is null) throw new OpsException("LOCATION_REQUIRED");
        sector ??= r.SectorId?.ToString() ?? (point is null ? null : tx.Scalar("SELECT ops.sector_at($1::geometry)", point));

        var at = r.PerformedAt ?? DateTimeOffset.UtcNow;
        if (at > DateTimeOffset.UtcNow.AddMinutes(5)) throw new OpsException("INVALID_VALUE", ("field", "performedAt"));
        if (target is not null && x.OrderId is null && tx.Is("SELECT EXISTS (SELECT 1 FROM ops.interventions WHERE target_id = $1::uuid AND op_type = $2 AND submitted_by = $3 AND status <> 'REJECTED' AND client_key <> $5 AND abs(extract(epoch FROM performed_at - $4::timestamptz)) < 600)", target, r.OpType, tx.Me.Id, at, r.ClientKey)) throw new OpsException("DUPLICATE_SUBMISSION");
        var employee = x.EmployeeId ?? tx.Me.EmployeeId;
        var team = x.TeamId?.ToString() ?? (employee is null ? null : tx.Scalar("SELECT t.id FROM ops.teams t JOIN ops.team_members m ON m.team_id = t.id WHERE m.employee_id = $1::uuid AND t.status = 'ACTIVE' AND ($2 = 'fleet' OR t.activity = $2) ORDER BY t.code LIMIT 1", employee, activity));
        var s = sector is null ? null : tx.One("SELECT code, geometry_version, ops.responsible_team(id, $2, current_date) AS team FROM ops.sectors WHERE id = $1::uuid", sector, activity) ?? throw new OpsException("INVALID_REFERENCE");
        tx.Action("submit");
        var id = Guid.Parse(tx.Scalar($"INSERT INTO ops.interventions (ref, client_key, activity, op_type, outcome, {column}, tour_id, work_order_id, sector_id, sector_code, sector_version, team_id, employee_id, outside_assignment, performed_at, submitted_by, geom, location_source, accuracy_m, qr_scanned, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::geometry,$18,$19,$20,$21) RETURNING id",
            tx.Ref($"INT-{DateTime.UtcNow.Year}", 6), r.ClientKey, activity, r.OpType, outcome, target, x.TourId, x.OrderId, sector, s?["code"] ?? "", s?["geometry_version"], team, employee, s?["team"] is { } resp && resp != team, at, tx.Me.Id, point, Check.Source(point, r.Location?.Source), point is null ? null : r.Location?.AccuracyM, r.QrScanned == true, Check.Opt(r.Notes, "notes"))!);
        foreach (var (stage, f) in new[] { ("BEFORE", r.BeforePhotoId), ("AFTER", r.AfterPhotoId) })
            if (f is not null) tx.Exec("INSERT INTO ops.intervention_evidence (intervention_id, stage, file_id) VALUES ($1,$2,$3)", id, stage, f);
        return id;
    }
    public static void Participant(Tx tx, IEnumerable<string?> employees) { if (tx.Me.EmployeeId is { } me && employees.Contains(me.ToString())) throw new OpsException("SELF_APPROVAL"); }
    public static void Verified(Tx tx, Row i)
    {
        if (i["outcome"] != "DONE" || i["point_id"] is null || i["op_type"] != "cleanup") return;
        tx.Action("resolve");
        tx.Exec("UPDATE ops.collection_points SET spot_state = 'RESOLVED', resolved_at = $2 WHERE id = $1 AND spot_state = 'OPEN'", i["point_id"], i["performed_at"]);
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/files", async (string category, DateTimeOffset? capturedAt, HttpContext c, FileStore store, Db db) =>
        {
            var me = c.Me();
            Check.Of(category, "category", "BEFORE", "AFTER", "ASSET", "MAINTENANCE", "DOCUMENT");
            if (!new[] { "field.submit", "tour.operate", "waste.record", "point.manage", "asset.manage", "order.execute" }.Any(me.Can)) throw new OpsException("FORBIDDEN");
            if (c.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit) limit.MaxRequestBodySize = FileStore.MaxBytes + 1;
            var f = await store.Save(c.Request.Body, category == "DOCUMENT", c.RequestAborted);
            try
            {
                return Results.Ok(db.Run(me, c.Ip(), c.TraceIdentifier, tx =>
                {
                    tx.Action("upload");
                    var id = tx.Scalar("INSERT INTO ops.files (storage_key, media_type, bytes, sha256, category, captured_at, uploaded_by) VALUES ($1,$2,$3,$4::bytea,$5,$6,$7) RETURNING id", f.Key, f.Media, f.Bytes, f.Sha, category, capturedAt > DateTimeOffset.UtcNow.AddMinutes(5) ? null : capturedAt, me.Id);
                    return new { id, mediaType = f.Media, bytes = f.Bytes };
                }));
            }
            catch { store.Discard(f.Key); throw; }
        });
        api.MapGet("/files/{id:guid}", (Guid id, HttpContext c, FileStore store) =>
        {
            var f = c.Query("ops.view", tx => tx.One("SELECT storage_key, media_type FROM ops.files WHERE id = $1", id)) ?? throw new OpsException("NOT_FOUND");
            var path = store.Find(f.Str("storage_key")) ?? throw new OpsException("PHOTO_MISSING");
            c.Response.Headers.CacheControl = "private, max-age=86400";
            return Results.File(path, f["media_type"], f["media_type"] == "application/pdf" ? $"{id}.pdf" : null);
        });
        api.MapPost("/interventions", (Report r, HttpContext c) => c.Command("field.submit", "submit", tx => tx.Doc("interventions", Record(tx, r, new Context()))));
        api.MapPost("/interventions/{id:guid}/verify", (Guid id, Decision r, HttpContext c) => c.Command("field.verify", r.Accept ? "verify" : "reject", tx =>
        {
            var i = tx.Lock("interventions", id);
            if (i["work_order_id"] is not null || i["status"] != "SUBMITTED") throw new OpsException("INVALID_TRANSITION");
            Participant(tx, [i["employee_id"]]);
            tx.Exec("UPDATE ops.interventions SET status=$2, verified_by=$3, verified_at=now(), reject_reason=$4 WHERE id=$1", id, r.Accept ? "VERIFIED" : "REJECTED", tx.Me.Id, r.Accept ? "" : Check.Reason(r.Reason));
            if (r.Accept) Verified(tx, i); else ReadModule.Notify(tx, i["employee_id"], "rejected", "warning", i.Str("ref"), "/field");
            return tx.Doc("interventions", id);
        }));
    }
}
