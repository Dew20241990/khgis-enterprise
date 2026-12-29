import type { OpsDb, NewRecord, Tx } from '../core/db';
import { fail } from '../core/errors';
import { communeById } from '../domain/admin';
import { REGISTRY, isSpot, type FieldSpec, type RegistryName, type RegistrySpec } from '../domain/fields';
import type { Collections } from '../domain/types';
import { LOCATION_SOURCES } from '../domain/types';
import { sectorAt } from '../geo/sectorGeometry';
import { isDay, nextCode, validLocation } from './common';

export type Values = Record<string, unknown>;
const blank = (v: unknown): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

function checkField(tx: Tx, f: FieldSpec, raw: unknown): unknown {
  const v = typeof raw === 'string' ? raw.trim() : raw;
  const bad = () => fail('INVALID_VALUE', { field: f.key });
  if (blank(v)) {
    if (f.required) fail('REQUIRED', { field: f.key });
    return f.kind === 'refs' || f.kind === 'photos' || f.kind === 'days' ? [] : (f.empty ?? null);
  }
  switch (f.kind) {
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v) || (f.integer && !Number.isInteger(v)) || (f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) bad();
      return v;
    case 'enum': if (!f.options?.includes(v as string)) bad(); return v;
    case 'date': if (!isDay(v)) bad(); return v;
    case 'commune': if (!communeById(v as string)) fail('INVALID_REFERENCE', { entity: 'communes' }); return v;
    case 'ref': tx.ref(f.coll!, v as string); return v;
    case 'refs': if (!Array.isArray(v)) bad(); (v as string[]).forEach((id) => tx.ref(f.coll!, id)); return [...new Set(v as string[])];
    case 'photos': if (!Array.isArray(v)) bad(); return v;
    case 'days': if (!Array.isArray(v) || v.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) bad(); return [...new Set(v as number[])].sort();
    default: if (typeof v !== 'string' || v.length > 2000) bad(); return v;
  }
}

/** Validates form values against the register definition and refuses any key the register does not own. */
function clean(tx: Tx, spec: RegistrySpec, values: Values, previous?: Values): Values {
  const owned = new Set(spec.fields.flatMap((f) => (f.kind === 'location' ? ['lat', 'lng', 'locationSource'] : [f.key])));
  for (const key of Object.keys(values)) if (!owned.has(key)) fail('LOCKED_FIELD', { field: key });
  const merged: Values = { ...spec.defaults, ...previous, ...values };
  const out: Values = {};
  for (const f of spec.fields) {
    if (f.kind !== 'location') { out[f.key] = checkField(tx, f, merged[f.key]); continue; }
    const lat = merged.lat ?? null; const lng = merged.lng ?? null;
    if (lat === null && lng === null) { Object.assign(out, { lat: null, lng: null, locationSource: 'UNKNOWN' }); continue; }
    if (!validLocation(lat, lng)) fail('LOCATION_INVALID');
    const source = merged.locationSource;
    Object.assign(out, { lat, lng, locationSource: LOCATION_SOURCES.includes(source as never) && source !== 'UNKNOWN' ? source : 'MANUAL' });
  }
  return out;
}

function businessRules(tx: Tx, name: RegistryName, v: Values, id?: string): void {
  if (name === 'teams') {
    const members = v.memberIds as string[];
    if (!members.includes(v.leaderId as string)) fail('LEADER_NOT_MEMBER');
  }
  if (name === 'employees' && v.username) {
    const other = tx.all('employees').find((e) => e.username === v.username && e.id !== id);
    if (other) fail('DUPLICATE_CODE', { code: String(v.username) });
  }
  if (name === 'vehicles') {
    const same = tx.all('vehicles').find((x) => x.id !== id && x.registration.replace(/\s/g, '') === String(v.registration).replace(/\s/g, ''));
    if (same) fail('DUPLICATE_CODE', { code: String(v.registration) });
    if (v.driverId && tx.must('employees', v.driverId as string).function !== 'driver') fail('DRIVER_FUNCTION');
  }
  if ('sectorId' in v) {
    // A precise position decides the sector when the form leaves it empty.
    if (!v.sectorId && typeof v.lat === 'number') v.sectorId = sectorAt(v.lat, v.lng as number, tx.all('sectors'))?.id ?? null;
    const s = tx.find('sectors', v.sectorId as string | null);
    if (s && s.communeId !== v.communeId) fail('INVALID_VALUE', { field: 'sectorId' });
  }
}

export function createRecord<N extends RegistryName>(db: OpsDb, name: N, values: Values): Promise<Collections[N]> {
  const spec = REGISTRY[name] as unknown as RegistrySpec;
  return db.run(spec.permission, (tx) => {
    const v = clean(tx, spec, values);
    if (!v.code) v.code = nextCode(tx, name, 'code', spec.prefix, spec.pad);
    if (tx.all(name).some((r) => r.code.toLowerCase() === String(v.code).toLowerCase())) fail('DUPLICATE_CODE', { code: String(v.code) });
    businessRules(tx, name, v);
    if (name === 'points') v.spotState = isSpot(v.type as string) ? 'OPEN' : null;
    return tx.insert(name, { ...spec.defaults, ...v } as unknown as NewRecord<N>);
  });
}

export function updateRecord<N extends RegistryName>(db: OpsDb, name: N, id: string, values: Values): Promise<Collections[N]> {
  const spec = REGISTRY[name] as unknown as RegistrySpec;
  return db.run(spec.permission, (tx) => {
    const prev = tx.must(name, id);
    const v = clean(tx, spec, values, prev as unknown as Values);
    if (tx.all(name).some((r) => r.id !== id && r.code.toLowerCase() === String(v.code).toLowerCase())) fail('DUPLICATE_CODE', { code: String(v.code) });
    businessRules(tx, name, v, id);
    if (name === 'points' && isSpot(v.type as string) !== isSpot((prev as Collections['points']).type)) v.spotState = isSpot(v.type as string) ? 'OPEN' : null;
    return tx.update(name, id, v as Partial<NewRecord<N>>);
  });
}
