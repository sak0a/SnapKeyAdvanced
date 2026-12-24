import { CircleAlert, CirclePause, CirclePlay, Play, Square } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../backend/types';
import { Button, ConfirmDialog, KeyPair, Notice } from '../components/ui';
import { activeProfile } from '../domain/config';
import type { Layout, RemapPair, SystemRemapStatus } from '../domain/types';
import { useApp } from '../state/store';

const REFRESH_MS = 1000;

export function EngineView() {
  const capabilities = useApp((s) => s.appInfo?.capabilities);
  const layout = useApp((s) => s.config.settings.layout);
  const profile = useApp((s) => activeProfile(s.config));
  const bindings = profile.bindings.filter((b) => b.enabled);
  return (
    <div className="view">
      {capabilities?.sessionRemap ? (
        <SessionCard bindings={bindings} layout={layout} profileName={profile.name} />
      ) : (
        <Notice tone="warning">
          Live remapping is not supported on this system. You can still edit profiles and use the
          test bench.
        </Notice>
      )}
      <Notice>
        Some games and online services prohibit remapping tools. Check their rules before you use
        this. SnapKey makes no promise about compatibility or account safety.
      </Notice>
      {capabilities?.systemRemap && <SystemCard bindings={bindings} layout={layout} />}
    </div>
  );
}

interface CardProps {
  bindings: RemapPair[];
  layout: Layout;
}

function PairList({ bindings, layout }: CardProps) {
  return (
    <ul className="pair-list">
      {bindings.map((b) => (
        <li key={b.from}>
          <KeyPair from={b.from} to={b.to} layout={layout} />
        </li>
      ))}
    </ul>
  );
}

