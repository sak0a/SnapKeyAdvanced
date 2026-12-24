import { FolderOpen, RotateCcw, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorMessage } from './backend/types';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmDialog, Dialog } from './components/Dialog';
import { EngineConsent } from './components/EngineConsent';
import { Header } from './components/Header';
import { MigrationDetails } from './components/MigrationDetails';
import { ToastHost } from './components/ToastHost';
import { Tooltips } from './components/Tooltips';
import { Button, IconButton, Notice } from './components/ui';
import { useAppearance } from './hooks/useAppearance';
import { useShortcuts } from './hooks/useShortcuts';
import { useSlidingMarker } from './motion/motion';
import { useApp, type ViewId } from './state/store';
import { AboutView } from './views/AboutView';
import { BindingsView } from './views/BindingsView';
import { EngineView } from './views/EngineView';
import { GroupsView } from './views/GroupsView';
import { ProfilesView } from './views/ProfilesView';
import { VIEWS } from './views/registry';
import { SettingsView } from './views/SettingsView';
import { TestView } from './views/TestView';

const COMPONENTS: Record<ViewId, () => React.ReactNode> = {
  bindings: BindingsView,
  groups: GroupsView,
  test: TestView,
  profiles: ProfilesView,
  engine: EngineView,
  settings: SettingsView,
  about: AboutView,
};

export function App() {
  useAppearance();
  useShortcuts();
  const phase = useApp((s) => s.phase);
  if (phase === 'loading')
    return (
      <div className="boot" aria-busy="true">
        <span />
      </div>
    );
  if (phase === 'failed') return <LoadFailed />;
  return <Shell />;
}

function Shell() {
  const view = useApp((s) => s.view);
  const profileId = useApp((s) => s.config.activeProfileId);
  const composeN = useApp((s) => s.composeN);
  const problem = useApp((s) => s.problem);
  const setProblem = useApp((s) => s.setProblem);
  const running = useApp((s) => s.engine?.state === 'running');
  const paletteOpen = useApp((s) => s.paletteOpen);
  const detectLayout = useApp((s) => s.detectLayout);
  const View = COMPONENTS[view];
  const main = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [view]);

  // The Windows layout can change while another window has the focus.
  useEffect(() => {
    const onFocus = () => void detectLayout();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [detectLayout]);

  const viewKey =
    view === 'bindings'
      ? `${view}-${profileId}-${composeN}`
      : view === 'groups'
        ? `${view}-${profileId}`
        : view;

  return (
    <div className="app" data-running={running || undefined}>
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
      <Rail />
      <Header />
      <main ref={main} id="main" tabIndex={-1} aria-labelledby="view-title">
        {problem && (
          <Notice
            tone="error"
            action={<IconButton icon={X} label="Dismiss" onClick={() => setProblem(null)} />}
          >
            {problem}
          </Notice>
        )}
        <MigrationNotice />
        <View key={viewKey} />
      </main>
      <ToastHost />
      <Tooltips />
      <EngineConsent />
      {paletteOpen && <CommandPalette />}
    </div>
  );
}

function Rail() {
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);
  const list = useRef<HTMLUListElement>(null);
  useSlidingMarker(list, 'li:has([aria-current])', view);
  return (
    <nav className="rail" aria-label="Views">
      <img src="/appicon.png" alt="" width={34} height={34} />
      <ul ref={list}>
        <li className="rail-marker" role="presentation" aria-hidden />
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <li key={id} data-view={id}>
            <button
              type="button"
              aria-current={id === view ? 'page' : undefined}
              onClick={() => setView(id)}
            >
              <Icon size={19} strokeWidth={1.75} aria-hidden />
              <span>{label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function MigrationNotice() {
  const report = useApp((s) => s.migration);
  const dismiss = useApp((s) => s.dismissMigration);
  const [open, setOpen] = useState(false);
  if (!report) return null;
  // A damaged file has no version: the shell backed it up and started over.
  if (report.fromVersion === 'unknown')
    return (
      <Notice tone="warning" action={<IconButton icon={X} label="Dismiss" onClick={dismiss} />}>
        <strong>Your configuration could not be read and was reset. A backup was kept.</strong>
        {[...report.notes, ...report.dropped].map((note, i) => (
          <p key={i}>{note}</p>
        ))}
      </Notice>
    );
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
