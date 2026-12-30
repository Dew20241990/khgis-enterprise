using System.Globalization;
using System.Text.Json;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>Phone tracking during a tour. The phone keeps its points until the server confirms them; every consultation is recorded.</summary>
public static class TrackingModule
{
    public sealed record Start(Guid Id, Guid VehicleId, Guid TourId, DateTimeOffset? StartedAt, DateTimeOffset? NoticeAcceptedAt, string? Device, string? AppVersion);
    public sealed record Fix(int Seq, double? Lat, double? Lng, double? AccuracyM, double? SpeedMs, double? HeadingDeg, DateTimeOffset? RecordedAt, bool? Simulated);
    public sealed record Batch(Fix[]? Points, int? Pending);
    public sealed record End(DateTimeOffset? EndedAt, int? Expected);
    public sealed record Close(string? Reason);
    public const int MaxBatch = 500;
    private static readonly TimeSpan Ahead = TimeSpan.FromMinutes(5);

    private static Guid Employee(Tx tx) => tx.Me.EmployeeId ?? throw new OpsException("EMPLOYEE_REQUIRED");
    /// <summary>The caller's own session. Somebody else's is answered as missing.</summary>
    private static Row Mine(Tx tx, Guid id) => tx.Lock("tracking_sessions", id) is var s && s.Id("user_id") == tx.Me.Id ? s : throw new OpsException("NOT_FOUND");
    private static DateTimeOffset At(Row s, string column) => DateTimeOffset.Parse(s[column]!, CultureInfo.InvariantCulture);
    private static void Seen(Tx tx, HttpContext c, string kind, Guid? session = null, string detail = "") =>
        tx.Exec("INSERT INTO ops.tracking_access (user_id, kind, session_id, detail, ip) SELECT $1, $2, $3::uuid, $4, $5 WHERE $2 <> 'LIVE' OR NOT EXISTS (SELECT 1 FROM ops.tracking_access WHERE user_id = $1 AND kind = 'LIVE' AND at > now() - interval '1 hour')", tx.Me.Id, kind, session, detail, c.Ip());

    /// <summary>Why a point cannot be stored, or null. The phone keeps a refused point and shows it; nothing disappears silently.</summary>
    private static string? Refusal(Fix p, DateTimeOffset start, DateTimeOffset? end)
    {
        if (p.Seq <= 0 || p.RecordedAt is null) return "INVALID_VALUE";
        if (p.Lat is not (>= -90 and <= 90) || p.Lng is not (>= -180 and <= 180) || (p.Lat == 0 && p.Lng == 0)) return "LOCATION_INVALID";
        if (p.AccuracyM is < 0 || p.SpeedMs is < 0 || p.HeadingDeg is < 0 or > 360) return "INVALID_VALUE";
        if (p.RecordedAt > DateTimeOffset.UtcNow + Ahead) return "TRACK_TIME_FUTURE";
        if (p.RecordedAt < start - Ahead || p.RecordedAt > end + TimeSpan.FromSeconds(1)) return "TRACK_OUTSIDE_SESSION";
        return null;
    }

