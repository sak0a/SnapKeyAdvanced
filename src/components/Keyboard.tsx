import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { groupOf } from '../domain/config';
import {
  boardFor,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  keyName,
  legendFor,
  neighbour,
  rowEdge,
  shortName,
  type Direction,
  type KeyShape,
} from '../domain/keyboard';
import type { KeyCode, Layout, Profile } from '../domain/types';

/** Editor emphasis: which role a key plays in the thing being edited. */
export type KeyMark = 'from' | 'to' | 'member';

export interface LiveKeys {
  held: KeyCode[];
  latched: KeyCode[];
  output: KeyCode[];
  suppressed: KeyCode[];
}

interface Props {
  layout: Layout;
  profile: Profile;
  label: string;
  /** Usage hint read out with the board. */
  hint: string;
  marks?: Partial<Record<KeyCode, KeyMark>>;
  live?: LiveKeys;
  /** Editing: a key was chosen by click, Enter or Space. */
  onPick?: (code: KeyCode) => void;
  /** Test bench: a key goes down / up while the pointer or Enter/Space is held. */
  onPress?: (code: KeyCode) => void;
  onRelease?: (code: KeyCode) => void;
  onLatch?: (code: KeyCode) => void;
}

const ARROWS: Record<string, Direction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

export function Keyboard({
  layout,
  profile,
  label,
  hint,
  marks,
  live,
  onPick,
  onPress,
  onRelease,
  onLatch,
}: Props) {
  const board = useMemo(() => boardFor(layout), [layout]);
  const root = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<KeyCode>('Escape');
  // The remembered key may not exist after switching between ANSI and ISO.
  const tabStop = board.some((k) => k.code === current) ? current : 'Escape';

  const onKeyDown = (event: KeyboardEvent) => {
    const code = (event.target as HTMLElement).dataset.code;
    if (!code || event.ctrlKey || event.altKey || event.metaKey) return;
    let next: KeyCode;
    const dir = ARROWS[event.code];
    if (dir) next = neighbour(board, code, dir);
    else if (event.code === 'Home') next = rowEdge(board, code, 'start');
    else if (event.code === 'End') next = rowEdge(board, code, 'end');
    else return;
    event.preventDefault();
    root.current?.querySelector<HTMLElement>(`[data-code="${next}"]`)?.focus();
  };

  return (
    <div className="board" data-testid="board">
      <div
        ref={root}
        className="board-keys"
        role="application"
        aria-label={label}
        aria-roledescription="keyboard"
        aria-description={hint}
        style={{ '--cols': BOARD_WIDTH, '--rows': BOARD_HEIGHT } as CSSProperties}
        onKeyDown={onKeyDown}
      >
        {board.map((shape) => {
          const bindings = profile.bindings.filter((b) => b.from === shape.code);
          const binding = bindings.find((b) => b.enabled) ?? bindings[0];
          const membership = groupOf(profile.groups, shape.code);
          return (
            <Key
              key={shape.code}
              shape={shape}
              layout={layout}
              target={binding?.to}
              targetOff={binding ? !binding.enabled : false}
              groupName={membership?.group.name}
              groupNumber={membership?.n}
              groupColor={membership?.group.color}
              mark={marks?.[shape.code]}
              held={live?.held.includes(shape.code) ?? false}
              latched={live?.latched.includes(shape.code) ?? false}
              output={live?.output.includes(shape.code) ?? false}
              suppressed={live?.suppressed.includes(shape.code) ?? false}
              tabStop={shape.code === tabStop}
              onFocus={setCurrent}
              onPick={onPick}
              onPress={onPress}
              onRelease={onRelease}
              onLatch={onLatch}
            />
          );
        })}
      </div>
    </div>
  );
}

interface KeyProps {
  shape: KeyShape;
  layout: Layout;
  target: KeyCode | undefined;
  targetOff: boolean;
  groupName: string | undefined;
  groupNumber: number | undefined;
  groupColor: number | undefined;
  mark: KeyMark | undefined;
  held: boolean;
  latched: boolean;
  output: boolean;
  suppressed: boolean;
  tabStop: boolean;
  onFocus: (code: KeyCode) => void;
  onPick: ((code: KeyCode) => void) | undefined;
  onPress: ((code: KeyCode) => void) | undefined;
  onRelease: ((code: KeyCode) => void) | undefined;
  onLatch: ((code: KeyCode) => void) | undefined;
}

