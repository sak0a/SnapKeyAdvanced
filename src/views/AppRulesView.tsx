import { Ban, ChevronDown, ChevronUp, Plus, Trash2, UserRoundCog, X } from 'lucide-react';
import { useId, useState } from 'react';
import { ForegroundNotice } from '../components/ForegroundNotice';
import { Button, Empty, IconButton, Notice, Segmented, Switch } from '../components/ui';
import { APP_RULES_COPY, NO_GAME_CLAIMS } from '../copy';
import { newId } from '../domain/config';
import { LIMITS, type AppAction, type AppRule, type ProhibitionAdvisory } from '../domain/types';
import { useListMotion } from '../motion/motion';
import { useApp } from '../state/store';

/** A bare lowercase ".exe" file name, matching snapkey-core's `is_exe_name`. */
function exeIssue(value: string): string | null {
  const v = value.trim();
  if (v === '') return 'Enter the program file name.';
  if (
    [...v].length > LIMITS.exeChars ||
    v.toLowerCase() !== v ||
    !v.endsWith('.exe') ||
    v.length <= '.exe'.length ||
    /^\s/.test(v) ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\\/:*?"<>|]/.test(v)
  )
    return `Enter a lowercase name like game.exe: no folder, at most ${LIMITS.exeChars} characters.`;
  return null;
}

const ACTIONS: { value: AppAction; label: string }[] = [
  { value: 'profile', label: 'Run profile' },
  { value: 'block', label: 'Block' },
];

