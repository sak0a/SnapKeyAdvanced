import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, type KeyMark } from '../components/Keyboard';
import { KeyPair } from '../components/KeyCap';
import type { Trace } from '../components/Traces';
import { Button, Empty, IconButton, Switch } from '../components/ui';
import { activeProfile, newId, withActiveProfile } from '../domain/config';
import { boardFor, keyName } from '../domain/keyboard';
import type { Binding, Config, KeyCode } from '../domain/types';
import { validateConfig } from '../domain/validation';
import { useKeyCapture } from '../hooks/useKeyCapture';
import { useLayout } from '../hooks/useLayout';
import { useListMotion } from '../motion/motion';
import { useApp } from '../state/store';

interface Draft {
  /** Set while editing an existing binding. */
  id: string | null;
  from: KeyCode | null;
  to: KeyCode | null;
  swap: boolean;
}

const EMPTY: Draft = { id: null, from: null, to: null, swap: false };
type Slot = 'from' | 'to';

/** The config with the draft applied, or null while a key is missing. */
function applyDraft(config: Config, draft: Draft): Config | null {
  const { from, to, id } = draft;
  if (!from || !to) return null;
  return withActiveProfile(config, (p) => {
    if (id && p.bindings.some((b) => b.id === id))
      return {
        ...p,
        bindings: p.bindings.map((b) => (b.id === id ? { ...b, from, to } : b)),
      };
    const added: Binding[] = [{ id: newId('b'), from, to, enabled: true }];
    if (draft.swap) added.push({ id: newId('b'), from: to, to: from, enabled: true });
    return { ...p, bindings: [...p.bindings, ...added] };
  });
}

