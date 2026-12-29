using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class PeopleModule
{
    public sealed record Employee(string? Code, string? NameAr, string? NameFr, string? Function, string? Phone, string? Username, string? Status, string? Version);
    public sealed record Team(string? Code, string? NameAr, string? NameFr, string? Activity, Guid[]? MemberIds, Guid? LeaderId, string? Status, string? Version);
    public sealed record Schedule(int[]? Days, string? Start, string? End);
    public sealed record Assignment(Guid SectorId, Guid TeamId, Guid? LeaderId, Guid[]? EmployeeIds, Guid? VehicleId, Guid[]? EquipmentIds, DateOnly? StartDate, DateOnly? EndDate, Schedule? Schedule, string? Kind, Guid? ReplacesId, string? Notes);
    public sealed record Reassignment(Guid TeamId, Guid? LeaderId, Guid[]? EmployeeIds, Guid? VehicleId, Guid[]? EquipmentIds, DateOnly? StartDate, DateOnly? EndDate, Schedule? Schedule, string? Notes, string? Reason);
    public sealed record EndRequest(DateOnly? EndDate, string? Reason);

    /// <summary>Refuses to overwrite a record that someone else changed after it was displayed.</summary>
    public static void Fresh(Tx tx, string table, Guid id, string? version)
    {
        tx.Lock(table, id);
        if (version is not null && !tx.Is($"SELECT xmin::text = $2 FROM ops.{table} WHERE id = $1", id, version)) throw new OpsException("STALE_RECORD");
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/employees", (Employee r, HttpContext c) => c.Command("team.manage", "create", tx => SaveEmployee(tx, null, r)));
        api.MapPut("/employees/{id:guid}", (Guid id, Employee r, HttpContext c) => c.Command("team.manage", "update", tx => SaveEmployee(tx, id, r)));
        api.MapPost("/teams", (Team r, HttpContext c) => c.Command("team.manage", "create", tx => SaveTeam(tx, null, r)));
        api.MapPut("/teams/{id:guid}", (Guid id, Team r, HttpContext c) => c.Command("team.manage", "update", tx => SaveTeam(tx, id, r)));

        api.MapPost("/assignments", (Assignment r, HttpContext c) => c.Command("assignment.manage", r.Kind == "TEMPORARY" ? "replace" : "assign", tx => tx.Doc("assignments", Assign(tx, r))));
        api.MapPost("/assignments/{id:guid}/reassign", (Guid id, Reassignment r, HttpContext c) => c.Command("assignment.manage", "reassign", tx =>
        {
            var old = tx.Lock("sector_assignments", id);
            var start = r.StartDate ?? throw new OpsException("REQUIRED", ("field", "startDate"));
            Finish(tx, old, start.AddDays(-1), Check.Reason(r.Reason));
            return tx.Doc("assignments", Assign(tx, new(old.Id("sector_id"), r.TeamId, r.LeaderId, r.EmployeeIds, r.VehicleId, r.EquipmentIds, start, r.EndDate, r.Schedule, old["kind"], null, r.Notes ?? r.Reason)));
        }));
        api.MapPost("/assignments/{id:guid}/end", (Guid id, EndRequest r, HttpContext c) => c.Command("assignment.manage", "end", tx =>
        {
            Finish(tx, tx.Lock("sector_assignments", id), r.EndDate ?? throw new OpsException("REQUIRED", ("field", "endDate")), Check.Reason(r.Reason));
            return tx.Doc("assignments", id);
        }));
    }

    private static string SaveEmployee(Tx tx, Guid? id, Employee r)
    {
        var name = (r.Username ?? "").Trim().ToLowerInvariant();
        var user = name == "" ? null : tx.Scalar("SELECT id FROM auth.users WHERE lower(username) = $1", name) ?? throw new OpsException("ACCOUNT_UNKNOWN", ("code", name));
        // Linking an account decides who may approve what, so it is reserved to those who manage accounts.
        if (!tx.Me.Can("user.manage") && tx.Scalar("SELECT user_id FROM ops.employees WHERE id = $1::uuid", id) != user) throw new OpsException("FORBIDDEN");
        if (id is { } e) Fresh(tx, "employees", e, r.Version);
        object?[] v = [r.Code is { Length: > 0 } ? Check.Text(r.Code, "code", 40) : id is null ? tx.Ref("EMP", 4) : tx.Scalar("SELECT code FROM ops.employees WHERE id = $1", id), Check.Text(r.NameAr, "nameAr", 120), Check.Opt(r.NameFr, "nameFr", 120), r.Function ?? throw new OpsException("REQUIRED", ("field", "function")), Check.Opt(r.Phone, "phone", 40), user, r.Status ?? "ACTIVE"];
        id ??= Guid.Parse(tx.Scalar("INSERT INTO ops.employees (code, name_ar, name_fr, function, phone, user_id, status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", v)!);
        tx.Exec("UPDATE ops.employees SET code=$1, name_ar=$2, name_fr=$3, function=$4, phone=$5, user_id=$6, status=$7 WHERE id=$8 AND (code, name_ar, name_fr, function, phone, user_id, status) IS DISTINCT FROM ($1, $2, $3, $4, $5, $6::uuid, $7)", [.. v, id]);
        return tx.Doc("employees", id);
    }
    private static string SaveTeam(Tx tx, Guid? id, Team r)
    {
        var members = (r.MemberIds ?? []).Distinct().ToArray();
        if (members.Length == 0) throw new OpsException("REQUIRED", ("field", "memberIds"));
        var leader = r.LeaderId ?? throw new OpsException("REQUIRED", ("field", "leaderId"));
        if (!members.Contains(leader)) throw new OpsException("LEADER_NOT_MEMBER");
        if (id is { } t)
        {
            Fresh(tx, "teams", t, r.Version);
            if (tx.Scalar("SELECT activity FROM ops.teams WHERE id = $1", t) != r.Activity && tx.Is("SELECT EXISTS (SELECT 1 FROM ops.sector_assignments WHERE team_id = $1)", t)) throw new OpsException("TEAM_ACTIVITY");
        }
        object?[] v = [r.Code is { Length: > 0 } ? Check.Text(r.Code, "code", 40) : id is null ? tx.Ref("EQ", 3) : tx.Scalar("SELECT code FROM ops.teams WHERE id = $1", id), Check.Text(r.NameAr, "nameAr", 120), Check.Opt(r.NameFr, "nameFr", 120), r.Activity ?? throw new OpsException("REQUIRED", ("field", "activity")), leader, r.Status ?? "ACTIVE"];
        if (id is null) id = Guid.Parse(tx.Scalar("INSERT INTO ops.teams (code, name_ar, name_fr, activity, leader_id, status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", v)!);
        else tx.Exec("UPDATE ops.teams SET code=$1, name_ar=$2, name_fr=$3, activity=$4, leader_id=$5, status=$6 WHERE id=$7", [.. v, id]);
        tx.Exec("INSERT INTO ops.team_members (team_id, employee_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING", id, members);
        tx.Exec("DELETE FROM ops.team_members WHERE team_id = $1 AND employee_id <> ALL ($2::uuid[])", id, members);
        return tx.Doc("teams", id);
    }
    private static void Finish(Tx tx, Row a, DateOnly last, string reason)
    {
        if (a["status"] != "ACTIVE") throw new OpsException("INVALID_TRANSITION");
        // Ending before the first day cancels; a later end date keeps the assignment in force until then.
        tx.Exec("UPDATE ops.sector_assignments SET notes = $3, status = CASE WHEN $2::date < start_date THEN 'CANCELLED' WHEN $2::date < current_date THEN 'ENDED' ELSE 'ACTIVE' END, end_date = CASE WHEN $2::date < start_date THEN end_date ELSE $2::date END WHERE id = $1", a["id"], last, reason);
    }
    private static Guid Assign(Tx tx, Assignment r)
    {
        tx.Exec("SELECT pg_advisory_xact_lock(hashtext('ops.sector_assignments'))");
        var sector = tx.Lock("sectors", r.SectorId);
        if (sector["status"] != "ACTIVE") throw new OpsException("SECTOR_NOT_ACTIVE", ("code", sector["code"]));
        var team = tx.Lock("teams", r.TeamId);
        if (team["status"] != "ACTIVE") throw new OpsException("TEAM_NOT_ACTIVE", ("code", team["code"]));
        var start = r.StartDate ?? throw new OpsException("REQUIRED", ("field", "startDate"));
        if (r.EndDate < start) throw new OpsException("DATE_ORDER");
        var kind = Check.Of(r.Kind ?? "PERMANENT", "kind", "PERMANENT", "TEMPORARY");
        if (kind == "TEMPORARY" && r.EndDate is null) throw new OpsException("TEMPORARY_END");
        var days = r.Schedule?.Days?.Distinct().Order().ToArray() ?? [];
        if (days.Length == 0 || days.Any(d => d is < 0 or > 6) || r.Schedule!.Start == r.Schedule.End) throw new OpsException("SCHEDULE_INVALID");
        string from = Check.Time(r.Schedule.Start, "start"), to = Check.Time(r.Schedule.End, "end");
        var leader = r.LeaderId ?? team.Id("leader_id");
        var people = r.EmployeeIds is { Length: > 0 } e ? e.Distinct().ToArray() : tx.Many("SELECT employee_id FROM ops.team_members WHERE team_id = $1", r.TeamId).Select(x => Guid.Parse(x[0]!)).ToArray();
        if (!people.Contains(leader)) throw new OpsException("LEADER_NOT_MEMBER");
        if (r.VehicleId is { } v && tx.Lock("vehicles", v) is var car && car["status"] != "OPERATIONAL") throw new OpsException("VEHICLE_UNAVAILABLE", ("code", car["code"]));
        if (r.ReplacesId is { } old && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.sector_assignments WHERE id = $1 AND sector_id = $2 AND activity = $3)", old, r.SectorId, team["activity"])) throw new OpsException("INVALID_REFERENCE");

        const string clash = "FROM ops.sector_assignments a JOIN ops.teams t ON t.id = a.team_id WHERE a.status = 'ACTIVE' AND a.team_id <> $1 AND daterange(a.start_date, a.end_date, '[]') && daterange($2::date, $3::date, '[]') AND ops.shifts_clash(a.work_days, a.starts_at, a.ends_at, $4::int[], $5::time, $6::time)";
        if (r.VehicleId is not null && tx.One($"SELECT t.code {clash} AND a.vehicle_id = $7::uuid LIMIT 1", r.TeamId, start, r.EndDate, days, from, to, r.VehicleId) is { } vc) throw new OpsException("VEHICLE_CONFLICT", ("code", tx.Scalar("SELECT code FROM ops.vehicles WHERE id = $1::uuid", r.VehicleId)), ("team", vc[0]));
        if (tx.One($"SELECT t.code AS team, (SELECT code FROM ops.employees WHERE id = x.employee_id) AS code FROM (SELECT a.id, a.team_id {clash}) a JOIN ops.teams t ON t.id = a.team_id JOIN ops.assignment_employees x ON x.assignment_id = a.id WHERE x.employee_id = ANY ($7::uuid[]) LIMIT 1", r.TeamId, start, r.EndDate, days, from, to, people) is { } ec) throw new OpsException("EMPLOYEE_CONFLICT", ("code", ec["code"]), ("team", ec["team"]));

        var id = Guid.Parse(tx.Scalar("INSERT INTO ops.sector_assignments (sector_id, team_id, activity, leader_id, vehicle_id, start_date, end_date, work_days, starts_at, ends_at, kind, replaces_id, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id",
            r.SectorId, r.TeamId, team["activity"], leader, r.VehicleId, start, r.EndDate, days, from, to, kind, r.ReplacesId, Check.Opt(r.Notes, "notes"), tx.Me.Id)!);
        tx.Exec("INSERT INTO ops.assignment_employees SELECT $1, unnest($2::uuid[])", id, people);
        tx.Exec("INSERT INTO ops.assignment_equipment SELECT $1, unnest($2::uuid[])", id, (r.EquipmentIds ?? []).Distinct());
        ReadModule.Notify(tx, leader, "assignment", "info", $"{sector["code"]} · {start:yyyy-MM-dd}", "/assignments");
        return id;
    }
}