    public static void Map(RouteGroupBuilder api)
    {
        // What this employee may choose: today's and yesterday's tours in which they take part, with the vehicle of each.
        api.MapGet("/tracking/options", (HttpContext c) => Http.Json(c.Query("tracking.record", tx => tx.Scalar("""
            SELECT jsonb_build_object('employee', (SELECT jsonb_build_object('id', id, 'nameAr', name_ar, 'nameFr', name_fr) FROM ops.employees WHERE id = $1),
              'active', (SELECT doc FROM api."trackingSessions" WHERE id = (SELECT id::text FROM ops.tracking_sessions WHERE employee_id = $1 AND status = 'ACTIVE')),
              'vehicles', coalesce((SELECT jsonb_agg(x ORDER BY x->>'code') FROM (SELECT jsonb_build_object('id', v.id, 'code', v.code, 'registration', v.registration, 'tours', jsonb_agg(jsonb_build_object('id', t.id, 'ref', t.ref, 'date', t.day, 'sectorCode', t.sector_code, 'sectorAr', s.name_ar, 'sectorFr', s.name_fr, 'departure', to_char(t.planned_departure, 'HH24:MI'), 'status', t.status) ORDER BY t.day DESC, t.planned_departure)) x
                FROM ops.collection_tours t JOIN ops.vehicles v ON v.id = t.vehicle_id JOIN ops.sectors s ON s.id = t.sector_id
                WHERE t.status IN ('ASSIGNED','IN_PROGRESS') AND t.day BETWEEN current_date - 1 AND current_date AND (t.driver_id = $1 OR t.leader_id = $1 OR EXISTS (SELECT 1 FROM ops.tour_members m WHERE m.tour_id = t.id AND m.employee_id = $1)) GROUP BY v.id) q), '[]'))
            """, Employee(tx))!)));

        api.MapPost("/tracking/sessions", (Start r, HttpContext c) => c.Command("tracking.record", "start", tx =>
        {
            var me = Employee(tx);
            if (r.Id == Guid.Empty) throw new OpsException("REQUIRED", ("field", "id"));
            if (tx.One("SELECT user_id, vehicle_id, tour_id FROM ops.tracking_sessions WHERE id = $1", r.Id) is { } again) // the answer to the first request was lost
                return again.Id("user_id") == tx.Me.Id && again.Id("vehicle_id") == r.VehicleId && again.Id("tour_id") == r.TourId ? tx.Doc("trackingSessions", r.Id) : throw new OpsException("IDEMPOTENCY_MISMATCH");
            // No tracking without the information notice shown in the application.
            if (r.NoticeAcceptedAt is null) throw new OpsException("TRACK_NOTICE_REQUIRED");
            var t = tx.Lock("collection_tours", r.TourId);
            if (t["status"] is not ("ASSIGNED" or "IN_PROGRESS")) throw new OpsException("TRACK_TOUR_NOT_OPEN", ("ref", t["ref"]));
            if (t.MaybeId("vehicle_id") != r.VehicleId) throw new OpsException("TRACK_VEHICLE_MISMATCH");
            if (t.MaybeId("driver_id") != me && t.MaybeId("leader_id") != me && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.tour_members WHERE tour_id = $1 AND employee_id = $2)", r.TourId, me)) throw new OpsException("TRACK_NOT_IN_TOUR");
            if (tx.Scalar("SELECT ref FROM ops.tracking_sessions WHERE status = 'ACTIVE' AND (employee_id = $1 OR vehicle_id = $2) LIMIT 1", me, r.VehicleId) is { } busy) throw new OpsException("TRACK_ALREADY_ACTIVE", ("ref", busy));
            var start = r.StartedAt ?? DateTimeOffset.UtcNow; var now = DateTimeOffset.UtcNow;
            if (start > now + Ahead || start < now - TimeSpan.FromMinutes(15)) throw new OpsException("TRACK_CLOCK");
            tx.Exec("INSERT INTO ops.tracking_sessions (id, ref, employee_id, user_id, vehicle_id, tour_id, started_at, notice_accepted_at, device, app_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", r.Id, tx.Ref($"SUV-{now.Year}", 5), me, tx.Me.Id, r.VehicleId, r.TourId, start, r.NoticeAcceptedAt, Check.Opt(r.Device, "device", 120), Check.Opt(r.AppVersion, "appVersion", 40));
            return tx.Doc("trackingSessions", r.Id);
        }));

        // Points already received are counted as duplicates and left as they are.
        api.MapPost("/tracking/sessions/{id:guid}/points", (Guid id, Batch r, HttpContext c) => c.Command("tracking.record", "points", tx =>
        {
            var s = Mine(tx, id); var points = r.Points ?? [];
            if (points.Length > MaxBatch) throw new OpsException("BATCH_SIZE", ("max", MaxBatch));
            var start = At(s, "started_at"); DateTimeOffset? end = s["ended_at"] is null ? null : At(s, "ended_at");
            var refused = points.Select(p => (p.Seq, Code: Refusal(p, start, end))).Where(x => x.Code is not null).Select(x => new { seq = x.Seq, code = x.Code }).ToArray();
            var good = points.Where(p => Refusal(p, start, end) is null).DistinctBy(p => p.Seq).ToArray();
            var added = good.Length == 0 ? 0 : tx.Exec("""
                INSERT INTO ops.tracking_points (session_id, seq, geom, accuracy_m, speed_ms, heading_deg, recorded_at, simulated)
                SELECT $1, (p->>'seq')::int, ST_SetSRID(ST_MakePoint((p->>'lng')::float8, (p->>'lat')::float8), 4326), (p->>'accuracyM')::real, (p->>'speedMs')::real, (p->>'headingDeg')::real, (p->>'recordedAt')::timestamptz, coalesce((p->>'simulated')::boolean, false) FROM jsonb_array_elements($2::jsonb) p
                ON CONFLICT (session_id, seq) DO NOTHING
                """, id, JsonSerializer.Serialize(good, JsonSerializerOptions.Web));
            tx.Exec("""
                UPDATE ops.tracking_sessions s SET received = s.received + $2::int, pending = $3::int, last_contact_at = now() WHERE id = $1
                """, id, added, Math.Max(r.Pending ?? 0, 0));
            // Late points of an offline period do not replace a more recent position.
            if (added > 0) tx.Exec("""
                UPDATE ops.tracking_sessions s SET last_geom = p.geom, last_point_at = p.recorded_at, last_accuracy_m = p.accuracy_m, last_speed_ms = p.speed_ms, last_heading_deg = p.heading_deg
                FROM (SELECT * FROM ops.tracking_points WHERE session_id = $1 ORDER BY recorded_at DESC, seq DESC LIMIT 1) p WHERE s.id = $1
                """, id);
            return JsonSerializer.Serialize(new { accepted = added, duplicates = good.Length - added, refused, status = s["status"], endedAt = end }, JsonSerializerOptions.Web);
        }));

        api.MapPost("/tracking/sessions/{id:guid}/end", (Guid id, End r, HttpContext c) => c.Command("tracking.record", "end", tx =>
        {
            var s = Mine(tx, id); var start = At(s, "started_at"); var now = DateTimeOffset.UtcNow;
            if (r.Expected is null or < 0) throw new OpsException("REQUIRED", ("field", "expected"));
            // Sent again after a lost answer, or after the office closed it: only the number of points to receive is updated.
            if (s["status"] == "ENDED") { tx.Exec("UPDATE ops.tracking_sessions SET expected = $2::int, last_contact_at = now() WHERE id = $1", id, r.Expected); return tx.Doc("trackingSessions", id); }
            var end = r.EndedAt ?? now; if (end > now + Ahead) throw new OpsException("TRACK_TIME_FUTURE"); if (end < start) end = start;
            tx.Exec("UPDATE ops.tracking_sessions SET status = 'ENDED', ended_at = $2, end_reason = 'USER', expected = $3::int, last_contact_at = now() WHERE id = $1", id, end, r.Expected);
            return tx.Doc("trackingSessions", id);
        }));
        // A session forgotten on a lost or broken phone. The phone learns it at its next contact and stops.
        api.MapPost("/tracking/sessions/{id:guid}/close", (Guid id, Close r, HttpContext c) => c.Command("tracking.close", "close", tx =>
        {
            if (tx.Lock("tracking_sessions", id)["status"] != "ACTIVE") throw new OpsException("INVALID_TRANSITION");
            tx.Exec("UPDATE ops.tracking_sessions SET status = 'ENDED', ended_at = greatest(now(), started_at), end_reason = 'OFFICE', closed_by = $2, close_note = $3 WHERE id = $1", id, tx.Me.Id, Check.Reason(r.Reason));
            return tx.Doc("trackingSessions", id);
        }));

        // An employee can always see what was recorded about them.
        api.MapGet("/tracking/mine", (HttpContext c) => Http.Json(c.Query("tracking.record", tx => tx.Scalar("""SELECT coalesce(jsonb_agg(doc ORDER BY at DESC), '[]') FROM (SELECT doc, at FROM api."trackingSessions" WHERE doc->>'employeeId' = $1 ORDER BY at DESC LIMIT 50) x""", Employee(tx).ToString())!)));

        api.MapGet("/tracking/live", (HttpContext c) => Http.Json(c.Query("tracking.live", tx =>
        {
            Seen(tx, c, "LIVE");
            return tx.Scalar("""SELECT coalesce(jsonb_agg(v.doc ORDER BY v.at DESC), '[]') FROM ops.tracking_sessions s JOIN api."trackingSessions" v ON v.id = s.id::text WHERE s.status = 'ACTIVE' OR s.received < s.expected AND s.ended_at > now() - interval '7 days'""")!;
        })));
        api.MapGet("/tracking/sessions", (DateOnly? from, DateOnly? to, Guid? vehicleId, Guid? employeeId, Guid? tourId, string? state, HttpContext c) => Http.Json(c.Query("tracking.history", tx =>
        {
            if (state is not (null or "" or "ACTIVE" or "OFFLINE" or "SYNC_PENDING" or "COMPLETED")) throw new OpsException("INVALID_VALUE", ("field", "state"));
            Seen(tx, c, "LIST", null, $"{from:yyyy-MM-dd}/{to:yyyy-MM-dd}");
            return tx.Scalar("""
                SELECT coalesce(jsonb_agg(v.doc ORDER BY v.at DESC), '[]') FROM (SELECT id FROM ops.tracking_sessions s WHERE ($1::date IS NULL OR (started_at AT TIME ZONE 'Africa/Algiers')::date >= $1::date) AND ($2::date IS NULL OR (started_at AT TIME ZONE 'Africa/Algiers')::date <= $2::date)
                  AND ($3::uuid IS NULL OR vehicle_id = $3::uuid) AND ($4::uuid IS NULL OR employee_id = $4::uuid) AND ($5::uuid IS NULL OR tour_id = $5::uuid) AND ($6::text IS NULL OR api.tracking_state(s) = $6::text) ORDER BY started_at DESC LIMIT 500) s JOIN api."trackingSessions" v ON v.id = s.id::text
                """, from, to, vehicleId, employeeId, tourId, string.IsNullOrEmpty(state) ? null : state)!;
        })));
        api.MapGet("/tracking/sessions/{id:guid}", (Guid id, HttpContext c) => Track(c, id, "TRACK"));
        api.MapGet("/tracking/sessions/{id:guid}/export", (Guid id, HttpContext c) => Track(c, id, "EXPORT"));
        api.MapGet("/tracking/access", (HttpContext c) => Http.Json(c.Query("audit.view", tx => tx.Scalar("SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id::text, 'at', a.at, 'user', api.uname(a.user_id), 'kind', a.kind, 'ref', coalesce(s.ref, ''), 'detail', a.detail, 'ip', a.ip) ORDER BY a.id DESC), '[]') FROM (SELECT * FROM ops.tracking_access ORDER BY id DESC LIMIT 500) a LEFT JOIN ops.tracking_sessions s ON s.id = a.session_id")!)));
    }

