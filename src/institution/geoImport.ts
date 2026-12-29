import type { Feature, FeatureCollection } from 'geojson';
import { kml } from '@tmcw/togeojson';
import { validateCrs, validateGeometry } from '@/lib/geometry';
import type { AreaGeometry } from '@/ops/domain/types';
import { ApiError } from './core/client';

const bad = (code: 'IMPORT_FORMAT' | 'IMPORT_EMPTY' | 'IMPORT_CRS') => new ApiError(code, 0);
const parseKml = (text: string): FeatureCollection => { const d = new DOMParser().parseFromString(text, 'text/xml'); if (d.querySelector('parsererror')) throw bad('IMPORT_FORMAT'); return kml(d) as FeatureCollection; };
/** Reads polygons from GeoJSON, KML, KMZ or a zipped Shapefile (reprojected to WGS 84 from its .prj). The server validates them again. */
export async function readAreas(file: File): Promise<Feature<AreaGeometry>[]> {
  const ext = file.name.toLowerCase().split('.').pop(); let fc: FeatureCollection;
  try {
    if (ext === 'kml') fc = parseKml(await file.text());
    else if (ext === 'kmz') { const { unzipSync, strFromU8 } = await import('fflate'); const z = unzipSync(new Uint8Array(await file.arrayBuffer())); const k = Object.keys(z).find((n) => n.toLowerCase().endsWith('.kml')); if (!k) throw bad('IMPORT_FORMAT'); fc = parseKml(strFromU8(z[k])); }
    else if (ext === 'zip') { const { default: shp } = await import('shpjs'); const r = await shp(await file.arrayBuffer()); fc = { type: 'FeatureCollection', features: (Array.isArray(r) ? r : [r]).flatMap((x) => x.features) } as FeatureCollection; }
    else { const j = JSON.parse(await file.text()) as FeatureCollection | Feature; if (validateCrs(j)) throw bad('IMPORT_CRS'); fc = j.type === 'Feature' ? { type: 'FeatureCollection', features: [j] } : j; if (!Array.isArray(fc.features)) throw bad('IMPORT_FORMAT'); }
  } catch (e) { throw e instanceof ApiError ? e : bad('IMPORT_FORMAT'); }
  const areas = fc.features.filter((f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon');
  if (!areas.length) throw bad('IMPORT_EMPTY');
  if (areas.some((f) => validateGeometry(f.geometry)?.includes('projected'))) throw bad('IMPORT_CRS');
  return areas as Feature<AreaGeometry>[];
}
