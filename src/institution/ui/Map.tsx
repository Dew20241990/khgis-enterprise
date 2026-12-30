import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CircleMarker, MapContainer, Polygon, Polyline, ScaleControl, TileLayer, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import L from 'leaflet';
import type { MultiPolygon, Polygon as Poly, Position } from 'geojson';
import { cn } from '@/lib/cn';
import { BASEMAPS } from '@/lib/basemaps';
import { useSession, type MapProvider } from '../core/store';
import { useL } from './kit';

/** Start view on the town of Khenchela; only a camera position, not an asset. */
const START: [number, number] = [35.4355, 7.1433];
type Area = Poly | MultiPolygon;
// eslint-disable-next-line react-refresh/only-export-components
export const rings = (g: Area): [number, number][][][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p.map((r) => r.map(([x, y]) => [y, x] as [number, number])));

/** Fits the view when `signature` changes, not at every data refresh. */
function Fit({ points, signature }: { points: [number, number][]; signature: string }) {
  const map = useMap();
  useEffect(() => {
    if (points.length) map.fitBounds(L.latLngBounds(points).pad(0.15), { maxZoom: 16, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, map]);
  useEffect(() => { const o = new ResizeObserver(() => map.invalidateSize()); o.observe(map.getContainer()); return () => o.disconnect(); }, [map]);
  return null;
}
const plain = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** The background chosen by the institution. Its absence never hides the records drawn over it. */
export function Background({ id }: { id?: string }) {
  const list = useSession((s) => s.data.mapProviders); const l = useL(); const [failed, setFailed] = useState(false);
  const p: Pick<MapProvider, 'code' | 'url' | 'overlayUrls' | 'attribution' | 'maxZoom'> = list.find((x) => x.enabled && x.code === id) ?? list.find((x) => x.enabled && x.kind === 'streets') ?? list.find((x) => x.enabled) ?? { code: 'osm', url: BASEMAPS.osm.url, overlayUrls: [], attribution: '© OpenStreetMap contributors', maxZoom: 19 };
  const common = { maxZoom: 22, maxNativeZoom: p.maxZoom, subdomains: 'abc' };
  return <><TileLayer key={p.code + p.url} url={p.url} attribution={plain(p.attribution)} {...common} eventHandlers={{ tileerror: () => setFailed(true), tileload: () => setFailed(false) }} />{p.overlayUrls.map((u) => <TileLayer key={u} url={u} {...common} />)}{failed && <div className="no-paper pointer-events-none absolute bottom-10 left-1/2 z-[450] w-max max-w-[80%] -translate-x-1/2 text-center rounded-lg bg-ink-900/80 px-3 py-1.5 text-xs text-white" role="status" dir="auto">{l.t('m.noBackground')}</div>}</>;
}
export function BaseMap({ children, className, fit = [], signature = '', basemap }: { children?: ReactNode; className?: string; fit?: [number, number][]; signature?: string; basemap?: string }) {
  return (
    <div dir="ltr" className={cn('relative isolate overflow-hidden rounded-xl border border-ink-200 dark:border-ink-800', className)}>
      <MapContainer center={START} zoom={12} zoomControl={false} className="h-full w-full" preferCanvas>
        <Background id={basemap} /><ZoomControl position="bottomright" /><ScaleControl position="bottomleft" imperial={false} />
        <Fit points={fit} signature={signature} />{children}
      </MapContainer>
    </div>
  );
}
export function AreaShape({ geometry, color, selected, dashed, onClick, children, fill = 0.15, interactive = true }: { interactive?: boolean; geometry: Area; color: string; selected?: boolean; dashed?: boolean; onClick?: () => void; children?: ReactNode; fill?: number }) {
  const positions = useMemo(() => rings(geometry), [geometry]);
  return <Polygon positions={positions} interactive={interactive} pathOptions={{ color, weight: selected ? 4 : 2, fillOpacity: selected ? fill + 0.15 : fill, dashArray: dashed ? '6 6' : undefined }} eventHandlers={onClick ? { click: (e) => { L.DomEvent.stopPropagation(e); onClick(); } } : undefined}>{children}</Polygon>;
}
/** Click-to-draw line or polygon, with snapping to nearby existing corners so neighbours share exact borders. */
export function Sketch({ points, onChange, closed, snapTo }: { points: Position[]; onChange: (p: Position[]) => void; closed: boolean; snapTo: Position[] }) {
  const map = useMapEvents({ click: (e) => onChange([...points, snap(e.latlng)]) });
  const snap = (ll: L.LatLng): Position => {
    const at = map.latLngToContainerPoint(ll); let best: Position | null = null; let d = 12;
    for (const s of snapTo) { const k = map.latLngToContainerPoint([s[1], s[0]]).distanceTo(at); if (k < d) { d = k; best = s; } }
    return best ?? [Number(ll.lng.toFixed(7)), Number(ll.lat.toFixed(7))];
  };
  const pos = points.map(([x, y]) => [y, x] as [number, number]);
  return <>
    {closed && pos.length > 2 ? <Polygon positions={pos} pathOptions={{ color: '#D97706', weight: 3, dashArray: '6 4', fillOpacity: 0.12 }} interactive={false} /> : <Polyline positions={pos} pathOptions={{ color: '#D97706', weight: 3, dashArray: '6 4' }} interactive={false} />}
    {pos.map((p, i) => <CircleMarker key={i} center={p} radius={7} pathOptions={{ color: '#92400E', fillColor: '#FCD34D', fillOpacity: 1, weight: 2 }} eventHandlers={{
      mousedown: (e) => { L.DomEvent.stopPropagation(e); map.dragging.disable(); const mv = (m: L.LeafletMouseEvent) => onChange(points.map((q, j) => (j === i ? snap(m.latlng) : q))); const up = () => { map.off('mousemove', mv); map.dragging.enable(); }; map.on('mousemove', mv); map.once('mouseup', up); },
      click: (e) => L.DomEvent.stopPropagation(e), contextmenu: (e) => { L.DomEvent.stopPropagation(e); onChange(points.filter((_, j) => j !== i)); },
    }} />)}
  </>;
}
