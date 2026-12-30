import { useEffect, useMemo, useState } from 'react';
import { CircleMarker, Marker, Polyline, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { MultiLineString, MultiPolygon, Polygon } from 'geojson';
import { cn } from '@/lib/cn';
import { useData } from '../core/store';
import { AreaShape } from '../ui/Map';
import { useL } from '../ui/kit';
import { candidates, place, type Label, type LabelLanguage } from './labels';
import { LAYERS, type Feature } from './layers';
import type { Shape } from './sketch';
import { glyph, isRough, ROAD, symbol } from './symbols';

/** From this zoom a record shows its pictogram; above so many in view, plain dots stay quicker to read. */
const SYMBOL_ZOOM = 15; const MOST_SYMBOLS = 400;
/** Redraws when the view stops moving, and tells what is in it. */
function useView() {
  const [, tick] = useState(0); const map = useMap();
  // The handler never changes: re-registering it at every render would miss a move made by a neighbour's effect.
  useEffect(() => { const again = () => tick((n) => n + 1); map.on('zoomend moveend resize', again); again(); return () => { map.off('zoomend moveend resize', again); }; }, [map]); const v = map.getBounds().pad(0.2); const [w, s, e, n] = [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()];
  return { map, zoom: map.getZoom(), inView: (f: Feature) => f.box[2] >= w && f.box[0] <= e && f.box[3] >= s && f.box[1] <= n };
}
/** Draws only what is in view; close points are grouped at low zoom. */
export function Shapes({ list, picked = null, onPick }: { list: Feature[]; picked?: string | null; onPick?: (f: Feature) => void }) {
  const { map, zoom, inView } = useView(); const seen = list.filter(inView); const cells = new Map<string, Feature[]>(); const isPicked = (f: Feature) => `${f.layer}:${f.id}` === picked;
  for (const f of seen) { if (f.geometry.type !== 'Point') continue; const [x, y] = f.geometry.coordinates; const p = map.project([y, x], zoom); const k = zoom >= 16 || isPicked(f) ? f.id : `${f.layer}:${Math.floor(p.x / 44)}:${Math.floor(p.y / 44)}`; const c = cells.get(k); if (c) c.push(f); else cells.set(k, [f]); }
  const order = (f: Feature) => LAYERS.findIndex((x) => x.id === f.layer); const tip = (f: Feature) => <Tooltip sticky>{f.title}</Tooltip>; const click = (f: Feature) => (onPick ? { click: (ev: L.LeafletMouseEvent) => { L.DomEvent.stopPropagation(ev); onPick(f); } } : undefined); const pictures = zoom >= SYMBOL_ZOOM && cells.size <= MOST_SYMBOLS;
  return <>
    {seen.filter((f) => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon').sort((a, b) => order(a) - order(b)).map((f) => <AreaShape key={`${f.layer}${f.id}${f.version ?? ''}`} geometry={f.geometry as Polygon | MultiPolygon} color={f.color} selected={isPicked(f)} dashed={f.layer === 'boundaries' || f.layer === 'outlines'} fill={f.layer === 'green' ? 0.3 : f.layer === 'neighborhoods' ? 0.12 : f.layer === 'outlines' ? 0 : 0.04} interactive={!!onPick && f.layer !== 'outlines'} onClick={onPick ? () => onPick(f) : undefined}>{onPick && tip(f)}</AreaShape>)}
    {seen.filter((f) => f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString').map((f) => <Polyline key={`${f.layer}${f.id}${f.version ?? ''}`} positions={(f.geometry.type === 'LineString' ? [f.geometry.coordinates] : (f.geometry as MultiLineString).coordinates).map((r) => r.map(([x, y]) => [y, x] as [number, number]))} interactive={!!onPick} pathOptions={{ color: f.color, weight: isPicked(f) ? 8 : f.layer === 'routes' ? 5 : ROAD[String(f.raw.type)]?.weight ?? 4, opacity: 0.9, lineCap: isRough(f) ? 'butt' : 'round', dashArray: isRough(f) ? '12 7' : undefined }} eventHandlers={click(f)}>{onPick && tip(f)}</Polyline>)}
    {[...cells.values()].map((c) => {
      const f = c[0]; const n = c.length; const at = c.reduce(([a, b], x) => { const [lng, lat] = (x.geometry as { coordinates: number[] }).coordinates; return [a + lat / n, b + lng / n] as [number, number]; }, [0, 0] as [number, number]); const path = n === 1 && pictures ? glyph(f) : null; const key = `${f.layer}-${f.id}-${n}`;
      if (path) return <Marker key={key} position={at} icon={symbol(path, f.color, isPicked(f) ? 34 : 24)} interactive={!!onPick} keyboard={false} zIndexOffset={isPicked(f) ? 1000 : 0} eventHandlers={click(f)}>{onPick && <Tooltip>{f.title}</Tooltip>}</Marker>;
      return <CircleMarker key={key} center={at} interactive={!!onPick} radius={n > 1 ? Math.min(22, 11 + Math.log2(n) * 2) : isPicked(f) ? 11 : 7} pathOptions={{ color: '#fff', weight: 2, fillColor: f.color, fillOpacity: 0.95 }} eventHandlers={onPick && { click: (ev) => { L.DomEvent.stopPropagation(ev); if (n > 1) map.setView(at, Math.min(zoom + 2, 18)); else onPick(f); } }}>{(n > 1 || onPick) && <Tooltip permanent={n > 1} direction="center" className={n > 1 ? 'cluster-label' : undefined}>{n > 1 ? String(n) : f.title}</Tooltip>}</CircleMarker>;
    })}
  </>;
}

let pen: CanvasRenderingContext2D | null = null;
const FONT = { ar: '600 13px "IBM Plex Sans Arabic", sans-serif', fr: '600 12px Inter, sans-serif' };
const widthOf = (l: Label) => { pen ??= document.createElement('canvas').getContext('2d'); return Math.max(...l.lines.map((x) => { if (!pen) return x.text.length * 8; pen.font = FONT[x.lang]; return pen.measureText(x.text).width; })); };
const icons = new Map<string, L.DivIcon>();
/** The name is written as text, never as markup: it comes from users and files. */
function labelIcon(l: Label, w: number, h: number): L.DivIcon {
  const k = `${l.kind}|${l.layer}|${l.color}|${l.lines.map((x) => x.lang + x.text).join('|')}`; let i = icons.get(k);
  if (!i) {
    const box = document.createElement('div'); box.className = `map-label map-label-${l.kind} map-label-${l.layer}`; box.style.setProperty('--tone', l.color);
    for (const x of l.lines) { const s = document.createElement('span'); s.textContent = x.text; s.lang = x.lang; s.dir = x.lang === 'ar' ? 'rtl' : 'ltr'; box.append(s); }
    if (icons.size > 2000) icons.clear(); i = L.divIcon({ className: 'map-label-box', html: box, iconSize: [w, h], iconAnchor: [w / 2, l.kind === 'point' ? -14 : h / 2] }); icons.set(k, i);
  }
  return i;
}
/** Names of the records in view, in the language chosen for the map, without overlaps. */
export function Labels({ list, language, most }: { list: Feature[]; language: LabelLanguage; most?: number }) {
  const { map, zoom, inView } = useView(); const communes = useData().communes;
  const names = useMemo(() => { const byId = new Map(communes.map((c) => [c.id, c])); return (f: Feature) => { const r = (f.layer === 'boundaries' ? byId.get(f.communeId!) : f.raw) as { nameAr?: string; nameFr?: string } | undefined; return { nameAr: r?.nameAr, nameFr: r?.nameFr, code: f.code }; }; }, [communes]);
  if (language === 'none') return null; const size = (l: Label) => ({ w: Math.ceil(widthOf(l)) + (l.kind === 'road' ? 12 : 4), h: l.lines.length * 17 + (l.kind === 'road' ? 2 : 0) }); const view = map.getSize();
  return <>{place(candidates(list.filter(inView), names, language, zoom), (at) => map.latLngToContainerPoint(at), size, { w: view.x, h: view.y }, most).map((l) => { const s = size(l); return <Marker key={l.key} position={l.at} icon={labelIcon(l, s.w, s.h)} interactive={false} keyboard={false} zIndexOffset={-500} />; })}</>;
}
export function Swatch({ shape, color, dashed, path }: { shape: Shape; color: string; dashed?: boolean; path?: string | null }) {
  if (path) return <svg aria-hidden="true" viewBox="-6 -6 36 36" className="h-4 w-4 shrink-0"><circle cx="12" cy="12" r="17" fill={color} /><path d={path} transform="translate(3.6 3.6) scale(.7)" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  return <span aria-hidden="true" className={cn('inline-block shrink-0', shape === 'point' ? 'h-3 w-3 rounded-full' : shape === 'line' ? 'h-1 w-4 rounded' : 'h-3 w-4 rounded-sm border-2')} style={shape === 'area' ? { borderColor: color, background: `${color}33`, borderStyle: dashed ? 'dashed' : undefined } : dashed ? { background: `repeating-linear-gradient(90deg, ${color} 0 5px, transparent 5px 8px)` } : { background: color }} />;
}
export interface LegendRow { key: string; label: string; color: string; shape: Shape; n: number; dashed: boolean; path: string | null }
/** Meaning of each colour and pictogram among these records of one layer. */
// eslint-disable-next-line react-refresh/only-export-components
export function legendOf(list: Feature[], shape: Shape, l: ReturnType<typeof useL>): LegendRow[] {
  const rows = new Map<string, LegendRow>(); const own = list[0]?.layer === 'streets' ? 'streetType' : list[0]?.layer === 'assets' ? 'assetType' : null;
  for (const f of list) { const s: [string, string] | null = own ? [own, String(f.raw.type)] : f.status; if (!s) continue; const k = s.join(':'); const r = rows.get(k); if (r) { r.n += 1; r.dashed &&= isRough(f); } else rows.set(k, { key: k, label: l.e(s[0], s[1]), color: f.color, shape, n: 1, dashed: isRough(f), path: glyph(f) }); }
  return [...rows.values()];
}
