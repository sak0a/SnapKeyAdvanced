import { ArrowRight, Check, Keyboard as KeyboardIcon, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Keyboard, type KeyMark } from '../components/Keyboard';
import { Button, IconButton, KeyCap, Notice, Switch } from '../components/ui';
import { activeProfile, newId, withActiveProfile } from '../domain/config';
import { boardFor, keyName } from '../domain/keyboard';
import type { Binding, Config, KeyCode } from '../domain/types';
import { validateConfig } from '../domain/validation';
import { useKeyCapture } from '../hooks/useKeyCapture';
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
  const { layout } = config.settings;
  const profile = activeProfile(config);

  const [draft, setDraft] = useState(EMPTY);
  const [slot, setSlot] = useState<Slot>('from');
  const [capturing, setCapturing] = useState(false);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const name = (code: KeyCode) => keyName(code, layout);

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

  useKeyCapture(capturing, choose, () => {
    setCapturing(false);
    announce('Key capture cancelled');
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
  let hint = 'Click a key on the board, or press one with “Press a key”.';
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
      <Keyboard
        layout={layout}
        profile={profile}
        label="Keyboard, choose keys for a binding"
        hint="Use the arrow keys to move between keys and Enter to choose one."
        marks={marks}
        onPick={choose}
      />

      <section className="composer" aria-label={draft.id ? 'Edit binding' : 'New binding'}>
        <div className="composer-row">
          {(['from', 'to'] as const).map((s) => (
            <SlotButton
              key={s}
              label={s === 'from' ? 'Key' : 'Acts as'}
              value={draft[s] && name(draft[s])}
              active={slot === s}
              capturing={capturing && slot === s}
              arrow={s === 'to'}
              onClick={() => setSlot(s)}
            />
          ))}
          <Button
            icon={KeyboardIcon}
            aria-pressed={capturing}
            onClick={() => setCapturing((c) => !c)}
          >
            {capturing ? 'Cancel (Esc)' : 'Press a key'}
          </Button>
          {!draft.id && (
            <label className="check">
              <input
                type="checkbox"
                checked={draft.swap}
                onChange={(e) => {
                  const swap = e.target.checked;
                  setDraft((d) => ({ ...d, swap }));
                }}
              />
              Swap both keys
            </label>
          )}
          <div className="composer-actions">
            {(draft.from || draft.to) && (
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
        </div>
        {errors[0] ? (
          <p className="field-error" role="alert">
            {errors[0].message}
          </p>
        ) : (
          <p className="hint">{hint}</p>
        )}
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
        {profile.bindings.length === 0 ? (
          <p className="empty">
            No bindings in this profile yet. Choose a key on the board to add the first one.
          </p>
        ) : (
          <table className="table bindings-table">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Acts as</th>
                <th scope="col">Enabled</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {profile.bindings.map((b) => {
                const pair = `${name(b.from)} to ${name(b.to)}`;
                const onBoard = boardFor(layout).some((k) => k.code === b.from);
                return (
                  <tr
                    key={b.id}
                    data-off={!b.enabled || undefined}
                    data-editing={draft.id === b.id}
                  >
                    <td>
                      <KeyCap code={b.from} layout={layout} />
                      {!onBoard && <span className="muted"> not on this board</span>}
                    </td>
                    <td>
                      <KeyCap code={b.to} layout={layout} />
                    </td>
                    <td>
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
                    </td>
                    <td className="actions">
                      <IconButton
                        icon={Pencil}
                        label={`Edit ${pair}`}
                        onClick={() => {
                          setDraft({ id: b.id, from: b.from, to: b.to, swap: false });
                          setSlot('to');
                          announce(`Editing ${pair}. Choose a new target.`);
                        }}
                      />
                      <IconButton
                        icon={Trash2}
                        label={`Delete ${pair}`}
                        onClick={() => remove(b)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function SlotButton(p: {
  label: string;
  value: string | null;
  active: boolean;
  capturing: boolean;
  arrow: boolean;
  onClick: () => void;
}) {
  return (
    <>
      {p.arrow && <ArrowRight className="slot-arrow" size={16} aria-hidden />}
      <button
        type="button"
        className="slot"
        aria-pressed={p.active}
        data-capturing={p.capturing || undefined}
        onClick={p.onClick}
      >
        <span className="slot-label">{p.label}</span>
        <span className="slot-value" data-empty={!p.value || undefined}>
          {p.capturing ? 'Press a key' : (p.value ?? 'Choose a key')}
        </span>
      </button>
    </>
  );
}
