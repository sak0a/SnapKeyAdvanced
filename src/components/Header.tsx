import { Check, CircleAlert, LoaderCircle, Redo2, Search, Undo2 } from 'lucide-react';
import { activeProfile } from '../domain/config';
import { useApp } from '../state/store';
import { VIEWS, type ViewInfo } from '../views/registry';
import { ToastHost } from './ToastHost';
import { IconButton } from './ui';

/** Title of the view, the latest change and what belongs to every view. */
export function Header() {
  const view = useApp((s) => s.view);
  const setPaletteOpen = useApp((s) => s.setPaletteOpen);
  const count = useApp((s) => {
    const profile = activeProfile(s.config);
    if (view === 'bindings') return profile.bindings.length;
    if (view === 'groups') return profile.groups.length;
    return view === 'profiles' ? s.config.profiles.length : null;
  });
  const info = VIEWS.find((v) => v.id === view) ?? (VIEWS[0] as ViewInfo);
  return (
    <header className="head">
      <div className="head-title" key={view}>
        <h1 id="view-title">{info.label}</h1>
        {count !== null && (
          <span className="head-count" aria-hidden>
            {count}
          </span>
        )}
      </div>
      <ToastHost />
      <ProfileAndHistory />
      <IconButton
        icon={Search}
        label="Search commands"
        keys="Ctrl+K"
        aria-haspopup="dialog"
        onClick={() => setPaletteOpen(true)}
      />
    </header>
  );
}

function ProfileAndHistory() {
  const profiles = useApp((s) => s.config.profiles);
  const activeId = useApp((s) => s.config.activeProfileId);
  const mutate = useApp((s) => s.mutate);
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  const undoLabel = useApp((s) => s.past.at(-1)?.label);
  const redoLabel = useApp((s) => s.future.at(-1)?.label);

  return (
    <div className="toolbar" role="group" aria-label="Profile and history">
      <select
        className="profile-select"
        aria-label="Profile"
        data-tip="Active profile"
        value={activeId}
        onChange={(e) => {
          const next = profiles.find((p) => p.id === e.target.value);
          if (next)
            mutate(`Switch to profile ${next.name}`, (c) => ({ ...c, activeProfileId: next.id }));
        }}
      >
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <IconButton
        icon={Undo2}
        label="Undo"
        tip={undoLabel ? `Undo: ${undoLabel}` : 'Nothing to undo'}
        keys="Ctrl+Z"
        aria-disabled={!undoLabel}
        onClick={undo}
      />
      <IconButton
        icon={Redo2}
        label="Redo"
        tip={redoLabel ? `Redo: ${redoLabel}` : 'Nothing to redo'}
        keys="Ctrl+Y"
        aria-disabled={!redoLabel}
        onClick={redo}
      />
      <SaveState />
    </div>
  );
}

const SAVE = {
  saved: { icon: Check, text: 'Saved', tip: 'All changes are saved' },
  pending: { icon: LoaderCircle, text: 'Saving', tip: 'Saving your changes' },
  error: { icon: CircleAlert, text: 'Not saved', tip: 'Your changes are not saved' },
};

function SaveState() {
  const state = useApp((s) => s.saveState);
  const { icon: Icon, text, tip } = SAVE[state];
  return (
    <span className="save-state" data-state={state} data-tip={tip}>
      <Icon key={state} size={14} aria-hidden />
      <span className={state === 'error' ? undefined : 'sr-only'}>{text}</span>
    </span>
  );
}