const Key = memo(function Key(p: KeyProps) {
  const { shape, layout, onPick, onPress, onRelease, onLatch } = p;
  const { code } = shape;
  const legend = legendFor(code, layout);
  const simulated = onPress !== undefined;
  const down = useRef(false);

  const release = useCallback(() => {
    if (!down.current) return;
    down.current = false;
    onRelease?.(code);
  }, [code, onRelease]);

  const press = (latch: boolean) => {
    if (latch || p.latched) return onLatch?.(code);
    down.current = true;
    onPress?.(code);
  };

  const label = [
    `${keyName(code, layout)} key`,
    p.target && `mapped to ${keyName(p.target, layout)}${p.targetOff ? ' (off)' : ''}`,
    p.groupName && `in group ${p.groupName}`,
    p.mark === 'from' && 'chosen as source',
    p.mark === 'to' && 'chosen as target',
    p.held && (p.latched ? 'held down' : 'pressed'),
    p.output && 'output active',
    p.suppressed && 'suppressed',
  ]
    .filter(Boolean)
    .join(', ');

  let badge: ReactNode = null;
  if (p.mark === 'from') badge = 'from';
  else if (p.mark === 'to') badge = 'to';
  else if (p.target && p.targetOff) badge = 'off';
  else if (p.target) {
    const target = shortName(p.target, layout);
    badge = target.length > 4 ? target : `→${target}`;
  }

  const interaction = simulated
    ? {
        onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press(e.shiftKey);
        },
        onPointerUp: release,
        onPointerCancel: release,
        onLostPointerCapture: release,
        onBlur: release,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.code !== 'Enter' && e.code !== 'Space') return;
          e.preventDefault();
          if (!e.repeat) press(e.shiftKey);
        },
        onKeyUp: (e: KeyboardEvent) => {
          if (e.code !== 'Enter' && e.code !== 'Space') return;
          e.preventDefault();
          release();
        },
        // Assistive technology clicks without pointer or key events: hold / let go instead.
        onClick: (e: React.MouseEvent) => {
          if (e.detail === 0) onLatch?.(code);
        },
      }
    : { onClick: () => onPick?.(code) };

  return (
    <button
      type="button"
      className="key"
      data-code={code}
      data-mark={p.mark}
      data-held={p.held || undefined}
      data-output={p.output || undefined}
      data-suppressed={p.suppressed || undefined}
      data-iso-enter={shape.isoEnter}
      aria-pressed={simulated ? p.held : p.mark !== undefined}
      tabIndex={p.tabStop ? 0 : -1}
      style={{ '--x': shape.x, '--y': shape.y, '--w': shape.w, '--h': shape.h } as CSSProperties}
      onFocus={() => p.onFocus(code)}
      {...interaction}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden>
        {shape.isoEnter && (
          <svg className="key-shape" viewBox="0 0 150 200" preserveAspectRatio="none" aria-hidden>
            <path d="M8 3H142Q147 3 147 9V191Q147 197 142 197H33Q28 197 28 191V103Q28 97 23 97H8Q3 97 3 91V9Q3 3 8 3Z" />
          </svg>
        )}
        <span
          className="key-legend"
          data-long={(shape.w === 1 && legend.main.length > 3) || undefined}
        >
          {legend.main}
          {legend.alt && p.groupNumber === undefined && <small>{legend.alt}</small>}
        </span>
        {p.groupNumber !== undefined && (
          <span className="group-chip" data-color={p.groupColor}>
            {p.groupNumber}
          </span>
        )}
        {badge && (
          <span className="key-badge" data-off={(!p.mark && p.targetOff) || undefined}>
            {badge}
          </span>
        )}
        {p.latched && <span className="key-pin" />}
      </span>
    </button>
  );
});
