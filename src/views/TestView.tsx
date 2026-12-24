import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Play, Square } from 'lucide-react';
import { memo, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { Keyboard } from '../components/Keyboard';
import { Signal } from '../components/Signal';
import { Button, Notice, Segmented } from '../components/ui';
import { activeProfile, RESOLUTIONS } from '../domain/config';
import { isSupportedCode, keyName, type BoardLayout } from '../domain/keyboard';
import { SCENARIOS } from '../domain/scenarios';
import type { KeyCode } from '../domain/types';
import { useLayout } from '../hooks/useLayout';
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
  const notify = useApp((s) => s.notify);
  const layout = useLayout();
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

  let status: ReactNode =
    'Your keyboard is not being read. Click a key to press it, or Shift-click to keep it held.';
  if (capturing)
    status = (
      <>
        <strong>Listening.</strong> Press <kbd className="keycap">Esc</kbd> twice to stop.
      </>
    );
  else if (state.mode === 'playing')
    status = `${scenario?.description}${state.isSample ? ' Uses a sample setup, because this profile has no matching keys.' : ''}`;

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
          notify('Test stopped because the window or test area lost focus');
        }}
      >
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
        <div className="test-controls">
          <Button
            ref={startButton}
            className="btn record"
            variant={capturing ? 'default' : 'primary'}
            data-on={capturing || undefined}
            disabled={engineRunning}
            onClick={capturing ? stop : start}
          >
            <span className="record-dot" aria-hidden />
            {capturing ? 'Stop test' : 'Start test'}
          </Button>
          <p className="test-mode">{status}</p>
          <label className="scenario">
            <span className="sr-only">Scenario</span>
            <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {state.mode === 'playing' ? (
            <Button className="btn play" icon={Square} onClick={session.stop}>
              Stop
            </Button>
          ) : (
            <Button className="btn play" icon={Play} onClick={() => void session.play(scenarioId)}>
              Play
            </Button>
          )}
        </div>
        {engineRunning && (
          <Notice
            tone="warning"
            action={<Button onClick={() => void stopEngine()}>Turn remapping off</Button>}
          >
            Remapping is on, so your keys would be mapped twice here. Turn it off to test with your
            keyboard. The board and scenarios still work.
          </Notice>
        )}
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <SignalPanel session={session} layout={layout} />
    </div>
  );
}

interface PanelProps {
  session: TestSession;
  layout: BoardLayout;
}

type Mode = 'trace' | 'list';

function SignalPanel({ session, layout }: PanelProps) {
  const { history, total, profile } = useStore(session.store);
  const [mode, setMode] = useState<Mode>('trace');
  return (
    <section className="signal-panel" aria-labelledby="signal-title">
      <div className="signal-head">
        <h2 id="signal-title">
          Signal{' '}
          <span className="count" data-testid="history-count">
            {history.length}
          </span>
        </h2>
        <Now session={session} layout={layout} />
        <Segmented<Mode>
          legend="Show the input history as"
          value={mode}
          options={[
            { value: 'trace', label: 'Trace' },
            { value: 'list', label: 'List' },
          ]}
          onChange={setMode}
        />
        <Button variant="ghost" disabled={total === 0} onClick={session.clear}>
          Clear
        </Button>
      </div>
      {mode === 'trace' && <Signal history={history} profile={profile} layout={layout} />}
      {/* In trace mode the list stays available to screen readers. */}
      <div
        className={mode === 'list' ? 'history' : 'sr-only'}
        role="region"
        aria-label="Input history"
        tabIndex={mode === 'list' ? 0 : undefined}
      >
        {history.length === 0 ? (
          <p className="history-empty">
            Nothing recorded. Kept in memory only, up to {INPUT_HISTORY_LIMIT} entries, and cleared
            when you leave this view.
          </p>
        ) : (
          <ol>
            {history.map((row, i) => (
              <HistoryItem key={row.n} row={row} previous={history[i + 1]} layout={layout} />
            ))}
          </ol>
        )}
      </div>
      {mode === 'trace' && history.length === 0 && (
        <p className="signal-empty" aria-hidden>
          Press a key or play a scenario. Kept in memory only, cleared when you leave.
        </p>
      )}
    </section>
  );
}

/** What is going on right now. The marks are the same as on the board. */
function Now({ session, layout }: PanelProps) {
  const { held, result, profile } = useStore(session.store);
  return (
    <dl className="now">
      <KeyRow kind="held" label="Pressed" keys={held} layout={layout} />
      <KeyRow kind="output" label="Output" keys={result.logicalDown} layout={layout} />
      <KeyRow kind="suppressed" label="Suppressed" keys={result.suppressed} layout={layout} />
      {result.conflicts.map((c) => {
        const group = profile.groups.find((g) => g.id === c.groupId);
        return (
          group && (
            <div key={c.groupId}>
              <dt className="sr-only">Conflict</dt>
              <dd title={RESOLUTIONS[group.resolution].label}>
                {group.name}: {c.winner ? `${keyName(c.winner, layout)} wins` : 'none active'}
              </dd>
            </div>
          )
        );
      })}
    </dl>
  );
}

function KeyRow(p: { label: string; kind: string; keys: KeyCode[]; layout: BoardLayout }) {
  return (
    <div data-kind={p.kind} data-some={p.keys.length > 0 || undefined}>
      <dt>
        <span className="sample" aria-hidden />
        {p.label}
      </dt>
      <dd>
        {p.keys.map((k) => keyName(k, p.layout)).join(' ') || <span className="sr-only">None</span>}
      </dd>
    </div>
  );
}

const Direction = ({ down }: { down: boolean }) => {
  const Icon = down ? ArrowDownToLine : ArrowUpFromLine;
  return (
    <span className="direction" data-down={down || undefined}>
      <Icon size={12} strokeWidth={2.25} aria-hidden />
      <span className="sr-only">{down ? 'pressed' : 'released'}</span>
    </span>
  );
};

/** Time since the entry before, which is what matters for overlaps. */
function sinceText(row: HistoryRow, previous: HistoryRow | undefined): string {
  if (!previous) return 'start';
  const ms = row.tMs - previous.tMs;
  return ms < 1000 ? `+${ms} ms` : `+${(ms / 1000).toFixed(ms < 10_000 ? 2 : 0)} s`;
}

const HistoryItem = memo(function HistoryItem(p: {
  row: HistoryRow;
  previous: HistoryRow | undefined;
  layout: BoardLayout;
}) {
  const { row, layout } = p;
  return (
    <li className="event" data-down={row.down || undefined}>
      <time className="num">{sinceText(row, p.previous)}</time>
      <span className="event-in">
        <Direction down={row.down} />
        {keyName(row.code, layout)}
      </span>
      <ArrowRight className="pair-arrow" size={13} aria-hidden />
      <span className="event-out">
        {row.outputs.map((o, i) => (
          <span key={i} className="event-key">
            <Direction down={o.down} />
            {keyName(o.code, layout)}
          </span>
        ))}
        {row.outputs.length === 0 && (
          <span className="muted">{row.down ? 'Suppressed' : 'No change'}</span>
        )}
      </span>
    </li>
  );
});
