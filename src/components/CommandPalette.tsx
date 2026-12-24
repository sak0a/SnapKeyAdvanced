import {
  CircleQuestionMark,
  CornerDownLeft,
  Download,
  Layers,
  Monitor,
  Moon,
  Play,
  Plus,
  Redo2,
  Search,
  Square,
  Sun,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { codeOfLetter } from '../domain/keyboard';
import type { Theme } from '../domain/types';
import { useExportConfig } from '../hooks/useExportConfig';
import { useLayout } from '../hooks/useLayout';
import { useApp } from '../state/store';
import { VIEWS } from '../views/registry';
import { Modal } from './Dialog';

interface Command {
  id: string;
  section: 'Actions' | 'Go to' | 'Profiles';
  label: string;
  icon: LucideIcon;
  /** Extra words to find it by. */
  words?: string;
  note?: string;
  run: () => void;
}

const THEMES: [Theme, LucideIcon][] = [
  ['dark', Moon],
  ['light', Sun],
  ['system', Monitor],
];

function useCommands(): Command[] {
  const s = useApp((state) => state);
  const exportConfig = useExportConfig();
  const { config, engine } = s;
  const running = engine?.state === 'running';
  const active = config.profiles.find((p) => p.id === config.activeProfileId);
  const canStart =
    s.appInfo?.capabilities.sessionRemap && active?.bindings.some((b) => b.enabled) === true;
  const undoLabel = s.past.at(-1)?.label;
  const redoLabel = s.future.at(-1)?.label;

  const commands: (Command | false | undefined)[] = [
    {
      id: 'new-binding',
      section: 'Actions',
      label: 'New remap',
      icon: Plus,
      words: 'add binding map key create',
      run: s.newBinding,
    },
    running
      ? {
          id: 'engine-stop',
          section: 'Actions',
          label: 'Turn remapping off',
          icon: Square,
          words: 'stop engine',
          run: () => void s.stopEngine(),
        }
      : canStart && {
          id: 'engine-start',
          section: 'Actions',
          label: 'Turn remapping on',
          icon: Play,
          words: 'start engine',
          note: s.engineConsent ? undefined : 'Asks first',
          run: s.requestStart,
        },
    undoLabel !== undefined && {
      id: 'undo',
      section: 'Actions',
      label: 'Undo',
      note: undoLabel,
      icon: Undo2,
      run: s.undo,
    },
    redoLabel !== undefined && {
      id: 'redo',
      section: 'Actions',
      label: 'Redo',
      note: redoLabel,
      icon: Redo2,
      run: s.redo,
    },
    ...VIEWS.filter((v) => v.id !== s.view).map((v): Command => ({
      id: `view-${v.id}`,
      section: 'Go to',
      label: v.label,
      note: v.purpose,
      icon: v.icon,
      words: `${v.id} ${v.words ?? ''}`,
      run: () => s.setView(v.id),
    })),
    ...config.profiles
      .filter((p) => p.id !== config.activeProfileId)
      .map((p): Command => ({
        id: `profile-${p.id}`,
        section: 'Profiles',
        label: `Switch to ${p.name}`,
        icon: Layers,
        words: 'profile',
        run: () =>
          void s.mutate(`Switch to profile ${p.name}`, (c) => ({ ...c, activeProfileId: p.id })),
      })),
    ...THEMES.filter(([theme]) => theme !== config.settings.theme).map(
      ([theme, icon]): Command => ({
        id: `theme-${theme}`,
        section: 'Actions',
        label: theme === 'system' ? 'Follow the Windows theme' : `Use the ${theme} theme`,
        icon,
        words: 'toggle theme appearance mode',
        run: () =>
          void s.mutate(`Theme: ${theme}`, (c) => ({
            ...c,
            settings: { ...c.settings, theme },
          })),
      }),
    ),
    {
      id: 'export',
      section: 'Actions',
      label: 'Export the configuration',
      icon: Download,
      words: 'save file backup json',
      run: () => void exportConfig(),
    },
    {
      id: 'welcome',
      section: 'Actions',
      label: 'How SnapKey works',
      icon: CircleQuestionMark,
      words: 'help welcome introduction live simulation snap tap socd',
      run: () => s.setWelcomeOpen(true),
    },
  ];
  return commands.filter((c) => c !== false && c !== undefined);
}

const SECTIONS = ['Actions', 'Go to', 'Profiles'] as const;

export function CommandPalette() {
  const setOpen = useApp((s) => s.setPaletteOpen);
  const layout = useLayout();
  const id = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = useCommands();
  const hits = SECTIONS.flatMap((section) =>
    all.filter((c) => {
      const text = `${c.label} ${c.words ?? ''} ${c.section}`.toLowerCase();
      return c.section === section && words.every((w) => text.includes(w));
    }),
  );
  const current = hits[Math.min(index, hits.length - 1)];

  const close = () => setOpen(false);
  const run = (command: Command | undefined) => {
    if (!command) return;
    close();
    // After the dialog has given the focus back, so the action can move it on.
    setTimeout(command.run);
  };
  const move = (to: number) => {
    const next = (to + hits.length) % hits.length;
    setIndex(next);
    document.getElementById(`${id}-${hits[next]?.id}`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.code === 'ArrowDown') move(index + 1);
    else if (e.code === 'ArrowUp') move(index - 1);
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') run(current);
    else if ((e.ctrlKey || e.metaKey) && e.code === codeOfLetter('K', layout)) close();
    else return;
    e.preventDefault();
  };

  return (
    <Modal className="palette" label="Command palette" light onClose={close}>
      <div className="palette-search">
        <Search size={17} aria-hidden />
        <input
          type="text"
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={current && `${id}-${current.id}`}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          placeholder="Search views, profiles and actions"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <kbd>Esc</kbd>
      </div>
      <div className="palette-list" role="listbox" id={`${id}-list`} aria-label="Commands">
        {SECTIONS.map((section) => {
          const items = hits.filter((c) => c.section === section);
          if (items.length === 0) return null;
          return (
            <div key={section} role="group" aria-labelledby={`${id}-${section}`}>
              <div className="palette-section" id={`${id}-${section}`}>
                {section}
              </div>
              {items.map((c) => (
                <div
                  key={c.id}
                  id={`${id}-${c.id}`}
                  role="option"
                  className="palette-item"
                  aria-selected={c === current}
                  onPointerMove={() => setIndex(hits.indexOf(c))}
                  onClick={() => run(c)}
                >
                  <c.icon size={16} aria-hidden />
                  <span>{c.label}</span>
                  {c.note && <span className="palette-note">{c.note}</span>}
                  <CornerDownLeft className="palette-enter" size={14} aria-hidden />
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {hits.length === 0 && (
        <p className="palette-none" role="status">
          Nothing matches “{query}”. Try a view, a profile name or “theme”.
        </p>
      )}
    </Modal>
  );
}
