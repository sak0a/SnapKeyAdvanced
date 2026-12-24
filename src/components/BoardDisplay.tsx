import { keyName, type BoardLayout } from '../domain/keyboard';
import type { KeyCode, Profile } from '../domain/types';
import type { LiveKeys } from './Keyboard';

interface Props {
  layout: BoardLayout;
  profile: Profile;
  /** Key under the pointer or with focus. */
  code: KeyCode | null;
  /** Set while dragging: the key under the pointer, or null over nothing. */
  dropTarget: KeyCode | null | undefined;
  live: LiveKeys | undefined;
}

const ORIGINS = { manual: 'set by you', detected: 'detected', fallback: 'default' };

/** The small screen above the number pad: details of one key, or the layout when idle. */
export function BoardDisplay({ layout, profile, code, dropTarget, live }: Props) {
  const name = (k: KeyCode) => keyName(k, layout);
  let top: string;
  let main: string;
  let side = '';

  if (code && dropTarget !== undefined) {
    top = 'New binding';
    main = `${name(code)} → ${dropTarget ? name(dropTarget) : '…'}`;
  } else if (live && live.held.length > 0) {
    top = 'Output';
    main = live.output.map(name).join(' + ') || 'none';
  } else if (code) {
    const binding =
      profile.bindings.find((b) => b.from === code && b.enabled) ??
      profile.bindings.find((b) => b.from === code);
    const group = profile.groups.find((g) => g.keys.includes(code));
    top = code;
    side = group?.name ?? '';
    main = binding
      ? `${name(code)} → ${name(binding.to)}${binding.enabled ? '' : ' (off)'}`
      : `${name(code)} · not bound`;
  } else {
    top = `${layout.name} · ${ORIGINS[layout.origin]}`;
    main = layout.iso ? 'ISO, 105 keys' : 'ANSI, 104 keys';
  }

  return (
    <div className="oled" data-testid="board-display">
      <span className="oled-top">
        <span>{top}</span>
        {side && <span className="oled-side">{side}</span>}
      </span>
      <span className="oled-main">{main}</span>
    </div>
  );
}