    /// <summary>The recorded route: to its employee, or to those allowed to read the history.</summary>
    private static IResult Track(HttpContext c, Guid id, string kind) => Http.Json(c.Query("ops.view", tx =>
    {
        var s = tx.One("SELECT user_id FROM ops.tracking_sessions WHERE id = $1", id); var own = s?.Id("user_id") == tx.Me.Id;
        if (!own) tx.Me.Require("tracking.history");
        if (s is null) throw new OpsException("NOT_FOUND");
        if (!own || kind == "EXPORT") Seen(tx, c, kind, id);
        var points = tx.Many("SELECT seq, ST_Y(geom) lat, ST_X(geom) lng, accuracy_m, speed_ms, heading_deg, extract(epoch FROM recorded_at) t, to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') recorded_at, to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') received_at, simulated FROM ops.tracking_points WHERE session_id = $1 ORDER BY tracking_points.recorded_at, seq", id)
            .Select(r => new Track.Point(r.Int("seq"), Num(r["lat"])!.Value, Num(r["lng"])!.Value, Num(r["accuracy_m"]), Num(r["speed_ms"]), Num(r["heading_deg"]), Num(r["t"])!.Value, r["recorded_at"]!, r["received_at"]!, r.Bool("simulated"))).ToList();
        var a = Modules.Track.Analyse(points);
        // A stop next to a known collection point carries its name.
        var stops = a.Stops.Select(x => new { x.Lat, x.Lng, x.From, x.To, x.Seconds, point = tx.One("SELECT code, name_ar, name_fr FROM ops.collection_points WHERE archived_at IS NULL AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326)::geography, 60) ORDER BY geom <-> ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326) LIMIT 1", x.Lng, x.Lat) is { } p ? new { code = p["code"], nameAr = p["name_ar"], nameFr = p["name_fr"] } : null }).ToArray();
        return $"{{\"session\":{tx.Doc("trackingSessions", id)},\"track\":{JsonSerializer.Serialize(new { points, a.DistanceM, a.Gaps, a.MissingSeconds, stops }, JsonSerializerOptions.Web)}}}";
    }));
    private static double? Num(string? v) => v is null ? null : double.Parse(v, CultureInfo.InvariantCulture);
}

