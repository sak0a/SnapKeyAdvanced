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

/** Two lines of text above the number pad: details of one key, or the layout when idle. */
export function BoardDisplay({ layout, profile, code, dropTarget, live }: Props) {
  const name = (k: KeyCode) => keyName(k, layout);
  let top: string;
  let main: string;
  let side = '';

  if (code && dropTarget !== undefined) {
    top = 'New remap';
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
    side = group?.name ?? (binding ? '' : 'not remapped');
    main = binding
      ? `${name(code)} → ${name(binding.to)}${binding.enabled ? '' : ' (off)'}`
      : name(code);
  } else {
    top = `${layout.name} · ${ORIGINS[layout.origin]}`;
    main = layout.iso ? 'ISO, 105 keys' : 'ANSI, 104 keys';
  }

  return (
    <div className="readout" data-testid="board-display">
      <span className="readout-main">{main}</span>
      <span className="readout-top">
        {top}
        {side && ` · ${side}`}
      </span>
    </div>
  );
}
