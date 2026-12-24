import { Eraser, FlaskConical, Play, Square } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Keyboard } from '../components/Keyboard';
import { Button, Notice } from '../components/ui';
import { activeProfile, RESOLUTIONS } from '../domain/config';
import { isSupportedCode, keyName } from '../domain/keyboard';
import { SCENARIOS } from '../domain/scenarios';
import type { KeyCode, Layout, Profile } from '../domain/types';
import { useApp } from '../state/store';
import {
  createTestSession,
  INPUT_HISTORY_LIMIT,
  type HistoryRow,
  type TestSession,
} from '../state/testSession';

const ESCAPE_TWICE_MS = 700;

export function TestView() {
  const backend = useApp((s) => s.backend);
  const announce = useApp((s) => s.announce);
  const layout = useApp((s) => s.config.settings.layout);
  const profile = useApp((s) => activeProfile(s.config));
  const engineRunning = useApp((s) => s.engine?.state === 'running');
  const stopEngine = useApp((s) => s.stopEngine);

  const [session] = useState(() => createTestSession(backend, profile));
  const state = useStore(session.store);
  const surface = useRef<HTMLDivElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const lastEscape = useRef(-Infinity);
  const capturing = state.mode === 'capturing';
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0]?.id ?? '');
  const scenario = SCENARIOS.find((s) => s.id === scenarioId);

  useEffect(() => session.setProfile(profile), [session, profile]);
  // Nothing recorded here outlives the view.
  useEffect(() => () => session.dispose(), [session]);
  // With the live engine on, keys would arrive already remapped and be mapped twice.
  useEffect(() => {
    if (engineRunning && session.store.getState().mode === 'capturing') session.stop();
  }, [engineRunning, session]);

  const start = () => {
    session.startCapture();
    lastEscape.current = -Infinity;
    surface.current?.focus();
    announce('Test started. Press Escape twice to stop.');
  };
  const stop = () => {
    session.stop();
    startButton.current?.focus();
    announce('Test stopped');
  };

  const onKey = (event: KeyboardEvent, down: boolean) => {
    if (!capturing) return;
    event.preventDefault();
    event.stopPropagation();
    const { code } = event;
    if (!isSupportedCode(code)) return;
    if (!down) return session.release(code);
    if (event.repeat) return;
    if (code === 'Escape') {
      if (event.timeStamp - lastEscape.current < ESCAPE_TWICE_MS) return stop();
      lastEscape.current = event.timeStamp;
    }
    session.press(code, 'keyboard');
  };

  return (
    <div className="view">
      <div
        ref={surface}
        className="test-surface"
        data-capturing={capturing || undefined}
        tabIndex={-1}
        role="group"
        aria-label="Test surface"
        onKeyDownCapture={(e) => onKey(e, true)}
        onKeyUpCapture={(e) => onKey(e, false)}
        onBlur={(e) => {
          if (!capturing || e.currentTarget.contains(e.relatedTarget)) return;
          session.stop();
          announce('Test stopped because the window or test area lost focus');
        }}
      >
        <div className="test-controls">
          <Button
            ref={startButton}
            variant={capturing ? 'danger' : 'primary'}
            icon={capturing ? Square : FlaskConical}
            disabled={engineRunning}
            onClick={capturing ? stop : start}
          >
            {capturing ? 'Stop test' : 'Start test'}
          </Button>
          <span className="test-mode">
            {capturing ? (
              <>
                <strong>Listening.</strong> Press <kbd className="keycap">Esc</kbd> twice to stop.
              </>
            ) : (
              'Your keyboard is not being read.'
            )}
          </span>
          <label className="scenario">
            <span>Scenario</span>
            <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {state.mode === 'playing' ? (
            <Button icon={Square} onClick={session.stop}>
              Stop
            </Button>
          ) : (
            <Button icon={Play} onClick={() => void session.play(scenarioId)}>
              Play
            </Button>
          )}
        </div>
        <p className="hint" id="test-hint">
          {state.mode === 'playing'
            ? `Playing: ${scenario?.description}${state.isSample ? ' Uses a sample setup, because this profile has no matching keys.' : ''}`
            : 'Click a key on the board to press it. Shift-click keeps it held.'}
        </p>
        {engineRunning && (
          <Notice
            tone="warning"
            action={<Button onClick={() => void stopEngine()}>Turn remapping off</Button>}
          >
            Remapping is on, so your keys would be mapped twice here. Turn it off to test with your
            keyboard. The board and scenarios still work.
          </Notice>
        )}
        <Keyboard
          layout={layout}
          profile={state.profile}
          label="Keyboard, press keys to simulate them"
          hint="Use the arrow keys to move between keys. Hold Enter to press a key, Shift+Enter keeps it held."
          live={{
            held: state.held,
            latched: state.latched,
            output: state.result.logicalDown,
            suppressed: state.result.suppressed,
          }}
          onPress={(code) => session.press(code, 'board')}
          onRelease={session.release}
          onLatch={session.toggleLatch}
        />
        <ul className="legend" aria-label="Key states">
          <li>
            <span className="key-sample" data-held /> Pressed
          </li>
          <li>
            <span className="key-sample" data-output /> Output active
          </li>
          <li>
            <span className="key-sample" data-suppressed /> Suppressed by its group
          </li>
        </ul>
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}

      <div className="split">
        <ResultPanel session={session} layout={layout} />
        <HistoryPanel session={session} layout={layout} />
      </div>
    </div>
  );
}

