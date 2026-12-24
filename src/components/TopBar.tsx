import { useRef, type ReactNode } from 'react';
import { useSlidingMarker } from '../motion/motion';
import { useApp, type ViewId } from '../state/store';
import { VIEWS } from '../views/registry';
import { Breaker } from './Breaker';
import { Logo } from './Logo';
import { dragWindow, WindowControls } from './WindowControls';

/** The work itself on the left; the rest is secondary. */
const MAIN: ViewId[] = ['bindings', 'groups', 'test', 'profiles'];
const SECONDARY: ViewId[] = ['app-rules', 'settings', 'about'];

/** The title bar of the window: everything in it that is not a button moves the window. */
export function TitleStrip({ children }: { children?: ReactNode }) {
  const frame = useApp((s) => s.backend.window);
  return (
    <div
      className="topbar"
      onMouseDown={(e) => {
        if (frame && !(e.target as Element).closest('button')) dragWindow(e, frame);
      }}
    >
      <div className="brand">
        <Logo size={20} />
        <span>
          SnapKey<span className="brand-sub"> Advanced</span>
        </span>
      </div>
      {children}
      <WindowControls />
    </div>
  );
}

export function TopBar() {
  const view = useApp((s) => s.view);
  const engine = useApp((s) => s.engine);
  const nav = useRef<HTMLElement>(null);
  // The status changes its width, which moves the entries after it.
  useSlidingMarker(nav, '[aria-current]', `${view} ${engine?.state} ${engine?.activeBindings}`);
  return (
    <TitleStrip>
      <nav ref={nav} aria-label="Views">
        <Links ids={MAIN} />
        <EngineState />
        <Links ids={SECONDARY} />
        <span className="nav-marker" aria-hidden />
      </nav>
    </TitleStrip>
  );
}

function Links({ ids }: { ids: ViewId[] }) {
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);
  return (
    <ul data-secondary={ids === SECONDARY || undefined}>
      {VIEWS.filter(({ id }) => ids.includes(id)).map(({ id, label, icon: Icon }) => (
        <li key={id}>
          <button
            type="button"
            className="nav-link"
            data-tip={ids === SECONDARY ? label : undefined}
            aria-current={id === view ? 'page' : undefined}
            onClick={() => setView(id)}
          >
            <span>{label}</span>
            <Icon size={16} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The state of live remapping, and the way to its switch. */
function EngineState() {
  const engine = useApp((s) => s.engine);
  const current = useApp((s) => s.view === 'engine');
  const setView = useApp((s) => s.setView);
  const state = engine?.state ?? 'stopped';
  const count = engine?.activeBindings ?? 0;
  const text = {
    running: `Remapping on · ${count} ${count === 1 ? 'key' : 'keys'}`,
    stopped: 'Remapping off',
    error: 'Remapping error',
  }[state];
  return (
    <button
      type="button"
      className="engine-state"
      data-state={state}
      aria-current={current ? 'page' : undefined}
      data-tip={state === 'running' ? 'See or turn off remapping' : 'Go live with your remaps'}
      onClick={() => setView('engine')}
    >
      <span className="engine-pill">
        <Breaker />
        {text}
      </span>
    </button>
  );
}
