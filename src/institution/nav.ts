import { Activity, AlertTriangle, BarChart3, ClipboardCheck, ClipboardList, FileBarChart, Fuel, Gauge, Grid2X2, KeyRound, Landmark, Layers, LayoutDashboard, Leaf, Lightbulb, Map, MapPinned, Navigation, Route, Scale, ScrollText, Smartphone, Trash2, Trees, Truck, Users, UsersRound, Wrench, type LucideIcon } from 'lucide-react';
import type { TranslationKey } from '@/i18n/translations';
import type { Permission } from './core/store';

export interface NavItem { to: string; label: TranslationKey; icon: LucideIcon; needs: Permission }
export interface NavGroup { label: TranslationKey; icon: LucideIcon; items: NavItem[] }
export const NAV: NavGroup[] = [
  { label: 'n.command', icon: Gauge, items: [{ to: '/', label: 'n.dashboard', icon: LayoutDashboard, needs: 'ops.view' }, { to: '/alerts', label: 'n.alerts', icon: AlertTriangle, needs: 'ops.view' }, { to: '/performance', label: 'n.performance', icon: Activity, needs: 'report.view' }] },
  { label: 'n.gis', icon: Map, items: [{ to: '/map', label: 'n.map', icon: Map, needs: 'ops.view' }, { to: '/sectors', label: 'n.sectors', icon: Grid2X2, needs: 'ops.view' }, { to: '/communes', label: 'n.communes', icon: Landmark, needs: 'ops.view' }, { to: '/map-settings', label: 'n.mapSettings', icon: Layers, needs: 'gis.configure' }] },
  { label: 'n.cleanliness', icon: Trash2, items: [{ to: '/tours', label: 'n.tours', icon: Route, needs: 'ops.view' }, { to: '/waste', label: 'n.waste', icon: Scale, needs: 'ops.view' }, { to: '/containers', label: 'n.containers', icon: Trash2, needs: 'ops.view' }, { to: '/points', label: 'n.points', icon: MapPinned, needs: 'ops.view' }] },
  { label: 'n.resources', icon: Truck, items: [{ to: '/fleet', label: 'n.fleet', icon: Truck, needs: 'report.view' }, { to: '/tracking', label: 'n.tracking', icon: Navigation, needs: 'tracking.live' }, { to: '/people', label: 'n.people', icon: Users, needs: 'report.view' }, { to: '/assignments', label: 'n.assignments', icon: UsersRound, needs: 'ops.view' }, { to: '/fuel', label: 'n.fuel', icon: Fuel, needs: 'report.view' }, { to: '/equipment', label: 'n.equipment', icon: Wrench, needs: 'report.view' }] },
  { label: 'n.assets', icon: Leaf, items: [{ to: '/lighting', label: 'n.lighting', icon: Lightbulb, needs: 'ops.view' }, { to: '/green', label: 'n.green', icon: Trees, needs: 'ops.view' }] },
  { label: 'n.operations', icon: Wrench, items: [{ to: '/orders', label: 'n.orders', icon: ClipboardList, needs: 'ops.view' }, { to: '/field', label: 'n.field', icon: Smartphone, needs: 'field.submit' }, { to: '/evidence', label: 'n.evidence', icon: ClipboardCheck, needs: 'report.view' }] },
  { label: 'n.admin', icon: FileBarChart, items: [{ to: '/reports', label: 'n.reports', icon: BarChart3, needs: 'report.view' }, { to: '/users', label: 'n.users', icon: KeyRound, needs: 'user.manage' }, { to: '/journal', label: 'n.journal', icon: ScrollText, needs: 'audit.view' }] },
];
/** Group and page of an address. `/map-settings` is not a part of `/map`. */
export function whereIs(path: string): { group: NavGroup; item: NavItem } | null {
  for (const group of NAV) for (const item of group.items) if (path === item.to || (item.to !== '/' && path.startsWith(`${item.to}/`))) return { group, item };
  return null;
}
