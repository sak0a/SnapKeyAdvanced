import { isSupportedCode } from './keyboard';
import { LIMITS, type ValidationError } from './types';

/**
 * UI preflight of the contract's validation rules, so editors can show inline messages
 * without an IPC round trip. The Rust core stays authoritative: every `save_config` is
 * validated there again and its errors are surfaced as well.
 */
export function validateConfig(input: unknown): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (path: string, code: string, message: string) => errors.push({ path, code, message });

  const object = (
    v: unknown,
    path: string,
    fields: string[],
    optional: string[] = [],
  ): Record<string, unknown> | null => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      add(path, 'invalid_value', 'Expected an object.');
      return null;
    }
    const o = v as Record<string, unknown>;
    for (const f of fields)
      if (!(f in o)) add(`${path}/${f}`, 'missing_field', `"${f}" is missing.`);
    const allowed = [...fields, ...optional];
    for (const f of Object.keys(o))
      if (!allowed.includes(f)) add(`${path}/${f}`, 'unknown_field', `Unknown field "${f}".`);
    return o;
  };
  const list = (
    v: unknown,
    path: string,
    min: number,
    max: number,
    what: string,
    codes: [string, string],
  ): unknown[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      add(path, 'invalid_value', 'Expected a list.');
      return [];
    }
    if (v.length < min) add(path, codes[0], `At least ${min} ${what} required.`);
    if (v.length > max) add(path, codes[1], `At most ${max} ${what} allowed.`);
    return v;
  };
  const oneOf = (v: unknown, path: string, options: unknown[]) => {
    if (v !== undefined && !options.includes(v))
      add(path, 'invalid_value', `Expected one of: ${options.join(', ')}.`);
  };
  const bool = (v: unknown, path: string) => {
    if (v !== undefined && typeof v !== 'boolean')
      add(path, 'invalid_value', 'Expected true or false.');
  };
  const name = (v: unknown, path: string) => {
    if (v === undefined) return;
    if (typeof v !== 'string') add(path, 'invalid_value', 'Expected text.');
    else if (v.trim() === '') add(path, 'invalid_name', 'Enter a name.');
    else if (v !== v.trim()) add(path, 'invalid_name', 'Remove spaces around the name.');
    else if ([...v].length > LIMITS.name)
      add(path, 'invalid_name', `Names can be at most ${LIMITS.name} characters.`);
  };
  const PROFILE_ID = /^[a-z0-9-]{1,40}$/;
  const ITEM_ID = /^.{1,64}$/su;
  const id = (v: unknown, path: string, seen: Set<unknown>, pattern: RegExp) => {
    if (v === undefined) return;
    if (typeof v !== 'string' || !pattern.test(v))
      add(path, 'invalid_id', 'The id is empty, too long or has unsupported characters.');
    else if (seen.has(v)) add(path, 'duplicate_id', `The id "${v}" is used twice.`);
    seen.add(v);
  };
  const key = (v: unknown, path: string) => {
    if (v !== undefined && (typeof v !== 'string' || !isSupportedCode(v)))
      add(path, 'unknown_key', `Unknown key code "${String(v)}".`);
  };
  // A bare, lowercase ".exe" file name Windows allows: no path, no leading space, no control
  // characters and none of \ / : * ? " < > |.
  const isExeName = (v: string) =>
    [...v].length <= LIMITS.exeChars &&
    v.toLowerCase() === v &&
    v.endsWith('.exe') &&
    v.length > '.exe'.length &&
    !/^\s/.test(v) &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\\/:*?"<>|]/.test(v);
  const exe = (v: unknown, path: string) => {
    if (v === undefined) return;
    if (typeof v !== 'string' || !isExeName(v))
      add(
        path,
        'invalid_exe',
        `Enter a lowercase program file name like "game.exe", with no folder and at most ${LIMITS.exeChars} characters.`,
      );
  };

  const root = object(
    input,
    '',
    ['schemaVersion', 'activeProfileId', 'settings', 'profiles'],
    ['appRules'],
  );
  if (!root) return errors;
  if (root.schemaVersion !== undefined && root.schemaVersion !== 4)
    add('/schemaVersion', 'unsupported_schema_version', 'Only schema version 4 is supported.');

  if (root.settings !== undefined) {
    const s = object(root.settings, '/settings', [
      'theme',
      'layout',
      'closeToTray',
      'startMinimized',
      'reducedMotion',
      'diagnosticsEnabled',
    ]);
    if (s) {
      oneOf(s.theme, '/settings/theme', ['system', 'dark', 'light']);
      oneOf(s.layout, '/settings/layout', ['auto', 'qwerty', 'qwertz', 'azerty']);
      oneOf(s.reducedMotion, '/settings/reducedMotion', ['system', 'on', 'off']);
      for (const f of ['closeToTray', 'startMinimized', 'diagnosticsEnabled'])
        bool(s[f], `/settings/${f}`);
    }
  }

  const profileIds = new Set<unknown>();
  list(root.profiles, '/profiles', 1, LIMITS.profiles, 'profiles', [
    'no_profiles',
    'too_many_profiles',
  ]).forEach((rawProfile, pi) => {
    const pp = `/profiles/${pi}`;
    const p = object(rawProfile, pp, ['id', 'name', 'bindings', 'groups']);
    if (!p) return;
    id(p.id, `${pp}/id`, profileIds, PROFILE_ID);
    name(p.name, `${pp}/name`);

    const bindingIds = new Set<unknown>();
    const enabledFrom = new Set<unknown>();
    list(p.bindings, `${pp}/bindings`, 0, LIMITS.bindings, 'bindings', [
      '',
      'too_many_bindings',
    ]).forEach((raw, bi) => {
      const bp = `${pp}/bindings/${bi}`;
      const b = object(raw, bp, ['id', 'from', 'to', 'enabled']);
      if (!b) return;
      id(b.id, `${bp}/id`, bindingIds, ITEM_ID);
      key(b.from, `${bp}/from`);
      key(b.to, `${bp}/to`);
      bool(b.enabled, `${bp}/enabled`);
      if (b.from !== undefined && b.from === b.to)
        add(`${bp}/to`, 'self_binding', 'A key cannot act as itself.');
      if (b.enabled === true) {
        if (enabledFrom.has(b.from))
          add(`${bp}/from`, 'duplicate_binding', 'This key already has a remap that is on.');
        enabledFrom.add(b.from);
      }
    });

    const groupIds = new Set<unknown>();
    const grouped = new Set<unknown>();
    list(p.groups, `${pp}/groups`, 0, LIMITS.groups, 'groups', ['', 'too_many_groups']).forEach(
      (raw, gi) => {
        const gp = `${pp}/groups/${gi}`;
        const g = object(raw, gp, ['id', 'name', 'keys', 'resolution', 'color']);
        if (!g) return;
        id(g.id, `${gp}/id`, groupIds, ITEM_ID);
        name(g.name, `${gp}/name`);
        oneOf(g.resolution, `${gp}/resolution`, ['lastInput', 'firstInput', 'neutral']);
        if (g.color !== undefined && ![0, 1, 2, 3, 4, 5].includes(g.color as number))
          add(`${gp}/color`, 'invalid_color', 'Color must be between 0 and 5.');
        const own = new Set<unknown>();
        list(g.keys, `${gp}/keys`, LIMITS.groupKeysMin, LIMITS.groupKeysMax, 'keys', [
          'too_few_group_keys',
          'too_many_group_keys',
        ]).forEach((k, ki) => {
          const kp = `${gp}/keys/${ki}`;
          key(k, kp);
          if (own.has(k)) add(kp, 'duplicate_group_key', 'This key is listed twice in the group.');
          else if (grouped.has(k))
            add(kp, 'key_in_multiple_groups', 'This key is already in another group.');
          own.add(k);
          grouped.add(k);
        });
      },
    );
  });

  if (root.activeProfileId !== undefined && !profileIds.has(root.activeProfileId))
    add('/activeProfileId', 'active_profile_not_found', 'The active profile does not exist.');

  // App rules mirror the core's checks and codes so editors can show inline messages.
  const ruleIds = new Set<unknown>();
  const enabledExes = new Set<unknown>();
  list(root.appRules, '/appRules', 0, LIMITS.appRules, 'app rules', [
    '',
    'too_many_app_rules',
  ]).forEach((raw, ri) => {
    const rp = `/appRules/${ri}`;
    const r = object(raw, rp, ['id', 'exe', 'action', 'applyGroups', 'enabled'], ['profileId']);
    if (!r) return;
    id(r.id, `${rp}/id`, ruleIds, ITEM_ID);
    exe(r.exe, `${rp}/exe`);
    if (r.enabled === true && typeof r.exe === 'string') {
      if (enabledExes.has(r.exe))
        add(`${rp}/exe`, 'duplicate_exe', `"${r.exe}" already has a rule that is on.`);
      enabledExes.add(r.exe);
    }
    oneOf(r.action, `${rp}/action`, ['block', 'profile']);
    bool(r.applyGroups, `${rp}/applyGroups`);
    bool(r.enabled, `${rp}/enabled`);
    if (r.action === 'profile') {
      if (r.profileId === undefined)
        add(`${rp}/profileId`, 'profile_required', 'Choose a profile for this rule.');
      else if (!profileIds.has(r.profileId))
        add(`${rp}/profileId`, 'profile_not_found', 'The chosen profile does not exist.');
    } else if (r.action === 'block' && r.profileId !== undefined) {
      add(`${rp}/profileId`, 'profile_not_allowed', 'A block rule cannot name a profile.');
    }
  });
  return errors;
}
