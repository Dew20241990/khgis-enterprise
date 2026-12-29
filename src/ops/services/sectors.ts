import type { Position } from 'geojson';
import type { OpsDb, Tx } from '../core/db';
import { fail } from '../core/errors';
import { communeById } from '../domain/admin';
import type { AreaGeometry, CommuneBoundary, Sector } from '../domain/types';
import { areaOf, assertArea, findOverlaps, mergeAreas, sectorAt, snapArea, splitArea } from '../geo/sectorGeometry';
import { addDays, nextCode, requireText } from './common';

export interface SectorInput {
  code?: string; nameAr: string; nameFr?: string; communeId: string; managerId?: string | null; geometry: AreaGeometry; source: string;
  /** Set only after the user has seen the overlap and accepts it. */
  acceptOverlap?: boolean;
}

function refuseOverlap(tx: Tx, geometry: AreaGeometry, accept: boolean | undefined, ignore: string[] = []): void {
  if (accept) return;
  const found = findOverlaps(geometry, tx.all('sectors'), ignore);
  if (found.length) fail('GEOM_OVERLAP', { sectors: found.map((o) => o.code).join(', '), area: found.reduce((s, o) => s + o.areaM2, 0) });
}
function insertSector(tx: Tx, i: Omit<SectorInput, 'acceptOverlap'>, parentIds: string[]): Sector {
  const nameAr = requireText(i.nameAr, 'REQUIRED');
  if (!communeById(i.communeId)) fail('INVALID_REFERENCE', { entity: 'communes' });
  tx.ref('employees', i.managerId);
  assertArea(i.geometry);
  const code = i.code?.trim() || nextCode(tx, 'sectors', 'code', 'SEC', 3);
  if (tx.all('sectors').some((s) => s.code.toLowerCase() === code.toLowerCase())) fail('DUPLICATE_CODE', { code });
  return tx.insert('sectors', {
    code, nameAr, nameFr: i.nameFr?.trim() ?? '', communeId: i.communeId, geometry: snapArea(i.geometry), geometryVersion: 1, areaM2: areaOf(i.geometry),
    status: 'ACTIVE', managerId: i.managerId ?? null, source: i.source, parentIds,
  }, parentIds.length ? 'derive' : 'create');
}

export const createSector = (db: OpsDb, i: SectorInput): Promise<Sector> => db.run('sector.manage', (tx) => {
  assertArea(i.geometry);
  refuseOverlap(tx, i.geometry, i.acceptOverlap);
  return insertSector(tx, i, []);
});

export const updateSector = (db: OpsDb, id: string, i: { nameAr: string; nameFr: string; managerId: string | null; status: 'ACTIVE' | 'INACTIVE' }): Promise<Sector> =>
  db.run('sector.manage', (tx) => {
    const s = tx.must('sectors', id);
    if (s.status === 'SUPERSEDED') fail('SECTOR_NOT_ACTIVE', { code: s.code });
    tx.ref('employees', i.managerId);
    return tx.update('sectors', id, { nameAr: requireText(i.nameAr, 'REQUIRED'), nameFr: i.nameFr.trim(), managerId: i.managerId, status: i.status });
  });

/** Assets follow the boundary; finished operations keep the sector they were recorded with. */
function relocateAssets(tx: Tx, affected: string[]): void {
  const active = tx.all('sectors');
  for (const coll of ['points', 'containers', 'lighting'] as const) {
    for (const a of tx.all(coll)) {
      const inside = sectorAt(a.lat, a.lng, active);
      if (inside ? inside.id !== a.sectorId && (a.sectorId === null || affected.includes(a.sectorId) || affected.includes(inside.id)) : a.sectorId !== null && affected.includes(a.sectorId) && tx.find('sectors', a.sectorId)?.status !== 'ACTIVE') {
        tx.update(coll, a.id, { sectorId: inside?.id ?? null }, 'relocate');
      }
    }
  }
  for (const w of tx.all('workOrders')) {
    if (!w.sectorId || !affected.includes(w.sectorId) || ['SUBMITTED', 'VERIFIED', 'CLOSED', 'REJECTED', 'CANCELLED'].includes(w.status)) continue;
    const coll = ({ point: 'points', container: 'containers', lighting: 'lighting' } as const)[w.targetType as 'point'];
    const sector = coll && tx.find('sectors', tx.find(coll, w.targetId)?.sectorId);
    if (sector && sector.id !== w.sectorId) tx.update('workOrders', w.id, { sectorId: sector.id, sectorCode: sector.code, sectorVersion: sector.geometryVersion }, 'relocate');
  }
}
function supersede(tx: Tx, s: Sector): void {
  tx.update('sectors', s.id, { status: 'SUPERSEDED' }, 'supersede');
  for (const a of tx.all('assignments')) {
    if (a.sectorId !== s.id || a.status !== 'ACTIVE' || (a.endDate !== null && a.endDate < tx.today)) continue;
    tx.update('assignments', a.id, a.startDate >= tx.today ? { status: 'CANCELLED' } : { status: 'ENDED', endDate: addDays(tx.today, -1) }, 'end');
  }
}

