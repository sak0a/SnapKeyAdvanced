import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { groupOf } from '../domain/config';
import {
  boardFor,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  capTone,
  keyName,
  legendFor,
  neighbour,
  rowEdge,
  shortName,
  type BoardLayout,
  type Direction,
  type KeyShape,
} from '../domain/keyboard';
import type { KeyCode, Profile } from '../domain/types';
import { SLIP_PX } from '../motion/forgiveSlips';
import { BoardDisplay } from './BoardDisplay';
import { GroupRing, Outline } from './KeyShape';
import { Traces, type Trace } from './Traces';

/** Editor emphasis: which role a key plays in the thing being edited. */
export type KeyMark = 'from' | 'to' | 'member';

export interface LiveKeys {
  held: KeyCode[];
  latched: KeyCode[];
  output: KeyCode[];
  suppressed: KeyCode[];
}

interface Props {
  layout: BoardLayout;
  profile: Profile;
  label: string;
  /** Usage hint read out with the board. */
  hint: string;
  marks?: Partial<Record<KeyCode, KeyMark>>;
  /** Pattern of `member` marks. */
  markColor?: number;
  /** Index of `member` marks that are not in the profile yet. */
  markNumber?: number;
  /** Connection to light up, e.g. for the binding row under the pointer. */
  trace?: Trace | null;
  live?: LiveKeys;
  /** Editing: a key was chosen by click, Enter or Space. */
  onPick?: (code: KeyCode) => void;
  /** Editing: a key was dragged onto another one. */
  onConnect?: (from: KeyCode, to: KeyCode) => void;
  /** Editing: the empty canvas was clicked, well away from any key. */
  onClear?: () => void;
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
/** With more bindings than this, only the wires being looked at are drawn. */
const MAX_QUIET = 12;
/** Clicks this close to a key, in key units, were aimed at it and do not clear anything. */
const NEAR_KEY = 0.4;

const keyAt = (el: Element | null) => el?.closest<HTMLElement>('[data-code]')?.dataset.code ?? null;

/** Distance of `v` from the range `start`..`start + size`. */
const outside = (v: number, start: number, size: number) =>
  Math.max(start - v, 0, v - start - size);

interface Drag {
  from: KeyCode;
  over: KeyCode | null;
  x: number;
  y: number;
}

export function Keyboard({
  layout,
  profile,
  label,
  hint,
  marks,
  markColor,
  markNumber,
  trace,
  live,
  onPick,
  onConnect,
  onClear,
  onPress,
  onRelease,
  onLatch,
}: Props) {
  const board = useMemo(() => boardFor(layout), [layout]);
  const root = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<KeyCode>('Escape');
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState<KeyCode | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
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
    // The keyboard takes over from a resting pointer.
    setHovered(null);
    root.current?.querySelector<HTMLElement>(`[data-code="${next}"]`)?.focus();
  };

  const onPointerDown = (event: PointerEvent) => {
    const keys = root.current;
    if (!keys || event.button !== 0) return;
    const box = keys.getBoundingClientRect();
    const inUnits = (e: { clientX: number; clientY: number }) => ({
      x: ((e.clientX - box.left) / box.width) * BOARD_WIDTH,
      y: ((e.clientY - box.top) / box.height) * BOARD_HEIGHT,
    });
    const from = keyAt(event.target as Element);
    if (!from) {
      const { x, y } = inUnits(event);
      const far = board.every(
        (k) => Math.hypot(outside(x, k.x, k.w), outside(y, k.y, k.h)) > NEAR_KEY,
      );
      if (far) onClear?.();
      return;
    }
    if (!onConnect) return;
    const { clientX, clientY, pointerId } = event;
    let active: Drag | null = null;
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const over = keyAt(document.elementFromPoint(e.clientX, e.clientY));
      // A drag starts once the pointer has clearly left the key; until then it is a click.
      if (
        !active &&
        (over === from || Math.hypot(e.clientX - clientX, e.clientY - clientY) <= SLIP_PX)
      )
        return;
      active = { from, over: over === from ? null : over, ...inUnits(e) };
      setDrag(active);
    };
    const stop = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      setDrag(null);
      if (e.type === 'pointerup' && active?.over) onConnect(from, active.over);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const bindingOf = (code: KeyCode) =>
    profile.bindings.find((b) => b.from === code && b.enabled) ??
    profile.bindings.find((b) => b.from === code);

