import {
  Boxes,
  FlaskConical,
  Info,
  Keyboard,
  Layers,
  Power,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import type { ViewId } from '../state/store';

export interface ViewInfo {
  id: ViewId;
  label: string;
  subtitle: string;
  icon: LucideIcon;
}

export const VIEWS: ViewInfo[] = [
  { id: 'bindings', label: 'Bindings', subtitle: 'Make one key act as another', icon: Keyboard },
  { id: 'groups', label: 'Groups', subtitle: 'Opposing keys for the test bench', icon: Boxes },
  { id: 'test', label: 'Test bench', subtitle: 'Try your profile safely', icon: FlaskConical },
  { id: 'profiles', label: 'Profiles', subtitle: 'Switch, import and export', icon: Layers },
  { id: 'engine', label: 'Remapping', subtitle: 'Apply bindings to live input', icon: Power },
  { id: 'settings', label: 'Settings', subtitle: 'Look and behavior', icon: SlidersHorizontal },
  { id: 'about', label: 'About', subtitle: 'Version and privacy', icon: Info },
];
