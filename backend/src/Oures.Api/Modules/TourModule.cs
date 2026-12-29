using System.Text.Json;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class TourModule
{
    public sealed record Plan(DateOnly? Date, Guid SectorId, string? PlannedDeparture, Guid[]? PointIds, JsonElement? Route, string? Destination, string? WasteType, string? Notes);
    public sealed record Crew(Guid VehicleId, Guid DriverId, Guid TeamId, Guid LeaderId, Guid[]? MemberIds);
    public sealed record Waste(string? Kind, decimal? Quantity, string? Unit, decimal? GrossT, decimal? TareT, string? WeighbridgeRef, string? Destination, DateTimeOffset? At, Guid? PhotoId);
    public sealed record Incident(string? Type, string? Note, Guid? ReplacementVehicleId);
    public sealed record ReasonBody(string? Reason);

    private static void Status(Row t, params string[] allowed)
    {
        if (t["status"] == "CLOSED") throw new OpsException("ALREADY_CLOSED", ("ref", t["ref"]));
        if (!allowed.Contains(t["status"])) throw new OpsException("INVALID_TRANSITION");
    }
    private static void CheckVehicle(Tx tx, object vehicle, Row t)
    {
        var v = tx.Lock("vehicles", Guid.Parse(vehicle.ToString()!));
        if (v["status"] != "OPERATIONAL") throw new OpsException("VEHICLE_UNAVAILABLE", ("code", v["code"]));
        Busy(tx, "vehicle_id", v, t, "VEHICLE_BUSY");
    }
    private static void CheckDriver(Tx tx, object driver, Row t)
    {
        var d = tx.Lock("employees", Guid.Parse(driver.ToString()!));
        if (d["function"] != "driver" || d["status"] != "ACTIVE") throw new OpsException("DRIVER_FUNCTION");
        Busy(tx, "driver_id", d, t, "DRIVER_BUSY");
    }
    private static void Busy(Tx tx, string column, Row who, Row t, string code)
    {
        var other = tx.Scalar($"SELECT ref FROM ops.collection_tours WHERE {column} = $1 AND id <> $2 AND (status = 'IN_PROGRESS' OR (status = 'ASSIGNED' AND day = $3 AND planned_departure = $4)) LIMIT 1", who["id"], t["id"], t["day"], t["planned_departure"]);
        if (other is not null) throw new OpsException(code, ("code", who["code"]), ("ref", other));
    }
    private static string SavePlan(Tx tx, Guid? id, Plan r)
    {
        var day = r.Date ?? throw new OpsException("REQUIRED", ("field", "date"));
        var s = tx.Lock("sectors", r.SectorId);
        if (s["status"] != "ACTIVE") throw new OpsException("SECTOR_NOT_ACTIVE", ("code", s["code"]));
        string? route = r.Route is { ValueKind: JsonValueKind.Object } g ? g.GetRawText() : null;
        object?[] v = [day, r.SectorId, s["code"], s["geometry_version"], route, Check.Time(r.PlannedDeparture, "plannedDeparture"), Check.Opt(r.Destination, "destination", 200), Check.Of(r.WasteType ?? "household", "wasteType", "household", "bulky", "green", "inert", "mixed"), Check.Opt(r.Notes, "notes")];
        if (id is { } i)
        {
            Status(tx.Lock("collection_tours", i), "PLANNED", "ASSIGNED");
            tx.Exec("UPDATE ops.collection_tours SET day=$1, sector_id=$2, sector_code=$3, sector_version=$4, route=ST_SetSRID(ST_GeomFromGeoJSON($5),4326), planned_departure=$6, destination=$7, waste_type=$8, notes=$9 WHERE id=$10", [.. v, i]);
            tx.Exec("DELETE FROM ops.tour_points WHERE tour_id = $1", i);
        }
        else id = Guid.Parse(tx.Scalar("INSERT INTO ops.collection_tours (day, sector_id, sector_code, sector_version, route, planned_departure, destination, waste_type, notes, ref, created_by) VALUES ($1,$2,$3,$4,ST_SetSRID(ST_GeomFromGeoJSON($5),4326),$6,$7,$8,$9,$10,$11) RETURNING id", [.. v, tx.Ref($"TRN-{day.Year}", 5), tx.Me.Id])!);
        tx.Exec("INSERT INTO ops.tour_points (tour_id, point_id, position) SELECT $1, p, n FROM unnest($2::uuid[]) WITH ORDINALITY x(p, n)", id, (r.PointIds ?? []).Distinct());
        return tx.Doc("tours", id);
    }
    private static IResult Step(HttpContext c, Guid id, string permission, string action, Action<Tx, Row> work) => c.Command(permission, action, tx => { work(tx, tx.Lock("collection_tours", id)); return tx.Doc("tours", id); });

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/tours", (Plan r, HttpContext c) => c.Command("tour.manage", "create", tx => SavePlan(tx, null, r)));
        api.MapPut("/tours/{id:guid}", (Guid id, Plan r, HttpContext c) => c.Command("tour.manage", "update", tx => SavePlan(tx, id, r)));
        api.MapPost("/tours/{id:guid}/assign", (Guid id, Crew r, HttpContext c) => Step(c, id, "tour.manage", "assign", (tx, t) =>
        {
            Status(t, "PLANNED", "ASSIGNED");
            CheckVehicle(tx, r.VehicleId, t); CheckDriver(tx, r.DriverId, t);
            var team = tx.Lock("teams", r.TeamId);
            if (team["activity"] != "cleanliness") throw new OpsException("TEAM_ACTIVITY");
            if (team["status"] != "ACTIVE") throw new OpsException("TEAM_NOT_ACTIVE", ("code", team["code"]));
            var members = (r.MemberIds ?? []).Distinct().ToArray();
            if (!members.Contains(r.LeaderId)) throw new OpsException("LEADER_NOT_MEMBER");
            tx.Exec("UPDATE ops.collection_tours SET vehicle_id=$2, driver_id=$3, team_id=$4, leader_id=$5, status='ASSIGNED' WHERE id=$1", id, r.VehicleId, r.DriverId, r.TeamId, r.LeaderId);
            tx.Exec("DELETE FROM ops.tour_members WHERE tour_id = $1", id);
            tx.Exec("INSERT INTO ops.tour_members SELECT $1, unnest($2::uuid[])", id, members);
            foreach (var e in new[] { r.DriverId, r.LeaderId }.Distinct()) ReadModule.Notify(tx, e, "tour_assigned", "info", $"{t["ref"]} · {t["day"]}", $"/tours/{id}");
        }));
        api.MapPost("/tours/{id:guid}/start", (Guid id, HttpContext c) => Step(c, id, "tour.operate", "start", (tx, t) =>
        {
            Status(t, "ASSIGNED");
            CheckVehicle(tx, t["vehicle_id"]!, t); CheckDriver(tx, t["driver_id"]!, t);
            tx.Exec("UPDATE ops.collection_tours SET status='IN_PROGRESS', actual_departure=now() WHERE id=$1", id);
        }));
        api.MapPost("/tours/{id:guid}/stops", (Guid id, FieldModule.Report r, HttpContext c) => c.Command("tour.operate", "submit", tx =>
        {
            var t = tx.Lock("collection_tours", id);
            if (t["status"] != "IN_PROGRESS") throw new OpsException("TOUR_NOT_STARTED");
            return tx.Doc("interventions", FieldModule.Record(tx, r with { Activity = "cleanliness", SectorId = r.SectorId ?? t.Id("sector_id") }, new(TourId: id, TeamId: t.Id("team_id"), EmployeeId: tx.Me.EmployeeId ?? t.Id("leader_id"))));
        }));
        api.MapPost("/tours/{id:guid}/incidents", (Guid id, Incident r, HttpContext c) => Step(c, id, "tour.operate", "exception", (tx, t) =>
        {
            if (t["status"] != "IN_PROGRESS") throw new OpsException("TOUR_NOT_STARTED");
            var note = Check.Reason(r.Note);
            if (r.ReplacementVehicleId is { } v) { CheckVehicle(tx, v, t); tx.Exec("UPDATE ops.collection_tours SET vehicle_id=$2 WHERE id=$1", id, v); }
            tx.Exec("INSERT INTO ops.tour_exceptions (tour_id, type, note, from_vehicle_id, to_vehicle_id, by_user) VALUES ($1,$2,$3,$4,$5,$6)", id, Check.Of(r.Type, "type", "breakdown", "road_blocked", "weather", "staff", "other"), note, t["vehicle_id"], r.ReplacementVehicleId, tx.Me.Id);
        }));
        api.MapPost("/tours/{id:guid}/waste", (Guid id, Waste r, HttpContext c) => c.Command("waste.record", "unload", tx =>
        {
            Status(tx.Lock("collection_tours", id), "IN_PROGRESS", "COMPLETED");
            var kind = Check.Of(r.Kind, "kind", "ESTIMATED", "MEASURED", "WEIGHBRIDGE");
            var place = Check.Text(r.Destination, "destination", 200); string? ticket = null; var at = r.At ?? DateTimeOffset.UtcNow;
            if (kind == "WEIGHBRIDGE")
            {
                if (string.IsNullOrWhiteSpace(r.WeighbridgeRef) || r.GrossT is null || r.TareT is null || r.TareT <= 0 || r.GrossT <= r.TareT || r.GrossT - r.TareT > 100) throw new OpsException("WEIGHBRIDGE_DATA");
                ticket = tx.Scalar("INSERT INTO ops.weighbridge_records (ticket_ref, destination, gross_t, tare_t, weighed_at, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", r.WeighbridgeRef.Trim(), place, r.GrossT, r.TareT, at, tx.Me.Id);
            }
            else if (r.Quantity is not (> 0 and <= 100)) throw new OpsException("QUANTITY_INVALID");
            return tx.Doc("waste", tx.Scalar("INSERT INTO ops.waste_records (tour_id, kind, quantity, unit, weighbridge_id, destination, at, file_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", id, kind, ticket is null ? r.Quantity : null, ticket is null ? r.Unit ?? "t" : "t", ticket, place, at, r.PhotoId, tx.Me.Id)!);
        }));
        api.MapPost("/tours/{id:guid}/complete", (Guid id, HttpContext c) => Step(c, id, "tour.operate", "complete", (tx, t) =>
        {
            Status(t, "IN_PROGRESS");
            tx.Exec("UPDATE ops.collection_tours SET status='COMPLETED', actual_return=coalesce(actual_return, now()), completed_by=$2, return_reason='' WHERE id=$1", id, tx.Me.Id);
        }));
        api.MapPost("/tours/{id:guid}/verify", (Guid id, HttpContext c) => Step(c, id, "field.verify", "verify", (tx, t) =>
        {
            Status(t, "COMPLETED");
            FieldModule.Participant(tx, [t["driver_id"], t["leader_id"], .. tx.Many("SELECT employee_id FROM ops.tour_members WHERE tour_id = $1", id).Select(x => x[0])]);
            tx.Exec("UPDATE ops.interventions SET status='VERIFIED', verified_by=$2, verified_at=now() WHERE tour_id=$1 AND status='SUBMITTED'", id, tx.Me.Id);
            tx.Exec("UPDATE ops.collection_tours SET status='VERIFIED', verified_by=$2, verified_at=now() WHERE id=$1", id, tx.Me.Id);
        }));
        api.MapPost("/tours/{id:guid}/return", (Guid id, ReasonBody r, HttpContext c) => Step(c, id, "field.verify", "return", (tx, t) =>
        {
            Status(t, "COMPLETED");
            tx.Exec("UPDATE ops.collection_tours SET status='IN_PROGRESS', return_reason=$2 WHERE id=$1", id, Check.Reason(r.Reason));
            ReadModule.Notify(tx, t["leader_id"], "tour_returned", "warning", t.Str("ref"), $"/tours/{id}");
        }));
        api.MapPost("/tours/{id:guid}/close", (Guid id, HttpContext c) => Step(c, id, "tour.manage", "close", (tx, t) =>
        {
            Status(t, "VERIFIED");
            tx.Exec("UPDATE ops.collection_tours SET status='CLOSED', closed_by=$2, closed_at=now() WHERE id=$1", id, tx.Me.Id);
        }));
        api.MapPost("/tours/{id:guid}/cancel", (Guid id, ReasonBody r, HttpContext c) => Step(c, id, "tour.manage", "cancel", (tx, t) =>
        {
            Status(t, "PLANNED", "ASSIGNED", "IN_PROGRESS");
            if (tx.Is("SELECT EXISTS (SELECT 1 FROM ops.interventions WHERE tour_id = $1) OR EXISTS (SELECT 1 FROM ops.waste_records WHERE tour_id = $1)", id)) throw new OpsException("TOUR_HAS_OPERATIONS");
            tx.Exec("UPDATE ops.collection_tours SET status='CANCELLED', cancel_reason=$2 WHERE id=$1", id, Check.Reason(r.Reason));
        }));
    }
}
