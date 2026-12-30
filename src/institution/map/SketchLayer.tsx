import { useState } from 'react';
import { Marker, Polygon, Polyline, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import type { Position } from 'geojson';
import { inserted, LEAST, moved, replaced, round, without, type Sketch, type useSketch } from './sketch';

const icon = (cls: string, size: number) => L.divIcon({ className: '', html: `<span class="sketch-${cls}"></span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
const ICONS = { vertex: icon('vertex', 22), picked: icon('vertex picked', 22), middle: icon('middle', 18), mover: icon('mover', 30), pin: icon('pin', 34) };
const LIMIT = 250;

export function SketchLayer({ sketch, adding, picked, onPick, snapTo }: { sketch: ReturnType<typeof useSketch>; adding: boolean; picked: [number, number] | null; onPick: (p: [number, number] | null) => void; snapTo: Position[] }) {
  const [, tick] = useState(0); const s = sketch.now!;
  const map = useMapEvents({
    moveend: () => tick((n) => n + 1),
    click: (e) => {
      if (s.shape === 'point') { sketch.put({ shape: 'point', paths: [{ part: 0, pts: [snap(e.latlng)] }] }); return; }
      if (adding) { const k = s.paths.length - 1; sketch.put(inserted(s, k, s.paths[k].pts.length, snap(e.latlng))); } else onPick(null);
    },
  });
  /** Joins the exact corner of a neighbouring shape when dropped near it. */
  const snap = (ll: L.LatLng): Position => {
    const at = map.latLngToContainerPoint(ll); const near = map.containerPointToLatLng(at.add([12, 12])); const dx = Math.abs(near.lng - ll.lng); const dy = Math.abs(near.lat - ll.lat); let best: Position | null = null; let d = 12;
    for (const p of snapTo) { if (Math.abs(p[0] - ll.lng) > dx || Math.abs(p[1] - ll.lat) > dy) continue; const k = map.latLngToContainerPoint([p[1], p[0]]).distanceTo(at); if (k < d) { d = k; best = p; } }
    return best ? [best[0], best[1]] : [round(ll.lng), round(ll.lat)];
  };
  const ll = ([x, y]: Position): [number, number] => [y, x]; const view = map.getBounds().pad(0.05); const total = s.paths.reduce((n, p) => n + p.pts.filter((q) => view.contains(ll(q))).length, 0); const handles = total <= LIMIT;
  const style = { color: '#D97706', weight: 3, dashArray: '6 4', fillOpacity: 0.15 };
  if (s.shape === 'point') { const p = s.paths[0].pts[0]; return p ? <Marker position={ll(p)} icon={ICONS.pin} draggable eventHandlers={{ dragend: (e) => sketch.put({ shape: 'point', paths: [{ part: 0, pts: [snap((e.target as L.Marker).getLatLng())] }] }) }} /> : null; }
  const parts = new Map<number, [number, number][][]>(); for (const p of s.paths) parts.set(p.part, [...(parts.get(p.part) ?? []), p.pts.map(ll)]);
  const drag = (path: number, i: number) => ({
    dragstart: () => { onPick([path, i]); sketch.put(s); },
    drag: (e: L.LeafletEvent) => { const p = (e.target as L.Marker).getLatLng(); sketch.put(replaced(s, path, i, [round(p.lng), round(p.lat)]), true); },
    dragend: (e: L.LeafletEvent) => sketch.put(replaced(s, path, i, snap((e.target as L.Marker).getLatLng())), true),
  });
  const all = s.paths.flatMap((p) => p.pts); const box = all.length > 1 ? L.latLngBounds(all.map(ll)) : null;
  return <>
    {s.shape === 'area' ? [...parts.entries()].map(([k, r]) => (r[0].length > 2 ? <Polygon key={k} positions={r} pathOptions={style} interactive={false} /> : <Polyline key={`l${k}`} positions={r[0]} pathOptions={style} interactive={false} />)) : s.paths.map((p, k) => <Polyline key={k} positions={p.pts.map(ll)} pathOptions={style} interactive={false} />)}
    {handles && s.paths.map((p, k) => p.pts.map((q, i) => view.contains(ll(q)) && <Marker key={`${k}-${i}`} position={ll(q)} icon={picked?.[0] === k && picked[1] === i ? ICONS.picked : ICONS.vertex} draggable eventHandlers={{ ...drag(k, i), click: (e) => { L.DomEvent.stopPropagation(e); onPick([k, i]); }, contextmenu: () => { if (p.pts.length > LEAST[s.shape]) { sketch.put(without(s, k, i)); onPick(null); } } }} />))}
    {handles && !adding && s.paths.map((p, k) => p.pts.map((q, i) => { const n = p.pts[i + 1] ?? (s.shape === 'area' ? p.pts[0] : null); if (!n) return null; const m: Position = [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2]; return view.contains(ll(m)) && <Marker key={`m${k}-${i}-${p.pts.length}`} position={ll(m)} icon={ICONS.middle} draggable eventHandlers={{ click: (e) => { L.DomEvent.stopPropagation(e); sketch.put(inserted(s, k, i + 1, [round(m[0]), round(m[1])])); onPick([k, i + 1]); }, dragend: (e) => { sketch.put(inserted(s, k, i + 1, snap((e.target as L.Marker).getLatLng()))); onPick([k, i + 1]); } }} />; }))}
    {!adding && box && <Mover at={box.getCenter()} sketch={sketch} />}
  </>;
}
/** Moves the whole shape. */
function Mover({ at, sketch }: { at: L.LatLng; sketch: ReturnType<typeof useSketch> }) {
  const [from, setFrom] = useState<{ ll: L.LatLng; s: Sketch } | null>(null); const go = (e: L.LeafletEvent) => { const p = (e.target as L.Marker).getLatLng(); if (from) sketch.put(moved(from.s, p.lng - from.ll.lng, p.lat - from.ll.lat), true); };
  return <Marker position={at} icon={ICONS.mover} draggable zIndexOffset={-100} eventHandlers={{ dragstart: () => { setFrom({ ll: at, s: sketch.now! }); sketch.put(sketch.now!); }, drag: go, dragend: (e) => { go(e); setFrom(null); }, click: (e) => L.DomEvent.stopPropagation(e) }} />;
}
