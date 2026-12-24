import { useRef } from 'react';
import { useSlidingMarker } from '../motion/motion';
import { useApp } from '../state/store';
import { VIEWS } from '../views/registry';
import { Breaker } from './Breaker';

export function TopBar() {
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);
  const list = useRef<HTMLUListElement>(null);
  useSlidingMarker(list, 'li:has([aria-current])', view);
  return (
    <div className="topbar">
      <nav aria-label="Views">
        <ul ref={list}>
          {VIEWS.map(({ id, label }) => (
            <li key={id}>
              <button
                type="button"
                aria-current={id === view ? 'page' : undefined}
                onClick={() => setView(id)}
              >
                {label}
              </button>
            </li>
          ))}
          <li className="nav-marker" role="presentation" aria-hidden />
        </ul>
      </nav>
      <EngineState />
    </div>
  );
}

function EngineState() {
  const engine = useApp((s) => s.engine);
  const setView = useApp((s) => s.setView);
  const state = engine?.state ?? 'stopped';
  const count = engine?.activeBindings ?? 0;
  return (
    <button
      type="button"
      className="engine-state"
      data-state={state}
      data-tip="Open Remapping"
      onClick={() => setView('engine')}
    >
      <Breaker />
      <span>
        {{ running: 'Remapping on', stopped: 'Remapping off', error: 'Remapping error' }[state]}
        {state === 'running' && (
          <span className="engine-count">
            , {`${count} ${count === 1 ? 'binding' : 'bindings'}`}
          </span>
        )}
      </span>
    </button>
  );
}
