using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>Report → validation → work order → assignment → execution → evidence → verification → closure.</summary>
public static class OrderModule
{
    public sealed record Request(string? Activity, string? OpType, string? TargetType, Guid TargetId, string? Title, string? Description, string? Priority, DateOnly? DueDate, string? Origin);
    public sealed record Issue(string? Priority, DateOnly? DueDate);
    public sealed record Assign(Guid TeamId, Guid? EmployeeId);
    public sealed record Work(Guid ClientKey, string? Outcome, Guid? BeforePhotoId, Guid? AfterPhotoId, FieldModule.Location? Location, string? Notes, string? PartsUsed, decimal? CostDa, DateTimeOffset? PerformedAt);
    public sealed record Plan(string? Activity, string? OpType, string? TargetType, Guid TargetId, int EveryDays, DateOnly? NextDate, string? Priority);
    public sealed record PlanStatus(string? Status);

    private static string Priority(string? p) => Check.Of(p, "priority", "critical", "high", "medium", "low");
    private static void Status(Row o, params string[] allowed)
    {
        if (o["status"] == "CLOSED") throw new OpsException("ALREADY_CLOSED", ("ref", o["ref"]));
        if (!allowed.Contains(o["status"])) throw new OpsException("INVALID_TRANSITION");
    }
    private static Guid Insert(Tx tx, Request r, string status, string origin)
    {
        if (!FieldModule.Operations.TryGetValue(r.Activity ?? "", out var ops) || !ops.Contains(r.OpType)) throw new OpsException("OPERATION_TYPE");
        if (!FieldModule.Targets.TryGetValue(r.TargetType ?? "", out var t)) throw new OpsException("INVALID_VALUE", ("field", "targetType"));
        var target = MapModule.Live(t.Table, tx.Lock(t.Table, r.TargetId));
        var s = tx.One("SELECT id, code, geometry_version FROM ops.sectors WHERE id = $1::uuid", r.TargetType switch { "sector" => r.TargetId.ToString(), "vehicle" or "equipment" => null, _ => target["sector_id"] });
        if (tx.Scalar("SELECT ref FROM ops.work_orders WHERE target_id = $1 AND op_type = $2 AND status NOT IN ('VERIFIED','CLOSED','REJECTED','CANCELLED')", r.TargetId, r.OpType) is { } twin) throw new OpsException("DUPLICATE_OPEN_ORDER", ("ref", twin));
        return Guid.Parse(tx.Scalar($"INSERT INTO ops.work_orders (ref, activity, origin, op_type, title, description, {t.Column}, sector_id, sector_code, sector_version, priority, status, due_date, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id",
            tx.Ref($"OT-{DateTime.UtcNow.Year}", 5), r.Activity, origin, r.OpType, Check.Text(r.Title, "title", 200), Check.Opt(r.Description, "description"), r.TargetId, s?["id"], s?["code"] ?? "", s?["geometry_version"], Priority(r.Priority), status, r.DueDate, tx.Me.Id)!);
    }
    /// <summary>A vehicle, tool or container is out of service while it is being repaired.</summary>
    private static void UnderRepair(Tx tx, Row o, bool on)
    {
        if (o["op_type"] == "inspection") return;
        tx.Action("maintenance");
        if (o["vehicle_id"] is { } v) tx.Exec("UPDATE ops.vehicles SET status=$2 WHERE id=$1", v, on ? "MAINTENANCE" : "OPERATIONAL");
        if (o["equipment_id"] is { } e) tx.Exec("UPDATE ops.equipment SET status=$2 WHERE id=$1", e, on ? "MAINTENANCE" : "AVAILABLE");
        if (o["container_id"] is { } c && o["op_type"] == "container_repair") tx.Exec("UPDATE ops.containers SET status=$2 WHERE id=$1 AND status <> $2 AND ($2 = 'MAINTENANCE' OR status = 'MAINTENANCE')", c, on ? "MAINTENANCE" : "ACTIVE");
    }
    /// <summary>Those who only execute may touch only the orders of their own team.</summary>
    private static void Member(Tx tx, Row o)
    {
        if (tx.Me.Can("order.manage") || tx.Me.Can("order.verify")) return;
        if (tx.Me.EmployeeId is not { } me || !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.team_members WHERE team_id = $1 AND employee_id = $2)", o["team_id"], me)) throw new OpsException("NOT_ASSIGNED_TEAM");
    }
    private static IResult Step(HttpContext c, Guid id, string permission, string action, Action<Tx, Row> work) => c.Command(permission, action, tx => { work(tx, tx.Lock("work_orders", id)); return tx.Doc("workOrders", id); });

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/orders", (Request r, HttpContext c) => c.Command("order.report", "report", tx => tx.Doc("workOrders", Insert(tx, r, "REPORTED", r.Origin == "inspection" ? "inspection" : "report"))));
        api.MapPost("/orders/{id:guid}/validate", (Guid id, FieldModule.Decision r, HttpContext c) => Step(c, id, "order.verify", r.Accept ? "validate" : "reject", (tx, o) =>
        {
            Status(o, "REPORTED");
            tx.Exec("UPDATE ops.work_orders SET status=$2, reason=$3 WHERE id=$1", id, r.Accept ? "VALIDATED" : "REJECTED", r.Accept ? "" : Check.Reason(r.Reason));
            if (r.Accept && o["lighting_id"] is { } l && o["op_type"] is not ("inspection" or "installation")) { tx.Action("fault"); tx.Exec("UPDATE ops.lighting_assets SET condition='FAULTY', condition_verified_at=now() WHERE id=$1", l); }
        }));
        api.MapPost("/orders/{id:guid}/issue", (Guid id, Issue r, HttpContext c) => Step(c, id, "order.manage", "issue", (tx, o) => { Status(o, "VALIDATED"); tx.Exec("UPDATE ops.work_orders SET status='ORDERED', priority=$2, due_date=$3 WHERE id=$1", id, Priority(r.Priority), r.DueDate ?? throw new OpsException("REQUIRED", ("field", "dueDate"))); }));
        api.MapPost("/orders/{id:guid}/assign", (Guid id, Assign r, HttpContext c) => Step(c, id, "order.manage", "assign", (tx, o) =>
        {
            Status(o, "ORDERED", "ASSIGNED");
            var t = tx.Lock("teams", r.TeamId);
            if (t["status"] != "ACTIVE") throw new OpsException("TEAM_NOT_ACTIVE", ("code", t["code"]));
            if (o["activity"] != "fleet") AssetModule.TeamOf(tx, r.TeamId, o.Str("activity"));
            var e = r.EmployeeId ?? t.Id("leader_id");
            if (!tx.Is("SELECT EXISTS (SELECT 1 FROM ops.team_members WHERE team_id = $1 AND employee_id = $2)", r.TeamId, e)) throw new OpsException("LEADER_NOT_MEMBER");
            tx.Exec("UPDATE ops.work_orders SET status='ASSIGNED', team_id=$2, employee_id=$3 WHERE id=$1", id, r.TeamId, e);
            ReadModule.Notify(tx, e, "order_assigned", o["priority"] == "critical" ? "critical" : "info", $"{o["ref"]} · {o["title"]}", "/field");
        }));
        api.MapPost("/orders/{id:guid}/start", (Guid id, HttpContext c) => Step(c, id, "order.execute", "start", (tx, o) => { Status(o, "ASSIGNED"); Member(tx, o); UnderRepair(tx, o, true); tx.Action("start"); tx.Exec("UPDATE ops.work_orders SET status='IN_PROGRESS', started_at=now() WHERE id=$1", id); }));
        api.MapPost("/orders/{id:guid}/submit", (Guid id, Work r, HttpContext c) => Step(c, id, "order.execute", "submit", (tx, o) =>
        {
            Status(o, "IN_PROGRESS"); Member(tx, o);
            if (r.CostDa < 0) throw new OpsException("INVALID_VALUE", ("field", "costDa"));
            var (type, _) = FieldModule.Targets.Select(t => (t.Key, t.Value.Column)).First(t => o[t.Column] is not null);
            FieldModule.Record(tx, new(r.ClientKey, o["activity"], o["op_type"], r.Outcome, type, o.Id("target_id"), o.MaybeId("sector_id"), r.PerformedAt, r.Location, r.Notes, r.BeforePhotoId, r.AfterPhotoId, false), new(OrderId: id, TeamId: o.MaybeId("team_id"), EmployeeId: o.MaybeId("employee_id")));
            tx.Exec("UPDATE ops.work_orders SET status='SUBMITTED', submitted_at=now(), submitted_by=$2, reason='' WHERE id=$1", id, tx.Me.Id);
            tx.Exec("INSERT INTO ops.maintenance_records (work_order_id, parts_used, cost_da) VALUES ($1,$2,$3) ON CONFLICT (work_order_id) DO UPDATE SET parts_used = excluded.parts_used, cost_da = excluded.cost_da, recorded_at = now()", id, Check.Opt(r.PartsUsed, "partsUsed"), r.CostDa);
        }));
        api.MapPost("/orders/{id:guid}/verify", (Guid id, FieldModule.Decision r, HttpContext c) => Step(c, id, "order.verify", r.Accept ? "verify" : "return", (tx, o) =>
        {
            Status(o, "SUBMITTED");
            FieldModule.Participant(tx, [o["employee_id"]]);
            if (o["submitted_by"] == tx.Me.Id.ToString()) throw new OpsException("SELF_APPROVAL");
            var i = tx.One("SELECT * FROM ops.interventions WHERE work_order_id = $1 AND status = 'SUBMITTED' FOR UPDATE", id)!;
            var reason = r.Accept ? "" : Check.Reason(r.Reason);
            tx.Exec("UPDATE ops.interventions SET status=$2, verified_by=$3, verified_at=now(), reject_reason=$4 WHERE id=$1", i["id"], r.Accept ? "VERIFIED" : "REJECTED", tx.Me.Id, reason);
            if (!r.Accept) { tx.Exec("UPDATE ops.work_orders SET status='IN_PROGRESS', reason=$2 WHERE id=$1", id, reason); ReadModule.Notify(tx, o["employee_id"], "rejected", "warning", o.Str("ref"), "/field"); return; }
            tx.Exec("UPDATE ops.work_orders SET status='VERIFIED', verified_at=now(), verified_by=$2 WHERE id=$1", id, tx.Me.Id);
            FieldModule.Verified(tx, i);
            if (i["outcome"] != "DONE") return;
            UnderRepair(tx, o, false);
            tx.Action("verify");
            if (o["lighting_id"] is { } l) tx.Exec("UPDATE ops.lighting_assets SET condition='OPERATIONAL', condition_verified_at=now() WHERE id=$1", l);
            if (o["green_id"] is { } g && o["op_type"] != "irrigation") tx.Exec("UPDATE ops.green_spaces SET condition='GOOD' WHERE id=$1", g);
        }));
        api.MapPost("/orders/{id:guid}/close", (Guid id, HttpContext c) => Step(c, id, "order.verify", "close", (tx, o) => { Status(o, "VERIFIED"); tx.Exec("UPDATE ops.work_orders SET status='CLOSED', closed_at=now(), closed_by=$2 WHERE id=$1", id, tx.Me.Id); }));
        api.MapPost("/orders/{id:guid}/cancel", (Guid id, TourModule.ReasonBody r, HttpContext c) => Step(c, id, "order.manage", "cancel", (tx, o) =>
        {
            Status(o, "VALIDATED", "ORDERED", "ASSIGNED", "IN_PROGRESS");
            if (o["status"] == "IN_PROGRESS") UnderRepair(tx, o, false);
            tx.Action("cancel");
            tx.Exec("UPDATE ops.work_orders SET status='CANCELLED', reason=$2 WHERE id=$1", id, Check.Reason(r.Reason));
        }));

