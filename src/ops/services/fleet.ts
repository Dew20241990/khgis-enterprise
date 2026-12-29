import type { OpsDb } from '../core/db';
import { fail } from '../core/errors';
import type { AreaGeometry, FuelRecord, GpsDevice, GpsStatus, GreenSpace, Vehicle, VehicleLocation } from '../domain/types';
import { areaOf, assertArea } from '../geo/sectorGeometry';
import { isDay, nextCode, requireText, validLocation } from './common';

export const recordFuel = (db: OpsDb, i: { vehicleId: string; date: string; liters: number; costDa?: number | null; odometerKm?: number | null; receiptRef?: string }): Promise<FuelRecord> =>
  db.run('fleet.manage', (tx) => {
    tx.must('vehicles', i.vehicleId);
    if (!isDay(i.date) || i.date > tx.today) fail('INVALID_VALUE', { field: 'date' });
    if (!Number.isFinite(i.liters) || i.liters <= 0 || i.liters > 2000) fail('INVALID_VALUE', { field: 'liters' });
    const km = i.odometerKm ?? null;
    if (i.costDa !== undefined && i.costDa !== null && i.costDa < 0) fail('INVALID_VALUE', { field: 'costDa' });
    if (km !== null && tx.all('fuel').some((f) => f.vehicleId === i.vehicleId && f.odometerKm !== null && ((f.date < i.date && f.odometerKm > km) || (f.date > i.date && f.odometerKm < km)))) fail('ODOMETER_ORDER');
    return tx.insert('fuel', { vehicleId: i.vehicleId, date: i.date, liters: i.liters, costDa: i.costDa ?? null, odometerKm: km, receiptRef: i.receiptRef?.trim() ?? '' });
  });

export const recordManualLocation = (db: OpsDb, i: { vehicleId: string; lat: number; lng: number; note?: string }): Promise<VehicleLocation> => db.run('tour.operate', (tx) => {
  tx.must('vehicles', i.vehicleId);
  if (!validLocation(i.lat, i.lng)) fail('LOCATION_INVALID');
  return tx.insert('vehicleLocations', { vehicleId: i.vehicleId, lat: i.lat, lng: i.lng, source: 'MANUAL', recordedAt: tx.now, note: i.note?.trim() ?? '' });
});

export const registerDevice = (db: OpsDb, i: { serial: string; dataSource?: string }): Promise<GpsDevice> => db.run('gps.manage', (tx) => {
  const serial = requireText(i.serial, 'REQUIRED');
  if (tx.all('gpsDevices').some((d) => d.serial.toLowerCase() === serial.toLowerCase())) fail('DUPLICATE_CODE', { code: serial });
  return tx.insert('gpsDevices', { code: nextCode(tx, 'gpsDevices', 'code', 'GPS', 3), serial, vehicleId: null, installedOn: null, lastCommunicationAt: null, dataSource: i.dataSource?.trim() ?? '', verification: 'UNVERIFIED' });
});
export const installDevice = (db: OpsDb, deviceId: string, vehicleId: string, date: string): Promise<Vehicle> => db.run('gps.manage', (tx) => {
  const d = tx.must('gpsDevices', deviceId);
  const v = tx.must('vehicles', vehicleId);
  if (v.gpsStatus !== 'NOT_INSTALLED' || d.vehicleId) fail('INVALID_TRANSITION', { from: v.gpsStatus, to: 'DEVICE_INSTALLED' });
  if (!isDay(date) || date > tx.today) fail('INVALID_VALUE', { field: 'installedOn' });
  tx.update('gpsDevices', deviceId, { vehicleId, installedOn: date }, 'install');
  return tx.update('vehicles', vehicleId, { gpsStatus: 'DEVICE_INSTALLED' }, 'gps');
});

/** Last message really received from a device. The platform has no telemetry gateway yet, so there is none. */
export type TelemetryProof = (device: GpsDevice) => { receivedAt: string; source: string } | null;
export const noTelemetry: TelemetryProof = () => null;

const GPS_NEXT: Record<GpsStatus, readonly GpsStatus[]> = {
  NOT_INSTALLED: [], // leaves this status only through installDevice
  DEVICE_INSTALLED: ['PENDING_CONNECTION', 'UNDER_MAINTENANCE', 'NOT_INSTALLED'],
  PENDING_CONNECTION: ['CONNECTED', 'UNDER_MAINTENANCE', 'NOT_INSTALLED'],
  CONNECTED: ['DISCONNECTED', 'UNDER_MAINTENANCE'],
  DISCONNECTED: ['CONNECTED', 'UNDER_MAINTENANCE', 'NOT_INSTALLED'],
  UNDER_MAINTENANCE: ['PENDING_CONNECTION', 'NOT_INSTALLED'],
};
export const nextGpsStatuses = (s: GpsStatus): readonly GpsStatus[] => GPS_NEXT[s];
export const setGpsStatus = (db: OpsDb, vehicleId: string, to: GpsStatus, proof: TelemetryProof = noTelemetry): Promise<Vehicle> => db.run('gps.manage', (tx) => {
  const v = tx.must('vehicles', vehicleId);
  if (!GPS_NEXT[v.gpsStatus].includes(to)) fail(v.gpsStatus === 'NOT_INSTALLED' ? 'GPS_DEVICE_REQUIRED' : 'INVALID_TRANSITION', { from: v.gpsStatus, to });
  const device = tx.all('gpsDevices').find((d) => d.vehicleId === vehicleId) ?? fail('GPS_DEVICE_REQUIRED');
  if (to === 'CONNECTED') {
    const p = proof(device);
    if (!p) fail('GPS_NO_TELEMETRY');
    tx.update('gpsDevices', device.id, { lastCommunicationAt: p.receivedAt, dataSource: p.source, verification: 'VERIFIED' }, 'gps');
  }
  if (to === 'NOT_INSTALLED') tx.update('gpsDevices', device.id, { vehicleId: null, installedOn: null, verification: 'UNVERIFIED' }, 'uninstall');
  return tx.update('vehicles', vehicleId, { gpsStatus: to }, 'gps');
});

export const setGreenBoundary = (db: OpsDb, id: string, geometry: AreaGeometry): Promise<GreenSpace> => db.run('asset.manage', (tx) => {
  assertArea(geometry);
  return tx.update('green', id, { geometry, areaM2: areaOf(geometry) }, 'boundary');
});
