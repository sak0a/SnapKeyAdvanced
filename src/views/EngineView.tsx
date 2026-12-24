import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../backend/types';
import { Breaker } from '../components/Breaker';
import { ConfirmDialog } from '../components/Dialog';
import { ForegroundNotice } from '../components/ForegroundNotice';
import { KeyPair } from '../components/KeyCap';
import { Button, Empty, Notice, Tag } from '../components/ui';
import { GROUPS_COPY } from '../copy';
import { activeProfile, engineHasEffect } from '../domain/config';
import type { BoardLayout } from '../domain/keyboard';
import type { EngineStatus, RemapPair, SystemRemapStatus } from '../domain/types';
import { useLayout } from '../hooks/useLayout';
import { useTicker } from '../motion/motion';
import { useApp } from '../state/store';

const REFRESH_MS = 1000;

export function EngineView() {
  const capabilities = useApp((s) => s.appInfo?.capabilities);
  const layout = useLayout();
  const profile = useApp((s) => activeProfile(s.config));
  const bindings = profile.bindings.filter((b) => b.enabled);
  const skipped = profile.bindings.length - bindings.length;
  return (
    <div className="view">
      {capabilities?.sessionRemap ? (
        <SessionCard
          bindings={bindings}
          skipped={skipped}
          layout={layout}
          profileName={profile.name}
        />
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
  layout: BoardLayout;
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

interface SessionProps extends CardProps {
  profileName: string;
  /** Remaps that are switched off. */
  skipped: number;
}

function SessionCard({ bindings, skipped, layout, profileName }: SessionProps) {
  const engine = useApp((s) => s.engine);
  const busy = useApp((s) => s.engineBusy);
  const start = useApp((s) => s.requestStart);
  const stop = useApp((s) => s.stopEngine);
  const refresh = useApp((s) => s.refreshEngine);
  const setView = useApp((s) => s.setView);
  // The active profile may be empty while an enabled app rule still remaps or resolves per app,
  // which the engine supports; in that case starting is valid even with no remaps listed here.
  const canStart = useApp((s) => engineHasEffect(s.config));
  const rulesOnly = bindings.length === 0 && canStart;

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

  return (
    <section className="engine" data-state={state} aria-labelledby="session-title">
      {/* The line from the keyboard to the apps, with the breaker that closes it. */}
      <div className="circuit">
        <span className="circuit-end">Keyboard</span>
        <span className="circuit-line" data-in aria-hidden />
        <button
          type="button"
          className="power"
          disabled={busy || (!running && !canStart)}
          onClick={() => (running ? void stop() : start())}
        >
          <Breaker />
          <span>{running ? 'Turn off' : 'Turn on'}</span>
        </button>
        <span className="circuit-line" aria-hidden />
        <span className="circuit-end">All apps</span>
      </div>
      <div className="engine-body">
        <div>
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
              ? rulesOnly
                ? 'Your app rules decide what changes in each app, until you turn this off or quit.'
                : `The remaps of ${profileName} work in your other apps until you turn this off or quit.`
              : 'Your keyboard works as usual. Nothing is intercepted.'}
          </p>
          {engine?.lastError && <Notice tone="error">{engine.lastError}</Notice>}
          <ForegroundNotice />
          {running && engine ? (
            <Stats engine={engine} />
          ) : (
            <p className="muted consent-note">
              Each time you open SnapKey, it asks for your permission first. You then allow it to
              look at every key press through a standard Windows function, only to exchange the keys
              listed here. What you type is never recorded.
            </p>
          )}
        </div>
        <div className="applied">
          <h3 className="eyebrow">
            {running ? 'Applied to your keyboard' : 'What will be applied'}, from profile{' '}
            {profileName}
          </h3>
          {bindings.length > 0 ? (
            <PairList bindings={bindings} layout={layout} />
          ) : rulesOnly ? (
            <Empty
              title="Per-app rules only"
              action={<Button onClick={() => setView('app-rules')}>See app rules</Button>}
            >
              {profileName} has no remaps of its own, so nothing changes by default. Your app rules
              decide what each app gets.
            </Empty>
          ) : (
            <Empty
              title="Nothing to turn on yet"
              action={<Button onClick={() => setView('bindings')}>Remap a key</Button>}
            >
              {skipped > 0
                ? 'All remaps of this profile are switched off. Switch one on first.'
                : 'This profile has no remaps. Add one first.'}
            </Empty>
          )}
          <ul className="not-applied">
            {bindings.length > 0 && skipped > 0 && (
              <li>{skipped === 1 ? '1 remap is' : `${skipped} remaps are`} switched off</li>
            )}
            <li>
              {running && engine?.appliedRule.groupsLive && engine.foregroundExe ? (
                <>
                  Key groups: live now in <code>{engine.foregroundExe}</code>
                </>
              ) : (
                <>
                  {GROUPS_COPY.remapping} <Tag>{GROUPS_COPY.tag}</Tag>
                </>
              )}
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function Stats({ engine }: { engine: EngineStatus }) {
  const diagnostics = useApp((s) => s.config.settings.diagnosticsEnabled);
  const { stats } = engine;
  const seen = useTicker(stats.eventsSeen);
  const remapped = useTicker(stats.eventsRemapped);
  const micros = (v: number | null) => (v === null ? '–' : `${v.toFixed(1)} µs`);
  return (
    <dl className="stats">
      <div>
        <dt>Active remaps</dt>
        <dd>{engine.activeBindings}</dd>
      </div>
      <div>
        <dt>Key events seen</dt>
        <dd>{seen.toLocaleString('en')}</dd>
      </div>
      <div>
        <dt>Remapped</dt>
        <dd>{remapped.toLocaleString('en')}</dd>
      </div>
      {diagnostics && (
        <>
          <div>
            <dt>Average hook time</dt>
            <dd>{micros(stats.avgHookMicros)}</dd>
          </div>
          <div>
            <dt>Longest hook time</dt>
            <dd>{micros(stats.maxHookMicros)}</dd>
          </div>
        </>
      )}
    </dl>
  );
}

function SystemCard({ bindings, layout }: CardProps) {
  const backend = useApp((s) => s.backend);
  const notify = useApp((s) => s.notify);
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
        if (done && !next.lastError) notify(done);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [notify],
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
    <section className="block" aria-labelledby="system-title">
      <h2 id="system-title">System-wide remap</h2>
      <div className="block-body">
        <p>
          Optional. Stores your remaps in Windows itself (the “Scancode Map”), so they work for
          every user and before sign-in, even when SnapKey is closed. Needs administrator approval
          and a restart, and stays until you remove it here.
        </p>
        {status?.pendingRestart && (
          <Notice tone="warning">Restart Windows for the latest change to take effect.</Notice>
        )}
        {foreign > 0 && (
          <Notice tone="warning">
            {foreign === 1 ? '1 entry was' : `${foreign} entries were`} set by another tool and
            cannot be shown here. SnapKey does not overwrite them silently.
          </Notice>
        )}
        {problem && <Notice tone="error">{problem}</Notice>}
        <h3 className="eyebrow">Installed now</h3>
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
            Apply {bindings.length} {bindings.length === 1 ? 'remap' : 'remaps'}
          </Button>
          <Button
            variant="danger"
            disabled={busy || installed.length === 0}
            onClick={() => setAsking('clear')}
          >
            Remove from Windows
          </Button>
        </div>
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