        api.MapPost("/plans", (Plan r, HttpContext c) => c.Command("order.manage", "create", tx =>
        {
            if (!FieldModule.Operations.TryGetValue(r.Activity ?? "", out var ops) || !ops.Contains(r.OpType)) throw new OpsException("OPERATION_TYPE");
            if (!FieldModule.Targets.TryGetValue(r.TargetType ?? "", out var t)) throw new OpsException("INVALID_VALUE", ("field", "targetType"));
            MapModule.Live(t.Table, tx.Lock(t.Table, r.TargetId));
            return tx.Doc("plans", tx.Scalar("INSERT INTO ops.maintenance_plans (code, activity, op_type, target_type, target_id, every_days, next_date, priority) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", tx.Ref("PLN", 4), r.Activity, r.OpType, r.TargetType, r.TargetId, r.EveryDays, r.NextDate ?? throw new OpsException("REQUIRED", ("field", "nextDate")), Priority(r.Priority))!);
        }));
        api.MapPost("/plans/{id:guid}/status", (Guid id, PlanStatus r, HttpContext c) => c.Command("order.manage", "update", tx => { tx.Lock("maintenance_plans", id); tx.Exec("UPDATE ops.maintenance_plans SET status=$2 WHERE id=$1", id, Check.Of(r.Status, "status", "ACTIVE", "INACTIVE")); return tx.Doc("plans", id); }));
        // Issues the orders of plans that are due; a plan whose previous order is still open waits for it.
        api.MapPost("/plans/issue-due", (HttpContext c) => c.Command("order.manage", "plan", tx =>
        {
            var due = tx.Many("SELECT p.* FROM ops.maintenance_plans p WHERE p.status = 'ACTIVE' AND p.next_date <= current_date AND NOT EXISTS (SELECT 1 FROM ops.work_orders o WHERE o.target_id = p.target_id AND o.op_type = p.op_type AND o.status NOT IN ('VERIFIED','CLOSED','REJECTED','CANCELLED')) ORDER BY p.code FOR UPDATE");
            foreach (var p in due)
            {
                Insert(tx, new(p["activity"], p["op_type"], p["target_type"], p.Id("target_id"), p["code"], "", p["priority"], DateOnly.Parse(p["next_date"]!), null), "ORDERED", "plan");
                tx.Exec("UPDATE ops.maintenance_plans SET next_date = next_date + every_days * ((current_date - next_date) / every_days + 1) WHERE id = $1", p["id"]);
            }
            return $"{{\"issued\":{due.Count}}}";
        }));
    }
}
