import {
  AppWindow,
  Boxes,
  FlaskConical,
  Info,
  Keyboard,
  Layers,
  Power,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { APP_RULES_COPY, GROUPS_COPY, REMAPS_COPY } from '../copy';
import type { ViewId } from '../state/store';

export interface ViewInfo {
  id: ViewId;
  label: string;
  /** One line under the title: what the view is for. */
  purpose: string;
  /** How to get a result, in at most three steps. */
  steps?: string[];
  /** What happens here is a simulation. */
  simulated?: boolean;
  icon: LucideIcon;
  /** Extra words to find it by in the command palette. */
  words?: string;
}

export const VIEWS: ViewInfo[] = [
  {
    id: 'bindings',
    label: 'Remap keys',
    purpose: REMAPS_COPY.purpose,
    steps: [
      'Click the key you want to change.',
      'Click the key it should act as, then Add remap.',
      'Go live to use it in other apps.',
    ],
    icon: Keyboard,
    words: 'bindings',
  },
  {
    id: 'groups',
    label: 'Key groups',
    purpose: GROUPS_COPY.purpose,
    steps: [
      'Click New group, then two or more keys.',
      'Pick which key wins.',
      'Try it in the Test bench.',
    ],
    simulated: true,
    icon: Boxes,
  },
  {
    id: 'test',
    label: 'Test bench',
    purpose:
      'Try your profile safely with simulated or in-app key presses. Nothing leaves this window and nothing is saved.',
    steps: [
      'Start a test, or play an example.',
      'Hold two keys of a group, like A and D.',
      'Crossed-out keys are blocked.',
    ],
    simulated: true,
    icon: FlaskConical,
  },
  {
    id: 'profiles',
    label: 'Profiles',
    purpose: 'Separate sets of remaps and key groups. Import, export or reset all of them here.',
    steps: [
      'Create or duplicate a profile.',
      'Click it to make it active.',
      'Remap keys and Key groups now edit it.',
    ],
    icon: Layers,
  },
  {
    id: 'app-rules',
    label: 'App rules',
    purpose: APP_RULES_COPY.purpose,
    steps: [...APP_RULES_COPY.steps],
    icon: AppWindow,
    words: 'application per-app block profile foreground game exe live groups',
  },
  {
    id: 'engine',
    label: 'Remapping',
    purpose: 'Switch live one-to-one remapping on or off for your real keyboard.',
    steps: [
      'Check what will be applied.',
      'Turn on and give permission.',
      'Turn off here or next to the clock.',
    ],
    icon: Power,
    words: 'go live engine',
  },
  {
    id: 'settings',
    label: 'Settings',
    purpose: 'How SnapKey looks and what it does when you close it.',
    icon: SlidersHorizontal,
  },
  {
    id: 'about',
    label: 'About',
    purpose: 'What SnapKey does, what it keeps private and where your file is.',
    icon: Info,
  },
];
