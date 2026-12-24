import { Check, CircleAlert, CirclePlay, CirclePause, LoaderCircle } from 'lucide-react';
import { useApp } from '../state/store';

export function StatusBar() {
  const engine = useApp((s) => s.engine);
  const message = useApp((s) => s.message);
  const saveState = useApp((s) => s.saveState);
  const setView = useApp((s) => s.setView);

  const state = engine?.state ?? 'stopped';
  const Icon = { running: CirclePlay, stopped: CirclePause, error: CircleAlert }[state];
  const count = engine?.activeBindings ?? 0;
  const text = {
    running: `Remapping on, ${count} ${count === 1 ? 'binding' : 'bindings'}`,
    stopped: 'Remapping off',
    error: 'Remapping error',
  }[state];

  return (
    <footer className="status-bar">
      <button
        type="button"
        className="status-engine"
        data-state={state}
        title="Open Remapping"
        onClick={() => setView('engine')}
      >
        <Icon size={14} aria-hidden />
        {text}
      </button>
      <div className="status-message" role="status">
        {/* A new element per message makes repeated texts announce again. */}
        <span key={message.n}>{message.text}</span>
      </div>
      <span className="status-save" data-state={saveState}>
        {saveState === 'saved' && (
          <>
            <Check size={13} aria-hidden /> Saved
          </>
        )}
        {saveState === 'pending' && (
          <>
            <LoaderCircle size={13} aria-hidden /> Saving
          </>
        )}
        {saveState === 'error' && (
          <>
            <CircleAlert size={13} aria-hidden /> Not saved
          </>
        )}
      </span>
    </footer>
  );
}
