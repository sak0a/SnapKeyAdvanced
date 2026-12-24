import { useApp } from '../state/store';

/**
 * While the engine runs, shows which application is in front and which rule applies to it, so
 * the user can watch app rules switch automatically. Renders nothing when stopped.
 */
export function ForegroundNotice() {
  const engine = useApp((s) => s.engine);
  const profiles = useApp((s) => s.config.profiles);
  if (!engine || engine.state !== 'running') return null;

  const exe = engine.foregroundExe;
  const applied = engine.appliedRule;
  const profileName = (id: string | null) => profiles.find((p) => p.id === id)?.name ?? id ?? '';

  let detail: string;
  if (!exe) detail = 'Switch to an app to see which rule applies.';
  else if (applied.kind === 'blocked') detail = 'SnapKey is off here (blocked by a rule).';
  else if (applied.kind === 'profile')
    detail = `running profile ${profileName(applied.profileId)}${
      applied.groupsLive ? ', key groups live' : ''
    }`;
  else detail = `your active profile ${profileName(applied.profileId)}, remaps only`;

  return (
    <p className="front-app" role="status" data-kind={applied.kind}>
      <span className="front-app-dot" aria-hidden />
      <span>
        {exe ? (
          <>
            Front app: <code>{exe}</code> — {detail}
          </>
        ) : (
          <>Remapping is on. {detail}</>
        )}
      </span>
    </p>
  );
}
