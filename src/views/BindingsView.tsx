import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Keyboard as KeyboardIcon,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Arc } from '../components/Arcs';
import { Keyboard, type KeyMark } from '../components/Keyboard';
import { KeyCap } from '../components/KeyCap';
import { Button, Empty, IconButton, Notice, Switch } from '../components/ui';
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
  const listTitle = useRef<HTMLHeadingElement>(null);
  const list = useListMotion<HTMLUListElement>();
  const board = useRef<HTMLDivElement>(null);
  const name = (code: KeyCode) => keyName(code, layout);

  // Opened by "New binding" from elsewhere: go straight to the board.
  useEffect(() => {
    if (!takeNewBinding()) return;
    board.current?.querySelector<HTMLElement>('[data-code][tabindex="0"]')?.focus();
    announce('New binding. Choose the key to change.');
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

  const commit = () => {
    const next = applyDraft(config, draft);
    if (!next || !draft.from || !draft.to) return;
    const pair = `${name(draft.from)} → ${name(draft.to)}`;
    const label = draft.id
      ? `Change binding to ${pair}`
      : draft.swap
        ? `Swap ${name(draft.from)} and ${name(draft.to)}`
        : `Add binding ${pair}`;
    if (mutate(label, () => next).ok) clear();
  };

  /** Dropping one key on another is a complete choice, so it applies right away. */
  const connect = (from: KeyCode, to: KeyCode) => {
    const existing = profile.bindings.find((b) => b.from === from && b.enabled);
    const next = applyDraft(config, { ...EMPTY, id: existing?.id ?? null, from, to });
    if (!next) return;
    const pair = `${name(from)} → ${name(to)}`;
    const result = mutate(`${existing ? 'Change binding to' : 'Add binding'} ${pair}`, () => next);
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
    mutate(`Delete binding ${name(b.from)} → ${name(b.to)}`, (c) =>
      withActiveProfile(c, (p) => ({ ...p, bindings: p.bindings.filter((x) => x.id !== b.id) })),
    );
    if (draft.id === b.id) clear();
    listTitle.current?.focus();
  };

  const marks: Partial<Record<KeyCode, KeyMark>> = {};
  if (draft.from) marks[draft.from] = 'from';
  if (draft.to && draft.to !== draft.from) marks[draft.to] = 'to';

  const chained = profile.bindings.find((b) => b.enabled && b.from === draft.to);
  const spot = profile.bindings.find((b) => b.id === spotId);
  const choosing = draft.from !== null || draft.to !== null;
  let arc: Arc | null = null;
  if (spot) arc = { from: spot.from, to: spot.to, off: !spot.enabled };
  else if (draft.from && draft.to && draft.from !== draft.to)
    arc = { from: draft.from, to: draft.to };

  let hint = 'Click a key, or drag one onto another.';
  if (draft.from && !draft.to) hint = `Now choose what ${name(draft.from)} should act as.`;
  else if (draft.from && draft.to) {
    hint = `Pressing ${name(draft.from)} will act as ${name(draft.to)}.`;
    if (chained && chained.to !== draft.from && !draft.swap)
      hint += ` The binding on ${name(draft.to)} is not applied on top.`;
  }

  return (
    <div
      className="view"
      onKeyDown={(e) => {
        if (e.code === 'Escape' && !capturing) clear();
      }}
    >
      <div ref={board} className="board-stage">
        <Keyboard
          layout={layout}
          profile={profile}
          label="Keyboard, choose keys for a binding"
          hint="Use the arrow keys to move between keys and Enter to choose one."
          marks={choosing ? marks : undefined}
          arc={arc}
          onPick={choose}
          onConnect={connect}
        />
      </div>

      <section
        className="composer"
        data-capturing={capturing || undefined}
        aria-label={draft.id ? 'Edit binding' : 'New binding'}
      >
        <SlotButton
          label="Key"
          role="from"
          value={draft.from && name(draft.from)}
          active={slot === 'from'}
          capturing={capturing && slot === 'from'}
          onClick={() => setSlot('from')}
        />
        {draft.id ? (
          <span className="slot-link">
            <ArrowRight size={18} aria-hidden />
          </span>
        ) : (
          <label
            className="slot-link"
            data-tip={draft.swap ? 'Swaps both keys' : 'One way. Click to swap both keys'}
          >
            <input
              type="checkbox"
              aria-label="Swap both keys"
              checked={draft.swap}
              onChange={(e) => {
                const swap = e.target.checked;
                setDraft((d) => ({ ...d, swap }));
              }}
            />
            {draft.swap ? (
              <ArrowLeftRight key="swap" size={18} aria-hidden />
            ) : (
              <ArrowRight key="one" size={18} aria-hidden />
            )}
            <span aria-hidden>{draft.swap ? 'Swap' : 'One way'}</span>
          </label>
        )}
        <SlotButton
          label="Acts as"
          role="to"
          value={draft.to && name(draft.to)}
          active={slot === 'to'}
          capturing={capturing && slot === 'to'}
          onClick={() => setSlot('to')}
        />
        <div className="composer-text">
          {errors[0] ? (
            <p className="field-error" role="alert">
              {errors[0].message}
            </p>
          ) : (
            <p className="hint">{hint}</p>
          )}
        </div>
        <div className="composer-actions">
          <Button
            icon={KeyboardIcon}
            aria-pressed={capturing}
            onClick={() => setCapturing((c) => !c)}
          >
            {capturing ? 'Cancel (Esc)' : 'Press a key'}
          </Button>
          {choosing && (
            <Button variant="ghost" onClick={clear}>
              {draft.id ? 'Cancel' : 'Clear'}
            </Button>
          )}
          <Button
            variant="primary"
            icon={draft.id ? Check : Plus}
            disabled={!draft.from || !draft.to || errors.length > 0}
            onClick={commit}
          >
            {draft.id ? 'Save change' : 'Add binding'}
          </Button>
        </div>
        {capturing && engineRunning && (
          <Notice tone="warning">
            Remapping is on, so keys that are already mapped arrive here as their target.
          </Notice>
        )}
      </section>

      <section aria-labelledby="bindings-title">
        <h2 id="bindings-title" ref={listTitle} tabIndex={-1}>
          Bindings <span className="count">{profile.bindings.length}</span>
        </h2>
        {profile.bindings.length === 0 && (
          <Empty
            title="No bindings in this profile yet"
            action={
              <Button icon={KeyboardIcon} onClick={() => setCapturing(true)}>
                Press the first key
              </Button>
            }
          >
            Drag a key onto another one, or press the key you want to change. Bound keys light up on
            the board.
          </Empty>
        )}
        <ul ref={list} className="binding-list" aria-labelledby="bindings-title">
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
                <span className="binding-pair">
                  <KeyCap code={b.from} layout={layout} />
                  <ArrowRight className="pair-arrow" size={14} aria-hidden />
                  <span className="sr-only">acts as</span>
                  <KeyCap code={b.to} layout={layout} />
                  {!onBoard && <span className="muted">not on this board</span>}
                </span>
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
  );
}

function SlotButton(p: {
  label: string;
  role: Slot;
  value: string | null;
  active: boolean;
  capturing: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="slot"
      data-role={p.role}
      aria-pressed={p.active}
      data-capturing={p.capturing || undefined}
      onClick={p.onClick}
    >
      <span className="slot-label">{p.label}</span>
      <span key={p.value} className="slot-value" data-empty={!p.value || undefined}>
        {p.capturing ? 'Press a key' : (p.value ?? 'Choose')}
      </span>
    </button>
  );
}
