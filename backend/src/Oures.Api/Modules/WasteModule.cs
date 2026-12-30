using System.Text.Json;
using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

/// <summary>Waste quantities typed by authorised employees, their approval and corrections, and the lists they use.</summary>
public static class WasteModule
{
    /// <summary>The last four members belonged to the weighbridge. They are read only to refuse them with a clear answer.</summary>
    public sealed record Entry(DateOnly? Date, string? Time, decimal? Quantity, string? Unit, Guid? CategoryId, Guid? CenterId, Guid? VehicleId, Guid? DriverId, Guid? TourId, string? CommuneId, Guid? SectorId, string? Notes, bool? Confirmed, string? Version, string? Reason,
        string? Kind, decimal? GrossT, decimal? TareT, string? WeighbridgeRef);
    public sealed record Category(string? Code, string? NameAr, string? NameFr, string? NameEn, string? Status, bool? Official, int? Position, string? Version);
    public sealed record Center(string? Code, string? NameAr, string? NameFr, string? CommuneId, double? Lat, double? Lng, string? LocationSource, string? Status, string? Notes, string? Version);
    public sealed record ReasonBody(string? Reason);
    public sealed record Decision(bool Accept, string? Reason);

    private sealed record Values(object At, decimal Quantity, string Unit, Guid Category, Guid Center, string Place, Guid Vehicle, string? Driver, string? Tour, string? Commune, string? Sector, string Notes);