/// <summary>Distance, interruptions and stops of a recorded route. No position is added where the phone gave none.</summary>
public static class Track
{
    public sealed record Point(int Seq, double Lat, double Lng, double? AccuracyM, double? SpeedMs, double? HeadingDeg, double T, string RecordedAt, string ReceivedAt, bool Simulated);
    public sealed record Stop(double Lat, double Lng, string From, string To, int Seconds);
    public sealed record Gap(string From, string To, int Seconds, double Metres);
    public sealed record Result(double DistanceM, List<Stop> Stops, List<Gap> Gaps, int MissingSeconds);
    public const double Precise = 50, StopRadius = 40; public const int StopSeconds = 180, GapSeconds = 180;

    public static double Metres(double lat1, double lng1, double lat2, double lng2)
    {
        double r = Math.PI / 180, a = Math.Pow(Math.Sin((lat2 - lat1) * r / 2), 2) + Math.Cos(lat1 * r) * Math.Cos(lat2 * r) * Math.Pow(Math.Sin((lng2 - lng1) * r / 2), 2);
        return 2 * 6371008.8 * Math.Asin(Math.Min(1, Math.Sqrt(a)));
    }
    public static Result Analyse(IReadOnlyList<Point> all)
    {
        // Imprecise points stay in the record but do not count in the distance.
        var p = all.Where(x => x.AccuracyM is null or <= Precise).ToList(); double distance = 0, missing = 0; var gaps = new List<Gap>(); var stops = new List<Stop>();
        for (int i = 1, from = 0; i < p.Count; i++)
        {
            var d = Metres(p[from].Lat, p[from].Lng, p[i].Lat, p[i].Lng); var dt = p[i].T - p[i - 1].T;
            // Longer than three minutes without a point: the way taken is unknown, so it is shown as an interruption and not measured.
            if (dt > GapSeconds) { gaps.Add(new(p[i - 1].RecordedAt, p[i].RecordedAt, (int)dt, Math.Round(Metres(p[i - 1].Lat, p[i - 1].Lng, p[i].Lat, p[i].Lng)))); missing += dt; from = i; }
            // Small movements around one place are the receiver's noise.
            else if (d >= Math.Max(8, Math.Min(p[i].AccuracyM ?? 0, 25))) { distance += d; from = i; }
        }
        for (int i = 0; i < p.Count;)
        {
            int j = i; double lat = p[i].Lat, lng = p[i].Lng;
            while (j + 1 < p.Count && p[j + 1].T - p[j].T <= GapSeconds && Metres(lat, lng, p[j + 1].Lat, p[j + 1].Lng) <= StopRadius) { j++; int n = j - i + 1; lat += (p[j].Lat - lat) / n; lng += (p[j].Lng - lng) / n; }
            if (p[j].T - p[i].T >= StopSeconds) { stops.Add(new(Math.Round(lat, 6), Math.Round(lng, 6), p[i].RecordedAt, p[j].RecordedAt, (int)(p[j].T - p[i].T))); i = j + 1; } else i++;
        }
        return new(Math.Round(distance), stops, gaps, (int)missing);
    }
}
