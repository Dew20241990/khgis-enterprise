import { Activity, AlertTriangle, BarChart3, ClipboardCheck, ClipboardList, Fuel, Layers, LayoutDashboard, Lightbulb, Map, MapPinned, Navigation, PackageOpen, Route, Scale, ScrollText, Smartphone, Trees, Truck, Users, UsersRound, Wrench, Trash2, Landmark, KeyRound, type LucideIcon } from 'lucide-react';
import type { TranslationKey } from '@/i18n/translations';
import type { Permission } from './core/store';

export interface NavItem { to: string; label: TranslationKey; icon: LucideIcon; needs: Permission }
export const NAV: { label: TranslationKey; items: NavItem[] }[] = [
  { label: 'n.command', items: [
    { to: '/', label: 'n.dashboard', icon: LayoutDashboard, needs: 'ops.view' }, { to: '/map', label: 'n.map', icon: Map, needs: 'ops.view' }, { to: '/alerts', label: 'n.alerts', icon: AlertTriangle, needs: 'ops.view' }, { to: '/tracking', label: 'n.tracking', icon: Navigation, needs: 'tracking.live' }, { to: '/field', label: 'n.field', icon: Smartphone, needs: 'field.submit' }] },
  { label: 'n.cleanliness', items: [
    { to: '/tours', label: 'n.tours', icon: Route, needs: 'ops.view' }, { to: '/waste', label: 'n.waste', icon: Scale, needs: 'ops.view' }, { to: '/points', label: 'n.points', icon: MapPinned, needs: 'ops.view' }, { to: '/containers', label: 'n.containers', icon: Trash2, needs: 'ops.view' }] },
  { label: 'n.assets', items: [{ to: '/lighting', label: 'n.lighting', icon: Lightbulb, needs: 'ops.view' }, { to: '/green', label: 'n.green', icon: Trees, needs: 'ops.view' }] },
  { label: 'n.operations', items: [{ to: '/orders', label: 'n.orders', icon: ClipboardList, needs: 'ops.view' }, { to: '/evidence', label: 'n.evidence', icon: ClipboardCheck, needs: 'report.view' }] },
  { label: 'n.territory', items: [{ to: '/sectors', label: 'n.sectors', icon: PackageOpen, needs: 'ops.view' }, { to: '/assignments', label: 'n.assignments', icon: UsersRound, needs: 'ops.view' }, { to: '/communes', label: 'n.communes', icon: Landmark, needs: 'ops.view' }] },
  { label: 'n.resources', items: [{ to: '/people', label: 'n.people', icon: Users, needs: 'report.view' }, { to: '/fleet', label: 'n.fleet', icon: Truck, needs: 'report.view' }, { to: '/equipment', label: 'n.equipment', icon: Wrench, needs: 'report.view' }, { to: '/fuel', label: 'n.fuel', icon: Fuel, needs: 'report.view' }] },
  { label: 'n.analysis', items: [{ to: '/performance', label: 'n.performance', icon: Activity, needs: 'report.view' }, { to: '/reports', label: 'n.reports', icon: BarChart3, needs: 'report.view' }] },
  { label: 'n.admin', items: [{ to: '/users', label: 'n.users', icon: KeyRound, needs: 'user.manage' }, { to: '/map-settings', label: 'n.mapSettings', icon: Layers, needs: 'gis.configure' }, { to: '/journal', label: 'n.journal', icon: ScrollText, needs: 'audit.view' }] },
];
