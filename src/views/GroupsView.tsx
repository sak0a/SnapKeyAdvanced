import { Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Keyboard, type KeyMark } from '../components/Keyboard';
import { GroupRing } from '../components/KeyShape';
import { Button, Empty, IconButton, NameField, Segmented } from '../components/ui';
import { activeProfile, newId, RESOLUTIONS, uniqueName, withActiveProfile } from '../domain/config';
import { keyName } from '../domain/keyboard';
import { LIMITS, type KeyCode, type KeyGroup, type Resolution } from '../domain/types';
import { useLayout } from '../hooks/useLayout';
import { useListMotion } from '../motion/motion';
import { useApp } from '../state/store';

/** Line patterns, by the `color` index of the group. */
const MARKS = [
  'Blue, dotted',
  'Orange, dashed',
  'Violet, double',
  'Teal, four arcs',
  'Pink, dash-dot',
  'Yellow, two arcs',
];
const SWATCH = { code: '', x: 0, y: 0, w: 1, h: 1 };

export function GroupsView() {
  const config = useApp((s) => s.config);
  const mutate = useApp((s) => s.mutate);
  const announce = useApp((s) => s.announce);
  const layout = useLayout();
  const list = useListMotion<HTMLUListElement>();
  const profile = activeProfile(config);

  const [selectedId, setSelectedId] = useState(profile.groups[0]?.id ?? null);
  /** A new group lives here until it has enough keys to be valid. */
  const [draft, setDraft] = useState<KeyGroup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = profile.groups.find((g) => g.id === selectedId) ?? profile.groups[0] ?? null;
  const group = draft ?? saved;

  const update = (label: string, change: Partial<KeyGroup>) => {
    if (!group) return false;
    if (draft) {
      setDraft({ ...draft, ...change });
      setError(null);
      return true;
    }
    const result = mutate(label, (c) =>
      withActiveProfile(c, (p) => ({
        ...p,
        groups: p.groups.map((g) => (g.id === group.id ? { ...g, ...change } : g)),
      })),
    );
    setError(result.ok ? null : (result.errors[0]?.message ?? null));
    return result.ok;
  };

  const toggleKey = (code: KeyCode) => {
    if (!group) return setError('Create a group first, then choose its keys.');
    const name = keyName(code, layout);
    const other = profile.groups.find((g) => g.id !== group.id && g.keys.includes(code));
    if (other) return setError(`${name} is already in group ${other.name}.`);
    const has = group.keys.includes(code);
    if (has && !draft && group.keys.length <= LIMITS.groupKeysMin)
      return setError('A group needs at least 2 keys. Add another key before removing this one.');
    if (!has && group.keys.length >= LIMITS.groupKeysMax)
      return setError(`A group can have at most ${LIMITS.groupKeysMax} keys.`);
    const keys = has ? group.keys.filter((k) => k !== code) : [...group.keys, code];
    const ok = update(has ? `Remove ${name} from ${group.name}` : `Add ${name} to ${group.name}`, {
      keys,
    });
    if (ok && draft) announce(`${name} ${has ? 'removed' : 'added'}, ${keys.length} keys`);
  };

  const start = () => {
    setError(null);
    setDraft({
      id: newId('g'),
      name: uniqueName(
        'New group',
        profile.groups.map((g) => g.name),
      ),
      keys: [],
      resolution: 'lastInput',
      color: profile.groups.length % MARKS.length,
    });
    announce('New group. Choose at least 2 keys on the board.');
  };

  const create = () => {
    if (!draft) return;
    const result = mutate(`Create group ${draft.name}`, (c) =>
      withActiveProfile(c, (p) => ({ ...p, groups: [...p.groups, draft] })),
    );
    if (!result.ok) return setError(result.errors[0]?.message ?? null);
    setSelectedId(draft.id);
    setDraft(null);
    setError(null);
  };

  const remove = (g: KeyGroup) => {
    mutate(`Delete group ${g.name}`, (c) =>
      withActiveProfile(c, (p) => ({ ...p, groups: p.groups.filter((x) => x.id !== g.id) })),
    );
    setError(null);
    document.getElementById('new-group')?.focus();
  };

  const marks: Partial<Record<KeyCode, KeyMark>> = {};
  for (const k of group?.keys ?? []) marks[k] = 'member';

  return (
    <div className="view">
      <Keyboard
        layout={layout}
        profile={profile}
        label={group ? `Keyboard, choose keys for ${group.name}` : 'Keyboard'}
        hint="Use the arrow keys to move between keys and Enter to add or remove one."
        marks={marks}
        markColor={group?.color}
        markNumber={draft ? profile.groups.length + 1 : undefined}
        onPick={toggleKey}
      />

      <div className="lower">
        {group ? (
          <section
            key={group.id}
            className="form"
            aria-label={draft ? 'New group' : `Group ${group.name}`}
          >
            <NameField
              key={group.id}
              label="Name"
              value={group.name}
              onCommit={(name) => update(`Rename group to ${name}`, { name })}
            />
            <div className="field">
              <span className="field-label">Keys</span>
              <div className="chips">
                {group.keys.length === 0 && (
                  <span className="muted">Choose at least 2 keys on the board.</span>
                )}
                {group.keys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="chip"
                    aria-label={`Remove ${keyName(k, layout)}`}
                    onClick={() => toggleKey(k)}
                  >
                    {keyName(k, layout)}
                    <X size={12} aria-hidden />
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="field-label">Winner</span>
              <div>
                <Segmented<Resolution>
                  legend="Resolution when several keys are held"
                  value={group.resolution}
                  options={(Object.keys(RESOLUTIONS) as Resolution[]).map((value) => ({
                    value,
                    label: RESOLUTIONS[value].label,
                  }))}
                  onChange={(resolution) =>
                    update(`Use ${RESOLUTIONS[resolution].label.toLowerCase()} for ${group.name}`, {
                      resolution,
                    })
                  }
                />
                <p className="hint">{RESOLUTIONS[group.resolution].hint}</p>
              </div>
            </div>
            <div className="field">
              <span className="field-label">Mark</span>
              <fieldset className="swatches">
                <legend className="sr-only">Mark</legend>
                {MARKS.map((label, color) => (
                  <label key={label} title={label}>
                    <input
                      type="radio"
                      name="group-color"
                      aria-label={label}
                      checked={group.color === color}
                      onChange={() =>
                        update(`Mark ${group.name} ${label.toLowerCase()}`, { color })
                      }
                    />
                    <svg viewBox="0 0 1 1" aria-hidden>
                      <GroupRing shape={SWATCH} color={color} />
                      <circle className="swatch-dot" cx=".5" cy=".5" r=".16" />
                    </svg>
                  </label>
                ))}
              </fieldset>
            </div>
          </section>
        ) : (
          <Empty title="No groups in this profile">
            Group opposing keys, such as left and right, to see in the test bench which one wins.
          </Empty>
        )}

        <section className="groups-side" aria-label="Groups">
          <div className="groups-tools">
            {draft ? (
              <>
                <Button
                  variant="primary"
                  disabled={draft.keys.length < LIMITS.groupKeysMin}
                  onClick={create}
                >
                  Create group
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDraft(null);
                    setError(null);
                  }}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button
                  id="new-group"
                  icon={Plus}
                  disabled={profile.groups.length >= LIMITS.groups}
                  onClick={start}
                >
                  New group
                </Button>
                {saved && (
                  <IconButton icon={Trash2} label="Delete group" onClick={() => remove(saved)} />
                )}
              </>
            )}
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : (
              <p className="hint">
                <strong>Simulator only.</strong> Groups run in the Test bench and are never applied
                to live input.
              </p>
            )}
          </div>
          <ul ref={list} className="rows select-list" aria-label="Groups">
            {profile.groups.map((g, i) => (
              <li key={g.id} data-flip={g.id}>
                <button
                  type="button"
                  aria-pressed={!draft && g.id === saved?.id}
                  onClick={() => {
                    setSelectedId(g.id);
                    setDraft(null);
                    setError(null);
                  }}
                >
                  <svg className="row-mark" viewBox="0 0 1 1" aria-hidden>
                    <GroupRing shape={SWATCH} color={g.color} />
                    <text x=".5" y=".62" textAnchor="middle" fontSize=".34">
                      {i + 1}
                    </text>
                  </svg>
                  <span className="grow">{g.name}</span>
                  <span className="row-keys">
                    {g.keys.map((k) => keyName(k, layout)).join('  ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
