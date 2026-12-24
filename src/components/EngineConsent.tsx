import { activeProfile } from '../domain/config';
import { useLayout } from '../hooks/useLayout';
import { useApp } from '../state/store';
import { ConfirmDialog } from './Dialog';
import { KeyPair } from './KeyCap';

/** The only place that can turn live remapping on. Opened by `requestStart`. */
export function EngineConsent() {
  const open = useApp((s) => s.askingConsent);
  const cancel = useApp((s) => s.cancelStart);
  const start = useApp((s) => s.startEngine);
  const profile = useApp((s) => activeProfile(s.config));
  const layout = useLayout();
  if (!open) return null;
  return (
    <ConfirmDialog
      title="Turn on live remapping?"
      confirmLabel="Turn on"
      onClose={cancel}
      onConfirm={() => void start()}
    >
      <h3>What it does</h3>
      <ul>
        <li>Installs a standard Windows low-level keyboard hook while it is on.</li>
        <li>Replaces only the keys listed below, one key for one key, in all apps.</li>
      </ul>
      <ul className="pair-list">
        {profile.bindings
          .filter((b) => b.enabled)
          .map((b) => (
            <li key={b.id}>
              <KeyPair from={b.from} to={b.to} layout={layout} />
            </li>
          ))}
      </ul>
      <h3>What it does not do</h3>
      <ul>
        <li>It does not record what you type. Only counters are kept.</li>
        <li>It does not apply key groups, timing changes or automated input.</li>
        <li>It does not hide itself from other software.</li>
      </ul>
      <p className="muted">
        It stays off until you turn it on. You are asked once each time you open the app.
      </p>
    </ConfirmDialog>
  );
}