export function AppRulesView() {
  const config = useApp((s) => s.config);
  const mutate = useApp((s) => s.mutate);
  const advisories = useApp((s) => s.advisories);
  const list = useListMotion<HTMLOListElement>();
  const { appRules, profiles } = config;
  const full = appRules.length >= LIMITS.appRules;

  const advisoryFor = (exe: string): ProhibitionAdvisory | undefined =>
    advisories.find((a) => a.exe.toLowerCase() === exe.trim().toLowerCase());

  const update = (id: string, label: string, change: (r: AppRule) => AppRule) =>
    mutate(label, (c) => ({
      ...c,
      appRules: c.appRules.map((r) => (r.id === id ? change(r) : r)),
    }));

  const setAction = (rule: AppRule, action: AppAction): AppRule => {
    // A block rule carries no profile; a profile rule needs one.
    if (action === 'block')
      return {
        id: rule.id,
        exe: rule.exe,
        action,
        applyGroups: rule.applyGroups,
        enabled: rule.enabled,
      };
    return { ...rule, action, profileId: rule.profileId ?? config.activeProfileId };
  };

  const move = (index: number, by: -1 | 1) => {
    const next = index + by;
    const rule = appRules[index];
    if (next < 0 || next >= appRules.length || !rule) return;
    mutate(`Move rule for ${rule.exe} ${by < 0 ? 'up' : 'down'}`, (c) => {
      const rules = [...c.appRules];
      const [moved] = rules.splice(index, 1);
      if (moved) rules.splice(next, 0, moved);
      return { ...c, appRules: rules };
    });
  };

  const remove = (rule: AppRule) =>
    mutate(`Delete rule for ${rule.exe}`, (c) => ({
      ...c,
      appRules: c.appRules.filter((r) => r.id !== rule.id),
    }));

  return (
    <div className="view app-rules">
      <ForegroundNotice />
      <p className="muted app-rules-intro">{APP_RULES_COPY.noRule}</p>

      <section aria-labelledby="rules-title">
        <div className="section-head">
          <h2 id="rules-title">Your app rules</h2>
          <span className="count" aria-hidden>
            {appRules.length}
          </span>
        </div>

        {appRules.length === 0 ? (
          <Empty title="No app rules yet">
            Add an app below to block SnapKey there, or run a specific profile while that app is in
            front.
          </Empty>
        ) : (
          <ol ref={list} className="rows rule-list" aria-label="App rules">
            {appRules.map((rule, i) => {
              const advisory = advisoryFor(rule.exe);
              return (
                <li key={rule.id} data-flip={rule.id} data-disabled={!rule.enabled || undefined}>
                  <RuleRow
                    rule={rule}
                    profiles={profiles}
                    first={i === 0}
                    last={i === appRules.length - 1}
                    onEnabled={(enabled) =>
                      update(
                        rule.id,
                        `${enabled ? 'Enable' : 'Disable'} rule for ${rule.exe}`,
                        (r) => ({
                          ...r,
                          enabled,
                        }),
                      )
                    }
                    onAction={(action) =>
                      update(
                        rule.id,
                        `Set ${rule.exe} to ${action === 'block' ? 'block' : 'run a profile'}`,
                        (r) => setAction(r, action),
                      )
                    }
                    onProfile={(profileId) =>
                      update(
                        rule.id,
                        `Run ${profileName(profiles, profileId)} for ${rule.exe}`,
                        (r) => ({
                          ...r,
                          profileId,
                        }),
                      )
                    }
                    onGroups={(applyGroups) =>
                      update(
                        rule.id,
                        `${applyGroups ? 'Apply' : 'Stop applying'} key groups live in ${rule.exe}`,
                        (r) => ({ ...r, applyGroups }),
                      )
                    }
                    onUp={() => move(i, -1)}
                    onDown={() => move(i, 1)}
                    onDelete={() => remove(rule)}
                  />
                  {advisory && <AdvisoryNote advisory={advisory} />}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <AddRule
        disabled={full}
        profiles={profiles}
        defaultProfileId={config.activeProfileId}
        advisoryFor={advisoryFor}
        onAdd={(draft) =>
          mutate(`Add rule for ${draft.exe}`, (c) => ({ ...c, appRules: [...c.appRules, draft] }))
        }
      />

      <Notice>{NO_GAME_CLAIMS}</Notice>
    </div>
  );
}

function profileName(profiles: { id: string; name: string }[], id: string | null): string {
  return profiles.find((p) => p.id === id)?.name ?? id ?? '';
}

interface RowProps {
  rule: AppRule;
  profiles: { id: string; name: string }[];
  first: boolean;
  last: boolean;
  onEnabled: (enabled: boolean) => void;
  onAction: (action: AppAction) => void;
  onProfile: (profileId: string) => void;
  onGroups: (applyGroups: boolean) => void;
  onUp: () => void;
  onDown: () => void;
  onDelete: () => void;
}

function RuleRow(p: RowProps) {
  const { rule } = p;
  const groupsId = useId();
  return (
    <div className="rule">
      <div className="rule-head">
        <code className="rule-exe">{rule.exe}</code>
        {!rule.enabled && <span className="tag">Off</span>}
        <div className="rule-reorder" role="group" aria-label={`Order of ${rule.exe}`}>
          <IconButton
            icon={ChevronUp}
            label={`Move ${rule.exe} up`}
            disabled={p.first}
            onClick={p.onUp}
          />
          <IconButton
            icon={ChevronDown}
            label={`Move ${rule.exe} down`}
            disabled={p.last}
            onClick={p.onDown}
          />
        </div>
        <Switch
          checked={rule.enabled}
          onChange={p.onEnabled}
          label={`${rule.enabled ? 'Disable' : 'Enable'} the rule for ${rule.exe}`}
        />
        <IconButton icon={Trash2} label={`Delete the rule for ${rule.exe}`} onClick={p.onDelete} />
      </div>
      <div className="rule-body">
        <Segmented<AppAction>
          legend={`What SnapKey does in ${rule.exe}`}
          value={rule.action}
          options={ACTIONS.map((a) => ({
            ...a,
            icon: a.value === 'block' ? Ban : UserRoundCog,
          }))}
          onChange={p.onAction}
        />
        {rule.action === 'profile' && (
          <>
            <label className="rule-profile">
              <span className="sr-only">Profile for {rule.exe}</span>
              <select
                value={rule.profileId ?? ''}
                onChange={(e) => p.onProfile(e.target.value)}
                aria-label={`Profile for ${rule.exe}`}
              >
                {p.profiles.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="rule-groups">
              <Switch
                checked={rule.applyGroups}
                onChange={p.onGroups}
                labelledBy={`${groupsId}-label`}
                describedBy={`${groupsId}-hint`}
              />
              <span>
                <span id={`${groupsId}-label`} className="rule-groups-label">
                  Apply key groups live
                </span>
                <span id={`${groupsId}-hint`} className="hint">
                  {APP_RULES_COPY.applyGroups}
                </span>
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function AdvisoryNote({ advisory }: { advisory: ProhibitionAdvisory }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <Notice
      tone="warning"
      action={<IconButton icon={X} label="Dismiss this note" onClick={() => setDismissed(true)} />}
    >
      <strong>{advisory.title}:</strong> {advisory.reason} You can still create and enable this
      rule.
    </Notice>
  );
}

interface AddProps {
  disabled: boolean;
  profiles: { id: string; name: string }[];
  defaultProfileId: string;
  advisoryFor: (exe: string) => ProhibitionAdvisory | undefined;
  onAdd: (rule: AppRule) => { ok: boolean; errors?: { message: string }[] };
}

function AddRule(p: AddProps) {
  const [exe, setExe] = useState('');
  const [action, setAction] = useState<AppAction>('profile');
  const [profileId, setProfileId] = useState(p.defaultProfileId);
  const [applyGroups, setApplyGroups] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exeId = useId();

  const issue = exe.trim() === '' ? null : exeIssue(exe);
  const advisory = p.advisoryFor(exe);

  const add = () => {
    const problem = exeIssue(exe);
    if (problem) return setError(problem);
    const draft: AppRule = {
      id: newId('rule'),
      exe: exe.trim().toLowerCase(),
      action,
      applyGroups: action === 'profile' ? applyGroups : false,
      enabled: true,
      ...(action === 'profile' ? { profileId } : {}),
    };
    const result = p.onAdd(draft);
    if (!result.ok) return setError(result.errors?.[0]?.message ?? 'The rule could not be added.');
    setExe('');
    setApplyGroups(false);
    setError(null);
  };

  return (
    <section className="block add-rule" aria-labelledby="add-rule-title">
      <h2 id="add-rule-title">Add an app rule</h2>
      <div className="block-body">
        <div className="rule-field">
          <label className="field-label" htmlFor={exeId}>
            Program file name
          </label>
          <div>
            <input
              id={exeId}
              className="input"
              placeholder="game.exe"
              value={exe}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={issue !== null}
              aria-describedby={issue ? `${exeId}-error` : undefined}
              onChange={(e) => {
                setExe(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.code === 'Enter' || e.code === 'NumpadEnter') add();
              }}
            />
            {(issue ?? error) && (
              <p id={`${exeId}-error`} className="field-error" role="alert">
                {issue ?? error}
              </p>
            )}
            <p className="hint">
              The name of the app’s program file, as Windows shows it in Task Manager.
            </p>
          </div>
        </div>

        <div className="rule-field">
          <span className="field-label">Action</span>
          <div className="add-rule-action">
            <Segmented<AppAction>
              legend="What SnapKey does in this app"
              value={action}
              options={ACTIONS.map((a) => ({
                ...a,
                icon: a.value === 'block' ? Ban : UserRoundCog,
              }))}
              onChange={setAction}
            />
            {action === 'profile' && (
              <>
                <select
                  value={profileId}
                  onChange={(e) => setProfileId(e.target.value)}
                  aria-label="Profile to run"
                >
                  {p.profiles.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name}
                    </option>
                  ))}
                </select>
                <label className="add-rule-groups">
                  <Switch
                    checked={applyGroups}
                    onChange={setApplyGroups}
                    label="Apply key groups live"
                  />
                  <span>Apply key groups live</span>
                </label>
              </>
            )}
          </div>
        </div>

        {advisory && (
          <Notice tone="warning">
            <strong>{advisory.title}:</strong> {advisory.reason} You can still add this rule.
          </Notice>
        )}

        <div className="row">
          <Button
            variant="primary"
            icon={Plus}
            disabled={p.disabled || issue !== null || exe.trim() === ''}
            onClick={add}
          >
            Add rule
          </Button>
          {p.disabled && <span className="muted">The maximum number of app rules is reached.</span>}
        </div>
      </div>
    </section>
  );
}