export function BindingsView() {
  const config = useApp((s) => s.config);
  const engineRunning = useApp((s) => s.engine?.state === 'running');
  const mutate = useApp((s) => s.mutate);
  const announce = useApp((s) => s.announce);
  const notify = useApp((s) => s.notify);
  const takeNewBinding = useApp((s) => s.takeNewBinding);
  const layout = useLayout();
  const profile = activeProfile(config);

  const [draft, setDraft] = useState(EMPTY);
  const [slot, setSlot] = useState<Slot>('from');
  const [capturing, setCapturing] = useState(false);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  /** Binding under the pointer or with focus; its keys light up on the board. */
  const [spotId, setSpotId] = useState<string | null>(null);
  const listSection = useRef<HTMLElement>(null);
  const list = useListMotion<HTMLUListElement>();
  const board = useRef<HTMLDivElement>(null);
  const name = (code: KeyCode) => keyName(code, layout);

  // Opened by "New binding" from elsewhere: go straight to the board.
  useEffect(() => {
    if (!takeNewBinding()) return;
    board.current?.querySelector<HTMLElement>('[data-code][tabindex="0"]')?.focus();
    announce('New remap. Choose the key to change.');
  }, [announce, takeNewBinding]);

  const errors = useMemo(() => {
    const next = applyDraft(config, draft);
    return next ? validateConfig(next) : [];
  }, [config, draft]);

  const choose = (code: KeyCode, into: Slot = slot) => {
    setCapturing(false);
    setRowError(null);
    if (into === 'to') {
      setDraft((d) => ({ ...d, to: code }));
      announce(`Target: ${name(code)}`);
      return;
    }
    const existing =
      profile.bindings.find((b) => b.from === code && b.enabled) ??
      profile.bindings.find((b) => b.from === code);
    // A key that is already mapped opens its binding instead of starting a duplicate.
    if (existing && !draft.id) setDraft({ ...EMPTY, id: existing.id, from: code, to: existing.to });
    else setDraft((d) => ({ ...d, from: code }));
    setSlot('to');
    announce(`Source: ${name(code)}. Now choose the target.`);
  };

  const clear = () => {
    setDraft(EMPTY);
    setSlot('from');
    setCapturing(false);
  };

  /** A click on the board: chooses a key, or lets go of one that is already chosen. */
  const pick = (code: KeyCode) => {
    if (code === draft.from && (draft.to === null || draft.id !== null)) {
      clear();
      announce('Nothing chosen');
    } else if (code === draft.to && slot === 'to') {
      setCapturing(false);
      setDraft((d) => ({ ...d, to: null }));
      announce('Target cleared');
    } else choose(code);
  };

  const commit = () => {
    const next = applyDraft(config, draft);
    if (!next || !draft.from || !draft.to) return;
    const pair = `${name(draft.from)} → ${name(draft.to)}`;
    const label = draft.id
      ? `Change remap to ${pair}`
      : draft.swap
        ? `Swap ${name(draft.from)} and ${name(draft.to)}`
        : `Add remap ${pair}`;
    if (mutate(label, () => next).ok) clear();
  };

  /** Dropping one key on another is a complete choice, so it applies right away. */
  const connect = (from: KeyCode, to: KeyCode) => {
    const existing = profile.bindings.find((b) => b.from === from && b.enabled);
    const next = applyDraft(config, { ...EMPTY, id: existing?.id ?? null, from, to });
    if (!next) return;
    const pair = `${name(from)} → ${name(to)}`;
    const result = mutate(`${existing ? 'Change remap to' : 'Add remap'} ${pair}`, () => next);
    if (result.ok) clear();
    else setDraft({ ...EMPTY, from, to });
  };

  useKeyCapture(capturing, choose, () => {
    setCapturing(false);
    notify('Key capture cancelled');
  });

  const setEnabled = (b: Binding, enabled: boolean) => {
    const result = mutate(`Turn ${enabled ? 'on' : 'off'} ${name(b.from)} → ${name(b.to)}`, (c) =>
      withActiveProfile(c, (p) => ({
        ...p,
        bindings: p.bindings.map((x) => (x.id === b.id ? { ...x, enabled } : x)),
      })),
    );
    setRowError(result.ok ? null : { id: b.id, text: result.errors[0]?.message ?? '' });
  };

  const remove = (b: Binding) => {
    mutate(`Delete remap ${name(b.from)} → ${name(b.to)}`, (c) =>
      withActiveProfile(c, (p) => ({ ...p, bindings: p.bindings.filter((x) => x.id !== b.id) })),
    );
    if (draft.id === b.id) clear();
    listSection.current?.focus({ preventScroll: true });
  };

  const marks: Partial<Record<KeyCode, KeyMark>> = {};
  if (draft.from) marks[draft.from] = 'from';
  if (draft.to && draft.to !== draft.from) marks[draft.to] = 'to';

  const chained = profile.bindings.find((b) => b.enabled && b.from === draft.to);
  const spot = profile.bindings.find((b) => b.id === spotId);
  const choosing = draft.from !== null || draft.to !== null;
  let trace: Trace | null = null;
  if (spot) trace = { from: spot.from, to: spot.to, off: !spot.enabled };
  else if (draft.from && draft.to && draft.from !== draft.to)
    trace = { from: draft.from, to: draft.to };

  let hint = 'Click a key, then the key it should act as. Or drag one onto the other.';
  if (draft.from && !draft.to) hint = `Now choose what ${name(draft.from)} should act as.`;
  else if (draft.from && draft.to) {
    hint = `Pressing ${name(draft.from)} will act as ${name(draft.to)}.`;
    if (chained && chained.to !== draft.from && !draft.swap)
      hint += ` The remap of ${name(draft.to)} is not applied on top.`;
  }

  return (
    <div
      className="view"
      onKeyDown={(e) => {
        if (e.code === 'Escape' && !capturing) clear();
      }}
    >
      <div ref={board}>
        <Keyboard
          layout={layout}
          profile={profile}
          label="Keyboard, choose keys for a remap"
          hint="Use the arrow keys to move between keys and Enter to choose one."
          marks={choosing ? marks : undefined}
          trace={trace}
          onPick={pick}
          onConnect={connect}
          onClear={clear}
        />
      </div>

      <div className="lower">
        <section
          className="composer"
          data-ready={(draft.from && draft.to && errors.length === 0) || undefined}
          aria-label={draft.id ? 'Edit remap' : 'New remap'}
        >
          <div className="route">
            <Node
              label="Key"
              role="from"
              value={draft.from && name(draft.from)}
              active={slot === 'from'}
              capturing={capturing && slot === 'from'}
              onClick={() => setSlot('from')}
            />
            <RouteLink
              swap={draft.swap}
              fixed={draft.id !== null}
              onChange={(swap) => setDraft((d) => ({ ...d, swap }))}
            />
            <Node
              label="Acts as"
              role="to"
              value={draft.to && name(draft.to)}
              active={slot === 'to'}
              capturing={capturing && slot === 'to'}
              onClick={() => setSlot('to')}
            />
          </div>
          <div className="composer-side">
            {errors[0] ? (
              <p className="field-error" role="alert">
                {errors[0].message}
              </p>
            ) : (
              <p className="hint">
                {capturing && engineRunning
                  ? 'Remapping is on, so keys that are already remapped arrive here as their target.'
                  : hint}
              </p>
            )}
            {/* The capture button never moves; the others appear next to it. */}
            <div className="composer-actions">
              <Button
                className="btn capture"
                aria-pressed={capturing}
                onClick={() => setCapturing((c) => !c)}
              >
                {capturing ? 'Cancel (Esc)' : 'Press a key'}
              </Button>
              {draft.from && draft.to && (
                <Button variant="primary" disabled={errors.length > 0} onClick={commit}>
                  {draft.id ? 'Save change' : 'Add remap'}
                </Button>
              )}
              {choosing && (
                <Button variant="ghost" onClick={clear}>
                  {draft.id ? 'Cancel' : 'Clear'}
                </Button>
              )}
            </div>
          </div>
        </section>

        <section ref={listSection} className="list-side" tabIndex={-1} aria-label="Remaps">
          {profile.bindings.length === 0 ? (
            <Empty title="No remaps in this profile yet">
              Click a key on the board above, then the key it should act as.
            </Empty>
          ) : (
            <LiveState />
          )}
          <ul ref={list} className="rows binding-list" aria-label="Remaps">
            {profile.bindings.map((b) => {
              const pair = `${name(b.from)} to ${name(b.to)}`;
              const onBoard = boardFor(layout).some((k) => k.code === b.from);
              return (
                <li
                  key={b.id}
                  className="binding"
                  data-flip={b.id}
                  data-off={!b.enabled || undefined}
                  data-editing={draft.id === b.id || undefined}
                  onPointerEnter={() => setSpotId(b.id)}
                  onPointerLeave={() => setSpotId(null)}
                  onFocus={() => setSpotId(b.id)}
                  onBlur={() => setSpotId(null)}
                >
                  <KeyPair from={b.from} to={b.to} layout={layout} />
                  {!onBoard && <span className="muted">not on this board</span>}
                  <span className="binding-tools">
                    <IconButton
                      icon={Pencil}
                      label={`Edit ${pair}`}
                      onClick={() => {
                        setDraft({ id: b.id, from: b.from, to: b.to, swap: false });
                        setSlot('to');
                        announce(`Editing ${pair}. Choose a new target.`);
                      }}
                    />
                    <IconButton icon={Trash2} label={`Delete ${pair}`} onClick={() => remove(b)} />
                  </span>
                  <Switch
                    checked={b.enabled}
                    label={`Enable ${pair}`}
                    onChange={(on) => setEnabled(b, on)}
                  />
                  {rowError?.id === b.id && (
                    <span className="field-error" role="alert">
                      {rowError.text}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Whether the list has any effect right now, and the way to change that. */
function LiveState() {
  const running = useApp((s) => s.engine?.state === 'running');
  const setView = useApp((s) => s.setView);
  return (
    <div className="live-state">
      <p>
        {running ? (
          <>
            <strong>Live.</strong> These work in your other apps now.
          </>
        ) : (
          <>
            <strong>Not live.</strong> These do nothing until you switch remapping on.
          </>
        )}
      </p>
      <Button onClick={() => setView('engine')}>{running ? 'Manage' : 'Go live'}</Button>
    </div>
  );
}

/** One end of the remap being edited, drawn like a key on the board. */
function Node(p: {
  label: string;
  role: Slot;
  value: string | null;
  active: boolean;
  capturing: boolean;
  onClick: () => void;
}) {
  const text = p.capturing ? 'Press' : p.value;
  return (
    <button
      type="button"
      className="node"
      data-role={p.role}
      data-filled={p.value !== null || undefined}
      data-capturing={p.capturing || undefined}
      aria-pressed={p.active}
      onClick={p.onClick}
    >
      <span className="node-disc">
        <span className="node-value" data-long={(text && text.length > 2) || undefined}>
          {text ?? <span className="sr-only">not chosen</span>}
        </span>
      </span>
      <span className="node-label">{p.label}</span>
    </button>
  );
}

/** The wire between both ends. Clicking it makes the remap a swap. */
function RouteLink(p: { swap: boolean; fixed: boolean; onChange: (swap: boolean) => void }) {
  const wire = (
    <svg viewBox="0 0 88 24" aria-hidden>
      <path className="link-line" d="M4 12H84" />
      <path className="link-head" d="M77 6L84 12L77 18" />
      {p.swap && <path className="link-head" data-back d="M11 6L4 12L11 18" />}
    </svg>
  );
  if (p.fixed) return <span className="link">{wire}</span>;
  return (
    <label className="link" data-tip={p.swap ? 'Swaps both keys' : 'One way. Click to swap both'}>
      <input
        type="checkbox"
        aria-label="Swap both keys"
        checked={p.swap}
        onChange={(e) => p.onChange(e.target.checked)}
      />
      {wire}
      <span className="node-label" aria-hidden>
        {p.swap ? 'Swap' : 'One way'}
      </span>
    </label>
  );
}