    private static Values Validate(Tx tx, Entry r, Row? old = null)
    {
        if ((r.Kind is not null && r.Kind != "MANUAL") || r.GrossT is not null || r.TareT is not null || !string.IsNullOrWhiteSpace(r.WeighbridgeRef)) throw new OpsException("WEIGHBRIDGE_DISABLED");
        var day = r.Date ?? throw new OpsException("REQUIRED", ("field", "date"));
        var time = Check.Time(r.Time ?? throw new OpsException("REQUIRED", ("field", "time")), "time");
        var at = tx.Scalar("SELECT ($1::date + $2::time) AT TIME ZONE 'Africa/Algiers'", day, time)!;
        if (tx.Is("SELECT $1::timestamptz > now() + interval '5 minutes'", at)) throw new OpsException("DATE_FUTURE");
        var unit = Check.Of(r.Unit, "unit", "kg", "t");
        var q = r.Quantity ?? throw new OpsException("REQUIRED", ("field", "quantity"));
        if (q <= 0 || q > (unit == "kg" ? 100_000 : 100) || decimal.Round(q, 3) != q) throw new OpsException("QUANTITY_INVALID");
        // A tour supplies what the form leaves empty.
        Row? tour = r.TourId is { } t ? tx.Lock("collection_tours", t) : null;
        if (tour is not null && old?["tour_id"] != tour["id"])
        {
            if (tour["status"] == "CLOSED") throw new OpsException("ALREADY_CLOSED", ("ref", tour["ref"]));
            if (tour["status"] is not ("IN_PROGRESS" or "COMPLETED" or "VERIFIED")) throw new OpsException("TOUR_NOT_STARTED");
        }
        var vehicle = r.VehicleId ?? tour?.Id("vehicle_id") ?? throw new OpsException("REQUIRED", ("field", "vehicleId"));
        tx.Lock("vehicles", vehicle); // also makes two identical submissions wait for each other
        var driver = r.DriverId?.ToString() ?? tour?["driver_id"];
        if (driver is not null && old?["driver_id"] != driver && !tx.Is("SELECT EXISTS (SELECT 1 FROM ops.employees WHERE id = $1::uuid AND function = 'driver')", driver)) throw new OpsException("DRIVER_FUNCTION");
        var sector = r.SectorId?.ToString() ?? tour?["sector_id"];
        var ofSector = sector is null ? null : tx.Scalar("SELECT commune_id FROM ops.sectors WHERE id = $1::uuid", sector) ?? throw new OpsException("INVALID_REFERENCE");
        var commune = string.IsNullOrEmpty(r.CommuneId) ? ofSector : r.CommuneId;
        if (ofSector is not null && commune != ofSector) throw new OpsException("INVALID_VALUE", ("field", "sectorId"));
        var category = tx.Lock("waste_categories", r.CategoryId ?? throw new OpsException("REQUIRED", ("field", "categoryId")));
        var center = tx.Lock("unloading_centers", r.CenterId ?? throw new OpsException("REQUIRED", ("field", "centerId")));
        if (category["status"] != "ACTIVE" && old?["category_id"] != category["id"]) throw new OpsException("INVALID_VALUE", ("field", "categoryId"));
        if (center["status"] != "ACTIVE" && old?["center_id"] != center["id"]) throw new OpsException("INVALID_VALUE", ("field", "centerId"));
        // The same truck, minute and weight is almost always the same unloading typed twice. A person can confirm that it is not.
        if (r.Confirmed != true && tx.Scalar("SELECT ref FROM ops.waste_records WHERE vehicle_id = $1 AND at = $2::timestamptz AND quantity_kg = $3::numeric AND status <> 'VOID' AND id IS DISTINCT FROM $4::uuid LIMIT 1", vehicle, at, unit == "kg" ? q : q * 1000, old?["id"]) is { } twin) throw new OpsException("WASTE_DUPLICATE", ("ref", twin));
        return new(at, q, unit, r.CategoryId.Value, r.CenterId.Value, center["name_ar"]!, vehicle, driver, tour?["id"], commune, sector, Check.Opt(r.Notes, "notes"));
    }
    public static string Record(Tx tx, Entry r)
    {
        var v = Validate(tx, r);
        var id = tx.Scalar("INSERT INTO ops.waste_records (ref, kind, at, quantity, unit, category_id, center_id, destination, vehicle_id, driver_id, tour_id, commune_id, sector_id, notes, created_by) VALUES ($1,'MANUAL',$2::timestamptz,$3,$4,$5,$6,$7,$8,$9::uuid,$10::uuid,$11,$12::uuid,$13,$14) RETURNING id",
            tx.Ref($"DCH-{r.Date!.Value.Year}", 5), v.At, v.Quantity, v.Unit, v.Category, v.Center, v.Place, v.Vehicle, v.Driver, v.Tour, v.Commune, v.Sector, v.Notes, tx.Me.Id)!;
        return tx.Doc("waste", id);
    }
    private static void Write(Tx tx, Guid id, Values v, object? editor) =>
        tx.Exec("UPDATE ops.waste_records SET at=$2::timestamptz, quantity=$3, unit=$4, category_id=$5, center_id=$6, destination=$7, vehicle_id=$8, driver_id=$9::uuid, tour_id=$10::uuid, commune_id=$11, sector_id=$12::uuid, notes=$13, edited_by=coalesce($14::uuid, edited_by) WHERE id=$1",
            id, v.At, v.Quantity, v.Unit, v.Category, v.Center, v.Place, v.Vehicle, v.Driver, v.Tour, v.Commune, v.Sector, v.Notes, editor);
    private static Row Open(Tx tx, Guid id, string status)
    {
        var w = tx.Lock("waste_records", id);
        if (w["kind"] != "MANUAL" && status != "APPROVE") throw new OpsException("WASTE_LOCKED"); // records made before manual entry are history
        if (w["status"] == "VOID") throw new OpsException("WASTE_LOCKED");
        if (status == "RECORDED" && w["status"] == "APPROVED") throw new OpsException("CORRECTION_REQUIRED");
        if (status == "APPROVED" && w["status"] != "APPROVED") throw new OpsException("INVALID_TRANSITION");
        return w;
    }
    /// <summary>Before approval, the author corrects typing mistakes; so may whoever approves records.</summary>
    private static void Mine(Tx tx, Row w) { if (w["created_by"] != tx.Me.Id.ToString() && !tx.Me.Can("waste.approve")) throw new OpsException("FORBIDDEN"); }
    private const string Snapshot = "SELECT doc - ARRAY['createdAt','updatedAt','version','approvedAt','approvedBy','grossT','tareT','weighbridgeRef','photoId','voidReason','createdBy'] FROM api.waste WHERE id = $1::uuid::text";

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/waste", (Entry r, HttpContext c) => c.Command("waste.record", "unload", tx => Record(tx, r)));
        api.MapPut("/waste/{id:guid}", (Guid id, Entry r, HttpContext c) => c.Command("waste.record", "update", tx =>
        {
            var w = Open(tx, id, "RECORDED"); Mine(tx, w); PeopleModule.Fresh(tx, "waste_records", id, r.Version);
            Write(tx, id, Validate(tx, r, w), tx.Me.Id);
            return tx.Doc("waste", id);
        }));
        api.MapPost("/waste/{id:guid}/approve", (Guid id, HttpContext c) => c.Command("waste.approve", "approve", tx =>
        {
            if (Open(tx, id, "APPROVE")["status"] != "RECORDED") throw new OpsException("INVALID_TRANSITION");
            tx.Exec("UPDATE ops.waste_records SET status='APPROVED', approved_by=$2, approved_at=now() WHERE id=$1", id, tx.Me.Id);
            return tx.Doc("waste", id);
        }));
        api.MapPost("/waste/{id:guid}/void", (Guid id, ReasonBody r, HttpContext c) => c.Command("waste.record", "cancel", tx =>
        {
            Mine(tx, Open(tx, id, "RECORDED"));
            tx.Exec("UPDATE ops.waste_records SET status='VOID', void_reason=$2, edited_by=$3 WHERE id=$1", id, Check.Reason(r.Reason), tx.Me.Id);
            return tx.Doc("waste", id);
        }));
        // An approved record: anyone who records quantities may ask; someone else who approves must decide.
        api.MapPost("/waste/{id:guid}/corrections", (Guid id, Entry r, HttpContext c) => c.Command("waste.record", "request", tx =>
        {
            var w = Open(tx, id, "APPROVED"); var reason = Check.Reason(r.Reason); Validate(tx, r, w);
            var made = tx.Scalar($"INSERT INTO ops.waste_corrections (ref, waste_id, kind, before, after, reason, requested_by) SELECT $2, $1::uuid, 'CHANGE', ({Snapshot}), $3::jsonb, $4, $5::uuid RETURNING id", id.ToString(), tx.Ref("COR", 4),
                JsonSerializer.Serialize(r with { Reason = null, Version = null, Confirmed = null }, Web), reason, tx.Me.Id)!;
            return tx.Doc("wasteCorrections", made);
        }));
        api.MapPost("/waste/{id:guid}/corrections/void", (Guid id, ReasonBody r, HttpContext c) => c.Command("waste.record", "request", tx =>
        {
            Open(tx, id, "APPROVED");
            return tx.Doc("wasteCorrections", tx.Scalar($"INSERT INTO ops.waste_corrections (ref, waste_id, kind, before, reason, requested_by) SELECT $2, $1::uuid, 'VOID', ({Snapshot}), $3, $4::uuid RETURNING id", id.ToString(), tx.Ref("COR", 4), Check.Reason(r.Reason), tx.Me.Id)!);
        }));
        api.MapPost("/waste-corrections/{id:guid}/decide", (Guid id, Decision r, HttpContext c) => c.Command("waste.approve", r.Accept ? "approve" : "reject", tx =>
        {
            var k = tx.Lock("waste_corrections", id);
            if (k["status"] != "PENDING") throw new OpsException("CORRECTION_DECIDED");
            tx.Exec("UPDATE ops.waste_corrections SET status=$2, decided_by=$3, decided_at=now(), decision_note=$4 WHERE id=$1", id, r.Accept ? "APPROVED" : "REJECTED", tx.Me.Id, r.Accept ? Check.Opt(r.Reason, "reason") : Check.Reason(r.Reason));
            if (r.Accept)
            {
                var wid = k.Id("waste_id"); var w = tx.Lock("waste_records", wid);
                tx.Set("ops.correction", id.ToString()); tx.Action("correct");
                if (k["kind"] == "VOID") tx.Exec("UPDATE ops.waste_records SET status='VOID', void_reason=$2 WHERE id=$1", wid, k["reason"]);
                else Write(tx, wid, Validate(tx, JsonSerializer.Deserialize<Entry>(k["after"]!, Web)! with { Confirmed = true }, w), null);
            }
            return tx.Doc("wasteCorrections", id);
        }));
        api.MapPost("/waste-categories", (Category r, HttpContext c) => c.Command("waste.configure", "create", tx => SaveCategory(tx, null, r)));
        api.MapPut("/waste-categories/{id:guid}", (Guid id, Category r, HttpContext c) => c.Command("waste.configure", "update", tx => SaveCategory(tx, id, r)));
        api.MapPost("/centers", (Center r, HttpContext c) => c.Command("waste.configure", "create", tx => SaveCenter(tx, null, r)));
        api.MapPut("/centers/{id:guid}", (Guid id, Center r, HttpContext c) => c.Command("waste.configure", "update", tx => SaveCenter(tx, id, r)));
    }
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };

    // The code of a category never changes: tours and exports refer to it.
    private static string SaveCategory(Tx tx, Guid? id, Category r)
    {
        object?[] v = [Check.Text(r.NameAr, "nameAr", 120), Check.Text(r.NameFr, "nameFr", 120), Check.Text(r.NameEn, "nameEn", 120), Check.Of(r.Status ?? "ACTIVE", "status", "ACTIVE", "INACTIVE"), r.Official == true, r.Position ?? 100];
        if (id is not { } i) return tx.Doc("wasteCategories", tx.Scalar("INSERT INTO ops.waste_categories (name_ar, name_fr, name_en, status, official, position, code) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [.. v, string.IsNullOrWhiteSpace(r.Code) ? tx.Ref("CAT", 3) : Check.Text(r.Code, "code", 40)])!);
        PeopleModule.Fresh(tx, "waste_categories", i, r.Version);
        tx.Exec("UPDATE ops.waste_categories SET name_ar=$1, name_fr=$2, name_en=$3, status=$4, official=$5, position=$6 WHERE id=$7", [.. v, i]);
        return tx.Doc("wasteCategories", i);
    }
    private static string SaveCenter(Tx tx, Guid? id, Center r)
    {
        var p = Check.Point(r.Lat, r.Lng);
        object?[] v = [Check.Text(r.NameAr, "nameAr", 160), Check.Opt(r.NameFr, "nameFr", 160), string.IsNullOrEmpty(r.CommuneId) ? null : r.CommuneId, p, p is null ? "UNKNOWN" : r.LocationSource == "MOBILE_GPS" ? "MOBILE_GPS" : "MANUAL", Check.Of(r.Status ?? "ACTIVE", "status", "ACTIVE", "INACTIVE"), Check.Opt(r.Notes, "notes")];
        if (id is not { } i) return tx.Doc("centers", tx.Scalar("INSERT INTO ops.unloading_centers (name_ar, name_fr, commune_id, geom, location_source, status, notes, code) VALUES ($1,$2,$3,$4::geometry,$5,$6,$7,$8) RETURNING id", [.. v, string.IsNullOrWhiteSpace(r.Code) ? tx.Ref("CTR", 3) : Check.Text(r.Code, "code", 40)])!);
        PeopleModule.Fresh(tx, "unloading_centers", i, r.Version);
        tx.Exec("UPDATE ops.unloading_centers SET name_ar=$1, name_fr=$2, commune_id=$3, geom=$4::geometry, location_source=$5, status=$6, notes=$7 WHERE id=$8", [.. v, i]);
        return tx.Doc("centers", i);
    }
}
