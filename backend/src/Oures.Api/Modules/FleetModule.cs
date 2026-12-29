using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class FleetModule
{
    public sealed record Fuel(Guid VehicleId, DateOnly? Date, decimal Liters, decimal? CostDa, int? OdometerKm, string? ReceiptRef);
    public sealed record Position(Guid VehicleId, double? Lat, double? Lng, string? Note);
    public sealed record Device(string? Serial, string? DataSource);
    public sealed record Install(Guid VehicleId, DateOnly? Date);
    public sealed record Gps(string? Status);

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/fuel", (Fuel r, HttpContext c) => c.Command("fleet.manage", "create", tx =>
        {
            tx.Lock("vehicles", r.VehicleId);
            if (r.Date is null || !tx.Is("SELECT $1::date <= current_date", r.Date)) throw new OpsException("INVALID_VALUE", ("field", "date"));
            if (r.OdometerKm is not null && tx.Is("SELECT EXISTS (SELECT 1 FROM ops.fuel_records WHERE vehicle_id = $1 AND ((day < $2::date AND odometer_km > $3::int) OR (day > $2::date AND odometer_km < $3::int)))", r.VehicleId, r.Date, r.OdometerKm)) throw new OpsException("ODOMETER_ORDER");
            return tx.Doc("fuel", tx.Scalar("INSERT INTO ops.fuel_records (vehicle_id, day, liters, cost_da, odometer_km, receipt_ref, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", r.VehicleId, r.Date, r.Liters, r.CostDa, r.OdometerKm, Check.Opt(r.ReceiptRef, "receiptRef", 80), tx.Me.Id)!);
        }));
        // A typed position is always stored as MANUAL.
        api.MapPost("/positions", (Position r, HttpContext c) => c.Command("tour.operate", "create", tx =>
        {
            tx.Lock("vehicles", r.VehicleId);
            return tx.Doc("vehicleLocations", tx.Scalar("INSERT INTO ops.vehicle_positions (vehicle_id, geom, source, recorded_at, recorded_by, note) VALUES ($1,$2::geometry,'MANUAL',now(),$3,$4) RETURNING id", r.VehicleId, Check.Point(r.Lat, r.Lng) ?? throw new OpsException("LOCATION_REQUIRED"), tx.Me.Id, Check.Opt(r.Note, "note", 300))!);
        }));
        api.MapPost("/gps-devices", (Device r, HttpContext c) => c.Command("gps.manage", "create", tx => tx.Doc("gpsDevices", tx.Scalar("INSERT INTO ops.gps_devices (code, serial, data_source) VALUES ($1,$2,$3) RETURNING id", tx.Ref("GPS", 3), Check.Text(r.Serial, "serial", 80), Check.Opt(r.DataSource, "dataSource", 120))!)));
        api.MapPost("/gps-devices/{id:guid}/install", (Guid id, Install r, HttpContext c) => c.Command("gps.manage", "install", tx =>
        {
            var d = tx.Lock("gps_devices", id); var v = tx.Lock("vehicles", r.VehicleId);
            if (d["vehicle_id"] is not null || v["gps_status"] != "NOT_INSTALLED") throw new OpsException("INVALID_TRANSITION");
            if (r.Date is null || !tx.Is("SELECT $1::date <= current_date", r.Date)) throw new OpsException("INVALID_VALUE", ("field", "installedOn"));
            tx.Exec("UPDATE ops.gps_devices SET vehicle_id=$2, installed_on=$3 WHERE id=$1", id, r.VehicleId, r.Date);
            tx.Exec("UPDATE ops.vehicles SET gps_status='DEVICE_INSTALLED' WHERE id=$1", r.VehicleId);
            return tx.Doc("vehicles", r.VehicleId);
        }));
        api.MapPost("/vehicles/{id:guid}/gps-status", (Guid id, Gps r, HttpContext c) => c.Command("gps.manage", "gps", tx =>
        {
            var v = tx.Lock("vehicles", id);
            string[] next = v["gps_status"] switch
            {
                "NOT_INSTALLED" => throw new OpsException("GPS_DEVICE_REQUIRED"), "DEVICE_INSTALLED" => ["PENDING_CONNECTION", "UNDER_MAINTENANCE", "NOT_INSTALLED"], "PENDING_CONNECTION" => ["CONNECTED", "UNDER_MAINTENANCE", "NOT_INSTALLED"],
                "CONNECTED" => ["DISCONNECTED", "UNDER_MAINTENANCE"], "DISCONNECTED" => ["CONNECTED", "UNDER_MAINTENANCE", "NOT_INSTALLED"], _ => ["PENDING_CONNECTION", "NOT_INSTALLED"],
            };
            if (!next.Contains(r.Status)) throw new OpsException("INVALID_TRANSITION");
            tx.Exec("UPDATE ops.vehicles SET gps_status=$2 WHERE id=$1", id, r.Status); // CONNECTED is refused by the database without verified telemetry
            if (r.Status == "NOT_INSTALLED") tx.Exec("UPDATE ops.gps_devices SET vehicle_id=NULL, installed_on=NULL, verification='UNVERIFIED' WHERE vehicle_id=$1", id);
            return tx.Doc("vehicles", id);
        }));
    }
}