  const active = hovered ?? (focused ? tabStop : null);
  const lit: Trace[] = [];
  if (live) {
    for (const code of live.held) {
      const b = bindingOf(code);
      if (b?.enabled && live.output.includes(b.to)) lit.push({ from: code, to: b.to });
    }
  } else if (!drag) {
    const own = active ? bindingOf(active) : undefined;
    if (trace) lit.push(trace);
    else if (own && !marks) lit.push({ from: own.from, to: own.to, off: !own.enabled });
  }
  const enabled = profile.bindings.filter((b) => b.enabled);
  const quiet = enabled.length > MAX_QUIET ? [] : enabled;
  const spotOf = (code: KeyCode) => {
    if (drag) return drag.from === code ? 'from' : drag.over === code ? 'to' : undefined;
    if (lit.some((t) => t.from === code)) return 'from';
    return lit.some((t) => t.to === code) ? 'to' : undefined;
  };

  return (
    <div
      className="board"
      data-testid="board"
      data-live={live && true}
      data-dragging={drag ? true : undefined}
    >
      <div
        ref={root}
        className="board-keys"
        role="application"
        aria-label={label}
        aria-roledescription="keyboard"
        aria-description={hint}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerOver={(e) => setHovered(keyAt(e.target as Element))}
        onPointerLeave={() => setHovered(null)}
        onFocus={(e) => setFocused(e.target.matches(':focus-visible'))}
        onBlur={() => setFocused(false)}
      >
        <Traces board={board} quiet={quiet} lit={lit} drag={drag} />
        {board.map((shape) => {
          const { code } = shape;
          const binding = bindingOf(code);
          const membership = groupOf(profile.groups, code);
          const mark = marks?.[code];
          return (
            <Key
              key={code}
              shape={shape}
              layout={layout}
              target={binding?.to}
              targetOff={binding ? !binding.enabled : false}
              groupName={membership?.group.name}
              groupNumber={membership?.n ?? (mark === 'member' ? markNumber : undefined)}
              groupColor={mark === 'member' ? markColor : membership?.group.color}
              mark={mark}
              spot={spotOf(code)}
              held={live?.held.includes(code) ?? false}
              latched={live?.latched.includes(code) ?? false}
              output={live?.output.includes(code) ?? false}
              suppressed={live?.suppressed.includes(code) ?? false}
              tabStop={code === tabStop}
              onFocus={setCurrent}
              onPick={onPick}
              onPress={onPress}
              onRelease={onRelease}
              onLatch={onLatch}
            />
          );
        })}
      </div>
      <BoardDisplay
        layout={layout}
        profile={profile}
        code={drag ? drag.from : active}
        dropTarget={drag ? drag.over : undefined}
        live={live}
      />
    </div>
  );
}

interface KeyProps {
  shape: KeyShape;
  layout: BoardLayout;
  target: KeyCode | undefined;
  targetOff: boolean;
  groupName: string | undefined;
  groupNumber: number | undefined;
  groupColor: number | undefined;
  mark: KeyMark | undefined;
  /** End of a connection being shown; visual only. */
  spot: 'from' | 'to' | undefined;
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
  const legend = legendFor(code, layout).main;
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
  if (p.mark === 'from' || p.mark === 'to') badge = p.mark;
  else if (p.target && p.targetOff) badge = 'off';
  else if (p.target) {
    const target = shortName(p.target, layout);
    badge = target.length > (shape.w > 1 ? 9 : 2) ? target : `→${target}`;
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
      data-spot={p.spot}
      data-tone={capTone(code)}
      data-bound={p.target && (p.targetOff ? 'off' : 'on')}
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
      <svg className="cell" viewBox={`0 0 ${shape.w} ${shape.h}`} aria-hidden>
        {shape.isoEnter && <path className="hit" d="M0 0H1.5V2H.25V1H0Z" />}
        <Outline shape={shape} className="fill" />
        {p.groupColor !== undefined && <GroupRing shape={shape} color={p.groupColor} />}
        <Outline shape={shape} className="edge" inset={0.02} />
        {p.suppressed && (
          <path
            className="strike"
            d={`M${shape.w / 2 - 0.29} ${shape.h / 2 + 0.29}L${shape.w / 2 + 0.29} ${shape.h / 2 - 0.29}`}
          />
        )}
      </svg>
      {(p.held || p.output) && (
        <svg
          // A new ripple for each press and each output.
          key={`${p.held}${p.output}`}
          className="ripple"
          viewBox={`0 0 ${shape.w} ${shape.h}`}
          aria-hidden
        >
          <Outline shape={shape} />
        </svg>
      )}
      <span className="print" aria-hidden>
        <span className="legend" data-long={(shape.w === 1 && legend.length > 3) || undefined}>
          {legend}
        </span>
        {badge && <span className="badge">{badge}</span>}
      </span>
      {p.groupNumber !== undefined && (
        <span className="group-index" data-color={p.groupColor} aria-hidden>
          {p.groupNumber}
        </span>
      )}
      {p.latched && <span className="pin" aria-hidden />}
    </button>
  );
});
