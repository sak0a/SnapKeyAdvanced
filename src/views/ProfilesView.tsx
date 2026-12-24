import {
  ClipboardPaste,
  Copy,
  Download,
  FolderInput,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../backend/types';
import { ConfirmDialog } from '../components/Dialog';
import { ImportDialog } from '../components/ImportDialog';
import { MiniBoard } from '../components/MiniBoard';
import { Button, IconButton, NameField } from '../components/ui';
import { newId, uniqueName, withoutProfile } from '../domain/config';
import { LIMITS, type ImportResult, type Profile } from '../domain/types';
import { useExportConfig } from '../hooks/useExportConfig';
import { useLayout } from '../hooks/useLayout';
import { useListMotion } from '../motion/motion';
import { useApp } from '../state/store';

type Open =
  | { kind: 'import'; result: ImportResult | null }
  | { kind: 'delete'; profile: Profile }
  | { kind: 'reset' }
  | null;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function ProfilesView() {
  const config = useApp((s) => s.config);
  const backend = useApp((s) => s.backend);
  const mutate = useApp((s) => s.mutate);
  const setProblem = useApp((s) => s.setProblem);
  const reset = useApp((s) => s.resetConfig);
  const exportConfig = useExportConfig();
  const layout = useLayout();
  const list = useListMotion<HTMLUListElement>();
  const [open, setOpen] = useState<Open>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const { profiles } = config;
  const names = profiles.map((p) => p.name);
  const full = profiles.length >= LIMITS.profiles;

  const add = (profile: Profile, label: string) =>
    mutate(label, (c) => ({ ...c, profiles: [...c.profiles, profile] }));

  const create = () => {
    const name = uniqueName('New profile', names);
    const id = newId('p');
    if (add({ id, name, bindings: [], groups: [] }, `Create ${name}`).ok) setRenaming(id);
  };

  const duplicate = (p: Profile) => {
    const name = uniqueName(`${p.name.slice(0, 35)} copy`, names);
    add({ ...structuredClone(p), id: newId('p'), name }, `Duplicate ${p.name}`);
  };

  const remove = (p: Profile) => mutate(`Delete ${p.name}`, (c) => withoutProfile(c, p.id));

  const importFile = async () => {
    try {
      const result = await backend.importConfigFromFile(layout.family);
      if (result) setOpen({ kind: 'import', result });
    } catch (e) {
      setProblem(`Import failed. ${errorMessage(e)}`);
    }
  };

  return (
    <div className="view">
      <section aria-labelledby="profiles-title">
        <div className="section-head">
          <h2 id="profiles-title">Your profiles</h2>
          <Button icon={Plus} disabled={full} onClick={create}>
            New profile
          </Button>
        </div>
        <ul ref={list} className="profile-list">
          {profiles.map((p) => {
            const active = p.id === config.activeProfileId;
            return (
              <li key={p.id} className="profile" data-flip={p.id} data-active={active || undefined}>
                <MiniBoard profile={p} layout={layout} />
                {renaming === p.id ? (
                  <div
                    className="profile-rename"
                    onBlur={() => setRenaming(null)}
                    onKeyDown={(e) => {
                      if (e.code !== 'Enter' && e.code !== 'Escape') return;
                      // Otherwise Enter would also click the button that gets focus.
                      e.preventDefault();
                      // Leaving the field ends renaming (see onBlur).
                      document.getElementById(`rename-${p.id}`)?.focus();
                    }}
                  >
                    <NameField
                      label="Profile name"
                      value={p.name}
                      autoFocus
                      onCommit={(name) =>
                        mutate(`Rename profile to ${name}`, (c) => ({
                          ...c,
                          profiles: c.profiles.map((x) => (x.id === p.id ? { ...x, name } : x)),
                        })).ok
                      }
                    />
                  </div>
                ) : (
                  <label className="profile-pick">
                    <input
                      type="radio"
                      name="active-profile"
                      checked={active}
                      onChange={() =>
                        mutate(`Switch to profile ${p.name}`, (c) => ({
                          ...c,
                          activeProfileId: p.id,
                        }))
                      }
                    />
                    <span className="profile-name">{p.name}</span>
                    {active && <span className="tag">Active</span>}
                  </label>
                )}
                <div className="profile-tools">
                  <span className="muted">
                    {plural(p.bindings.length, 'remap')}, {plural(p.groups.length, 'key group')}
                  </span>
                  <IconButton
                    id={`rename-${p.id}`}
                    icon={Pencil}
                    label={`Rename ${p.name}`}
                    onClick={() => setRenaming(p.id)}
                  />
                  <IconButton
                    icon={Copy}
                    label={`Duplicate ${p.name}`}
                    disabled={full}
                    onClick={() => duplicate(p)}
                  />
                  <IconButton
                    icon={Trash2}
                    label={
                      profiles.length === 1
                        ? 'The last profile cannot be deleted'
                        : `Delete ${p.name}`
                    }
                    disabled={profiles.length === 1}
                    onClick={() => setOpen({ kind: 'delete', profile: p })}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="block" aria-labelledby="transfer-title">
        <h2 id="transfer-title">Import and export</h2>
        <div className="block-body rows">
          <ActionRow
            title="Import a configuration"
            text="Replaces all profiles and settings. Files from version 3 are converted, and you can review everything first."
          >
            <Button icon={FolderInput} onClick={() => void importFile()}>
              Open file
            </Button>
            <Button icon={ClipboardPaste} onClick={() => setOpen({ kind: 'import', result: null })}>
              Paste JSON
            </Button>
          </ActionRow>
          <ActionRow
            title="Export the configuration"
            text="Saves all profiles and settings to a JSON file."
          >
            <Button icon={Download} onClick={() => void exportConfig()}>
              Export
            </Button>
          </ActionRow>
          <ActionRow
            title="Reset to defaults"
            text="Starts over with one default profile. The current file is backed up."
          >
            <Button variant="danger" icon={RotateCcw} onClick={() => setOpen({ kind: 'reset' })}>
              Reset
            </Button>
          </ActionRow>
        </div>
      </section>

      {open?.kind === 'import' && (
        <ImportDialog initial={open.result} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete ${open.profile.name}?`}
          confirmLabel="Delete profile"
          danger
          onClose={() => setOpen(null)}
          onConfirm={() => remove(open.profile)}
        >
          <p>
            This removes {plural(open.profile.bindings.length, 'remap')} and{' '}
            {plural(open.profile.groups.length, 'key group')}. You can undo it until you close the
            app.
          </p>
          {(() => {
            const rules = config.appRules.filter((r) => r.profileId === open.profile.id);
            return rules.length > 0 ? (
              <p>
                {plural(rules.length, 'app rule')} that {rules.length === 1 ? 'runs' : 'run'} this
                profile {rules.length === 1 ? 'is' : 'are'} removed too.
              </p>
            ) : null;
          })()}
        </ConfirmDialog>
      )}
      {open?.kind === 'reset' && (
        <ConfirmDialog
          title="Reset to defaults?"
          confirmLabel="Reset everything"
          danger
          onClose={() => setOpen(null)}
          onConfirm={() => void reset()}
        >
          <p>
            All {plural(profiles.length, 'profile')} and your settings are replaced by the defaults.
            The current file is backed up first.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function ActionRow(p: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="setting">
      <div>
        <h3>{p.title}</h3>
        <p>{p.text}</p>
      </div>
      <div className="row">{p.children}</div>
    </div>
  );
}
