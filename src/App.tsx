import {
  Boxes,
  FlaskConical,
  FolderOpen,
  Info,
  Keyboard as KeyboardIcon,
  Power,
  Redo2,
  RotateCcw,
  Settings as SettingsIcon,
  Undo2,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { MigrationDetails } from './components/MigrationDetails';
import { StatusBar } from './components/StatusBar';
import { Button, ConfirmDialog, Dialog, IconButton, Notice } from './components/ui';
import { useAppearance } from './hooks/useAppearance';
import { useShortcuts } from './hooks/useShortcuts';
import { errorMessage } from './backend/types';
import { useApp, type ViewId } from './state/store';
import { AboutView } from './views/AboutView';
import { BindingsView } from './views/BindingsView';
import { EngineView } from './views/EngineView';
import { GroupsView } from './views/GroupsView';
import { ProfilesView } from './views/ProfilesView';
import { SettingsView } from './views/SettingsView';
import { TestView } from './views/TestView';

interface ViewDef {
  id: ViewId;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  component: () => React.ReactNode;
}

const VIEWS: ViewDef[] = [
  {
    id: 'bindings',
    label: 'Bindings',
    subtitle: 'Make one key act as another',
    icon: KeyboardIcon,
    component: BindingsView,
  },
  {
    id: 'groups',
    label: 'Groups',
    subtitle: 'Opposing keys for the test bench',
    icon: Boxes,
    component: GroupsView,
  },
  {
    id: 'test',
    label: 'Test bench',
    subtitle: 'Try your profile without affecting other apps',
    icon: FlaskConical,
    component: TestView,
  },
  {
    id: 'profiles',
    label: 'Profiles',
    subtitle: 'Switch, import and export setups',
    icon: UsersRound,
    component: ProfilesView,
  },
  {
    id: 'engine',
    label: 'Remapping',
    subtitle: 'Apply your bindings to live input',
    icon: Power,
    component: EngineView,
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Appearance and behavior',
    icon: SettingsIcon,
    component: SettingsView,
  },
  {
    id: 'about',
    label: 'About',
    subtitle: 'Version and privacy',
    icon: Info,
    component: AboutView,
  },
];

export function App() {
  useAppearance();
  useShortcuts();
  const phase = useApp((s) => s.phase);
  if (phase === 'loading') return <div className="boot" aria-busy="true" />;
  if (phase === 'failed') return <LoadFailed />;
  return <Shell />;
}

function Shell() {
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);
  const profileId = useApp((s) => s.config.activeProfileId);
  const problem = useApp((s) => s.problem);
  const setProblem = useApp((s) => s.setProblem);
  const def = VIEWS.find((v) => v.id === view) ?? (VIEWS[0] as ViewDef);
  const View = def.component;

  return (
    <div className="app">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to main content
      </a>
      <nav className="rail" aria-label="Views">
        <div className="brand">
          <img src="/appicon.png" alt="" width={26} height={26} />
          <span>SnapKey</span>
        </div>
        <ul>
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <li key={id} data-view={id}>
              <button
                type="button"
                aria-current={id === view ? 'page' : undefined}
                onClick={() => setView(id)}
              >
                <Icon size={17} aria-hidden />
                <span>{label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" tabIndex={-1} aria-labelledby="view-title">
        <header className="view-header">
          <div>
            <h1 id="view-title">{def.label}</h1>
            <p>{def.subtitle}</p>
          </div>
          <Toolbar />
        </header>
        {problem && (
          <Notice
            tone="error"
            action={<IconButton icon={X} label="Dismiss" onClick={() => setProblem(null)} />}
          >
            {problem}
          </Notice>
        )}
        <MigrationNotice />
        <View key={view === 'bindings' || view === 'groups' ? `${view}-${profileId}` : view} />
      </main>
      <StatusBar />
    </div>
  );
}

function Toolbar() {
  const profiles = useApp((s) => s.config.profiles);
  const activeId = useApp((s) => s.config.activeProfileId);
  const mutate = useApp((s) => s.mutate);
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  const undoLabel = useApp((s) => s.past.at(-1)?.label);
  const redoLabel = useApp((s) => s.future.at(-1)?.label);

  return (
    <div className="toolbar" role="group" aria-label="Profile and history">
      <label className="profile-select">
        <span>Profile</span>
        <select
          value={activeId}
          onChange={(e) => {
            const next = profiles.find((p) => p.id === e.target.value);
            if (next)
              mutate(`Switch to profile ${next.name}`, (c) => ({ ...c, activeProfileId: next.id }));
          }}
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="icon-btn"
        aria-label="Undo"
        title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
        aria-disabled={!undoLabel}
        onClick={undo}
      >
        <Undo2 size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Redo"
        title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Nothing to redo'}
        aria-disabled={!redoLabel}
        onClick={redo}
      >
        <Redo2 size={16} aria-hidden />
      </button>
    </div>
  );
}

function MigrationNotice() {
  const report = useApp((s) => s.migration);
  const dismiss = useApp((s) => s.dismissMigration);
  const [open, setOpen] = useState(false);
  if (!report) return null;
  return (
    <>
      <Notice
        action={
          <>
            <Button onClick={() => setOpen(true)}>View report</Button>
            <IconButton icon={X} label="Dismiss" onClick={dismiss} />
          </>
        }
      >
        Your configuration from version {report.fromVersion} was converted. The original file was
        backed up.
      </Notice>
      {open && (
        <Dialog
          title="Conversion report"
          onClose={() => setOpen(false)}
          footer={<Button onClick={() => setOpen(false)}>Close</Button>}
        >
          <MigrationDetails report={report} />
        </Dialog>
      )}
    </>
  );
}

function LoadFailed() {
  const error = useApp((s) => s.loadError);
  const problem = useApp((s) => s.problem);
  const init = useApp((s) => s.init);
  const reset = useApp((s) => s.resetConfig);
  const backend = useApp((s) => s.backend);
  const setProblem = useApp((s) => s.setProblem);
  const [confirm, setConfirm] = useState(false);
  return (
    <main className="load-failed" id="main" tabIndex={-1}>
      <h1>Your configuration could not be loaded</h1>
      <Notice tone="error">{problem ?? error}</Notice>
      <p>
        Fix the file and try again, or start over with the default configuration. The current file
        is backed up first.
      </p>
      <div className="row">
        <Button variant="primary" icon={RotateCcw} onClick={() => void init()}>
          Try again
        </Button>
        <Button
          icon={FolderOpen}
          onClick={() => void backend.openConfigFolder().catch((e) => setProblem(errorMessage(e)))}
        >
          Open config folder
        </Button>
        <Button onClick={() => setConfirm(true)}>Reset to defaults</Button>
      </div>
      {confirm && (
        <ConfirmDialog
          title="Reset to defaults?"
          confirmLabel="Reset"
          danger
          onClose={() => setConfirm(false)}
          onConfirm={() => void reset().then(init)}
        >
          <p>All profiles and settings are replaced. The current file is backed up first.</p>
        </ConfirmDialog>
      )}
    </main>
  );
}