export const changeBoundary = (db: OpsDb, id: string, geometry: AreaGeometry, reason: string, acceptOverlap = false): Promise<Sector> =>
  db.run('sector.manage', (tx) => {
    const s = tx.must('sectors', id);
    if (s.status === 'SUPERSEDED') fail('SECTOR_NOT_ACTIVE', { code: s.code });
    const why = requireText(reason);
    assertArea(geometry);
    refuseOverlap(tx, geometry, acceptOverlap, [id]);
    tx.insert('sectorVersions', { sectorId: id, version: s.geometryVersion, geometry: s.geometry, areaM2: s.areaM2, validTo: tx.now, reason: why }, 'archive');
    const next = tx.update('sectors', id, { geometry: snapArea(geometry), areaM2: areaOf(geometry), geometryVersion: s.geometryVersion + 1 }, 'boundary');
    relocateAssets(tx, [id]);
    return next;
  });

type Part = { code?: string; nameAr: string; nameFr?: string };
export const splitSector = (db: OpsDb, id: string, line: Position[], parts: [Part, Part]): Promise<[Sector, Sector]> =>
  db.run('sector.manage', (tx) => {
    const s = tx.must('sectors', id);
    if (s.status !== 'ACTIVE') fail('SECTOR_NOT_ACTIVE', { code: s.code });
    const [a, b] = splitArea(s.geometry, line);
    supersede(tx, s);
    const base = { communeId: s.communeId, managerId: s.managerId, source: s.source };
    const out: [Sector, Sector] = [insertSector(tx, { ...base, ...parts[0], geometry: a }, [id]), insertSector(tx, { ...base, ...parts[1], geometry: b }, [id])];
    relocateAssets(tx, [id]);
    return out;
  });

export const mergeSectors = (db: OpsDb, ids: string[], part: Part): Promise<Sector> => db.run('sector.manage', (tx) => {
  const list = [...new Set(ids)].map((id) => tx.must('sectors', id));
  if (list.length < 2) fail('MERGE_COUNT');
  const inactive = list.find((s) => s.status !== 'ACTIVE');
  if (inactive) fail('SECTOR_NOT_ACTIVE', { code: inactive.code });
  if (new Set(list.map((s) => s.communeId)).size > 1) fail('MERGE_COMMUNE');
  const geometry = mergeAreas(list.map((s) => s.geometry));
  list.forEach((s) => supersede(tx, s));
  const merged = insertSector(tx, { ...part, communeId: list[0].communeId, managerId: list[0].managerId, source: list[0].source, geometry }, list.map((s) => s.id));
  relocateAssets(tx, list.map((s) => s.id));
  return merged;
});

/** Stores an imported commune boundary with its origin; a new import replaces the previous one and the journal keeps the change. */
export const importCommuneBoundary = (db: OpsDb, i: { communeId: string; geometry: AreaGeometry; source: string; fileName: string; verified: boolean }): Promise<CommuneBoundary> =>
  db.run('geo.import', (tx) => {
    if (!communeById(i.communeId)) fail('INVALID_REFERENCE', { entity: 'communes' });
    assertArea(i.geometry);
    const data = { ...i, source: requireText(i.source, 'REQUIRED'), areaM2: areaOf(i.geometry), importedOn: tx.today };
    const existing = tx.all('communeBoundaries').find((b) => b.communeId === i.communeId);
    return existing ? tx.update('communeBoundaries', existing.id, data, 'import') : tx.insert('communeBoundaries', data, 'import');
  });