function SessionCard({ bindings, layout, profileName }: CardProps & { profileName: string }) {
  const engine = useApp((s) => s.engine);
  const busy = useApp((s) => s.engineBusy);
  const consent = useApp((s) => s.engineConsent);
  const diagnostics = useApp((s) => s.config.settings.diagnosticsEnabled);
  const start = useApp((s) => s.startEngine);
  const stop = useApp((s) => s.stopEngine);
  const refresh = useApp((s) => s.refreshEngine);
  const setView = useApp((s) => s.setView);
  const [asking, setAsking] = useState(false);

  const state = engine?.state ?? 'stopped';
  const running = state === 'running';
  useEffect(() => {
    if (!running) return;
    void refresh();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [running, refresh]);

  const Icon = { running: CirclePlay, stopped: CirclePause, error: CircleAlert }[state];
  const micros = (v: number | null | undefined) => (v == null ? '–' : `${v.toFixed(1)} µs`);
  const stats = engine?.stats;

  return (
    <section className="card engine" aria-labelledby="session-title">
      <div className="engine-head" data-state={state}>
        <Icon size={30} strokeWidth={1.75} aria-hidden />
        <div className="grow">
          <h2 id="session-title">
            {
              {
                running: 'Remapping is on',
                stopped: 'Remapping is off',
                error: 'Remapping failed',
              }[state]
            }
          </h2>
          <p className="muted">
            {running
              ? `Bindings of ${profileName} apply in all apps until you turn this off or quit.`
              : 'Your keyboard works as usual. Nothing is intercepted.'}
          </p>
        </div>
        {running ? (
          <Button icon={Square} disabled={busy} onClick={() => void stop()}>
            Turn off
          </Button>
        ) : (
          <Button
            variant="primary"
            icon={Play}
            disabled={busy || bindings.length === 0}
            onClick={() => (consent ? void start() : setAsking(true))}
          >
            Turn on
          </Button>
        )}
      </div>
      {engine?.lastError && <Notice tone="error">{engine.lastError}</Notice>}

      {bindings.length > 0 ? (
        <>
          <h3>Enabled bindings in {profileName}</h3>
          <PairList bindings={bindings} layout={layout} />
        </>
      ) : (
        <p className="empty">
          This profile has no enabled bindings.{' '}
          <button type="button" className="link" onClick={() => setView('bindings')}>
            Add one in Bindings
          </button>
        </p>
      )}

      {running && (
        <dl className="stats">
          <div>
            <dt>Active bindings</dt>
            <dd>{engine?.activeBindings}</dd>
          </div>
          <div>
            <dt>Key events seen</dt>
            <dd>{stats?.eventsSeen.toLocaleString('en')}</dd>
          </div>
          <div>
            <dt>Remapped</dt>
            <dd>{stats?.eventsRemapped.toLocaleString('en')}</dd>
          </div>
          {diagnostics && (
            <>
              <div>
                <dt>Average hook time</dt>
                <dd>{micros(stats?.avgHookMicros)}</dd>
              </div>
              <div>
                <dt>Longest hook time</dt>
                <dd>{micros(stats?.maxHookMicros)}</dd>
              </div>
            </>
          )}
        </dl>
      )}

      {asking && (
        <ConfirmDialog
          title="Turn on live remapping?"
          confirmLabel="Turn on"
          onClose={() => setAsking(false)}
          onConfirm={() => void start()}
        >
          <h3>What it does</h3>
          <ul>
            <li>Installs a standard Windows low-level keyboard hook while it is on.</li>
            <li>Replaces only the keys listed below, one key for one key, in all apps.</li>
          </ul>
          <PairList bindings={bindings} layout={layout} />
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
      )}
    </section>
  );
}

function SystemCard({ bindings, layout }: CardProps) {
  const backend = useApp((s) => s.backend);
  const announce = useApp((s) => s.announce);
  const [status, setStatus] = useState<SystemRemapStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'apply' | 'clear' | null>(null);

  const run = useCallback(
    async (action: () => Promise<SystemRemapStatus>, done?: string) => {
      setBusy(true);
      try {
        const next = await action();
        setStatus(next);
        setError(null);
        if (done && !next.lastError) announce(done);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [announce],
  );
  useEffect(() => {
    let live = true;
    backend.systemRemapStatus().then(
      (s) => live && setStatus(s),
      (e: unknown) => live && setError(errorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [backend]);

  if (status && !status.supported) return null;
  const installed = status?.installed ?? [];
  const foreign = status?.foreignEntries ?? 0;
  const problem = error ?? status?.lastError;

  return (
    <section className="card" aria-labelledby="system-title">
      <h2 id="system-title">
        System-wide remap <span className="tag">Advanced</span>
      </h2>
      <p>
        Writes your bindings to the Windows Scancode Map, so they work for every user and before
        sign-in, even when SnapKey is closed. Needs administrator approval and a restart.
      </p>
      {status?.pendingRestart && (
        <Notice tone="warning">Restart Windows for the latest change to take effect.</Notice>
      )}
      {foreign > 0 && (
        <Notice tone="warning">
          {foreign === 1 ? '1 entry was' : `${foreign} entries were`} set by another tool and cannot
          be shown here. SnapKey does not overwrite them silently.
        </Notice>
      )}
      {problem && <Notice tone="error">{problem}</Notice>}
      <h3>Installed now</h3>
      {installed.length > 0 ? (
        <PairList bindings={installed} layout={layout} />
      ) : (
        <p className="empty">{status ? 'No system-wide remaps.' : 'Checking…'}</p>
      )}
      <div className="row">
        <Button
          disabled={busy || !status || bindings.length === 0}
          onClick={() => setAsking('apply')}
        >
          Apply {bindings.length} {bindings.length === 1 ? 'binding' : 'bindings'}
        </Button>
        <Button
          variant="danger"
          disabled={busy || installed.length === 0}
          onClick={() => setAsking('clear')}
        >
          Remove from Windows
        </Button>
      </div>

      {asking === 'apply' && (
        <ConfirmDialog
          title="Apply system-wide?"
          confirmLabel="Continue"
          onClose={() => setAsking(null)}
          onConfirm={() =>
            void run(
              () => backend.systemRemapApply(bindings.map(({ from, to }) => ({ from, to }))),
              'System-wide remap saved. Restart Windows to apply it.',
            )
          }
        >
          <p>These keys will change for every user of this computer:</p>
          <PairList bindings={bindings} layout={layout} />
          <ul>
            <li>Windows asks for administrator approval.</li>
            <li>The change takes effect after you restart Windows.</li>
            <li>It stays active until you remove it here, even without SnapKey.</li>
          </ul>
        </ConfirmDialog>
      )}
      {asking === 'clear' && (
        <ConfirmDialog
          title="Remove the system-wide remap?"
          confirmLabel="Continue"
          danger
          onClose={() => setAsking(null)}
          onConfirm={() =>
            void run(
              () => backend.systemRemapClear(),
              'System-wide remap removed. Restart Windows to apply it.',
            )
          }
        >
          <p>
            Windows asks for administrator approval. Your keys return to normal after you restart
            Windows.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
