import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readAreas } from './geoImport';

const square = [[[7.1, 35.4], [7.2, 35.4], [7.2, 35.5], [7.1, 35.5], [7.1, 35.4]]];
const file = (name: string, data: string | Uint8Array) => {
  const bytes = typeof data === 'string' ? strToU8(data) : data; const f = new File([bytes as BlobPart], name);
  Object.assign(f, { arrayBuffer: async () => bytes.slice().buffer, text: async () => new TextDecoder().decode(bytes) }); return f;
};
const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Test</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${square[0].map((c) => c.join(',')).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
const geojson = JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Test' }, geometry: { type: 'Polygon', coordinates: square } }, { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [7, 35] } }] });

describe('boundary files', () => {
  it.each([['GeoJSON', file('a.geojson', geojson)], ['KML', file('a.kml', kml)], ['KMZ', file('a.kmz', zipSync({ 'doc.kml': strToU8(kml) }))]])('%s: keeps areas and ignores other shapes', async (_, f) => {
    const r = await readAreas(f);
    expect(r).toHaveLength(1); expect(r[0].geometry.type).toBe('Polygon'); expect(r[0].geometry.coordinates[0]).toHaveLength(5); expect(r[0].properties?.name).toBe('Test');
  });
  it('refuses a file without areas and an unreadable one', async () => {
    await expect(readAreas(file('b.geojson', '{"type":"FeatureCollection","features":[]}'))).rejects.toThrow();
    await expect(readAreas(file('b.geojson', 'nonsense'))).rejects.toThrow();
  });
});