interface PanelProps {
  session: TestSession;
  layout: Layout;
}

function ResultPanel({ session, layout }: PanelProps) {
  const { held, result, profile } = useStore(session.store);
  return (
    <section aria-labelledby="result-title">
      <h2 id="result-title">Right now</h2>
      <dl className="result card">
        <KeyRow label="Pressed" keys={held} layout={layout} />
        <KeyRow label="Output" keys={result.logicalDown} layout={layout} />
        <KeyRow label="Suppressed" keys={result.suppressed} layout={layout} />
        <dt>Conflicts</dt>
        <dd>
          {result.conflicts.length === 0 && <span className="muted">None</span>}
          {result.conflicts.map((c) => (
            <Conflict key={c.groupId} conflict={c} profile={profile} layout={layout} />
          ))}
        </dd>
      </dl>
    </section>
  );
}

function Conflict(p: {
  conflict: HistoryRow['conflicts'][number];
  profile: Profile;
  layout: Layout;
}) {
  const i = p.profile.groups.findIndex((g) => g.id === p.conflict.groupId);
  const group = p.profile.groups[i];
  if (!group) return null;
  const { winner } = p.conflict;
  return (
    <span className="conflict">
      <span className="group-chip" data-color={group.color} aria-hidden>
        {i + 1}
      </span>
      {group.name}: {winner ? `${keyName(winner, p.layout)} wins` : 'none active'} (
      {RESOLUTIONS[group.resolution].label.toLowerCase()})
    </span>
  );
}

function KeyRow({ label, keys, layout }: { label: string; keys: KeyCode[]; layout: Layout }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {keys.length === 0 && <span className="muted">None</span>}
        {keys.map((k) => (
          <kbd key={k} className="keycap">
            {keyName(k, layout)}
          </kbd>
        ))}
      </dd>
    </>
  );
}

function HistoryPanel({ session, layout }: PanelProps) {
  const history = useStore(session.store, (s) => s.history);
  const total = useStore(session.store, (s) => s.total);
  const outputText = (row: HistoryRow) => {
    if (row.outputs.length > 0)
      return row.outputs.map((o) => `${keyName(o.code, layout)} ${o.down ? '↓' : '↑'}`).join('  ');
    return row.down ? 'Suppressed' : 'No change';
  };
  return (
    <section aria-labelledby="history-title">
      <div className="section-head">
        <h2 id="history-title">
          Input history{' '}
          <span className="count" data-testid="history-count">
            {history.length}
          </span>
        </h2>
        <Button variant="ghost" icon={Eraser} disabled={total === 0} onClick={session.clear}>
          Clear
        </Button>
      </div>
      {history.length === 0 ? (
        <p className="empty">
          Kept in memory only, up to {INPUT_HISTORY_LIMIT} entries. Cleared when you leave this
          view.
        </p>
      ) : (
        <div className="history" role="region" aria-labelledby="history-title" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Input</th>
                <th scope="col">Output</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.n}>
                  <td className="num">{(row.tMs / 1000).toFixed(3)} s</td>
                  <td>
                    {keyName(row.code, layout)} {row.down ? '↓' : '↑'}
                    <span className="sr-only">{row.down ? 'pressed' : 'released'}</span>
                  </td>
                  <td className={row.outputs.length === 0 ? 'muted' : undefined}>
                    {outputText(row)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
