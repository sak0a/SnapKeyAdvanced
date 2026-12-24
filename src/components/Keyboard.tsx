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
import { Arcs, type Arc } from './Arcs';
import { BoardDisplay } from './BoardDisplay';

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
  /** Palette color of `member` marks. */
  markColor?: number;
  /** Connection to show, e.g. for the binding row under the pointer. */
  arc?: Arc | null;
  live?: LiveKeys;
  /** Editing: a key was chosen by click, Enter or Space. */
  onPick?: (code: KeyCode) => void;
  /** Editing: a key was dragged onto another one. */
  onConnect?: (from: KeyCode, to: KeyCode) => void;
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
const DRAG_START_PX = 8;

const keyAt = (el: Element | null) => el?.closest<HTMLElement>('[data-code]')?.dataset.code ?? null;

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
  arc,
  live,
  onPick,
  onConnect,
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

  const startDrag = (event: PointerEvent) => {
    const from = keyAt(event.target as Element);
    const keys = root.current?.querySelector('.arcs');
    if (!onConnect || !from || !keys || event.button !== 0) return;
    const { clientX, clientY, pointerId } = event;
    let active: Drag | null = null;
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (!active && Math.hypot(e.clientX - clientX, e.clientY - clientY) < DRAG_START_PX) return;
      const box = keys.getBoundingClientRect();
      const over = keyAt(document.elementFromPoint(e.clientX, e.clientY));
      active = {
        from,
        over: over === from ? null : over,
        x: ((e.clientX - box.left) / box.width) * BOARD_WIDTH,
        y: ((e.clientY - box.top) / box.height) * BOARD_HEIGHT,
      };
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
  const arcs: Arc[] = [];
  if (live) {
    for (const code of live.held) {
      const b = bindingOf(code);
      if (b?.enabled && live.output.includes(b.to)) arcs.push({ from: code, to: b.to });
    }
  } else if (!drag) {
    const own = active ? bindingOf(active) : undefined;
    if (arc) arcs.push(arc);
    else if (own && !marks) arcs.push({ from: own.from, to: own.to, off: !own.enabled });
  }

  return (
    <div
      className="board"
      data-testid="board"
      data-live={live && true}
      data-dragging={drag ? true : undefined}
    >
      <div className="board-case">
        <div
          ref={root}
          className="board-keys"
          role="application"
          aria-label={label}
          aria-roledescription="keyboard"
          aria-description={hint}
          onKeyDown={onKeyDown}
          onPointerDown={startDrag}
          onPointerOver={(e) => setHovered(keyAt(e.target as Element))}
          onPointerLeave={() => setHovered(null)}
          onFocus={(e) => setFocused(e.target.matches(':focus-visible'))}
          onBlur={() => setFocused(false)}
        >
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
                groupNumber={membership?.n}
                groupColor={mark === 'member' ? markColor : membership?.group.color}
                mark={mark}
                spot={
                  drag
                    ? drag.from === code
                      ? 'from'
                      : drag.over === code
                        ? 'to'
                        : undefined
                    : arcs.some((a) => a.from === code)
                      ? 'from'
                      : arcs.some((a) => a.to === code)
                        ? 'to'
                        : undefined
                }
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
          <Arcs board={board} arcs={arcs} drag={drag} />
        </div>
        <BoardDisplay
          layout={layout}
          profile={profile}
          code={drag ? drag.from : active}
          dropTarget={drag ? drag.over : undefined}
          live={live}
        />
      </div>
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
    badge = target.length > (shape.w > 1 ? 9 : 3) ? target : `→${target}`;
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
      data-color={p.groupColor}
      data-bound={(p.target && !p.targetOff) || undefined}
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
      {p.output && <span className="bloom" aria-hidden />}
      <span className="cap" aria-hidden>
        {shape.isoEnter ? <EnterCap /> : <span className="cap-face" />}
        <span className="cap-print">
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
      </span>
    </button>
  );
});

/** The L-shaped ISO Enter: the same skirt and face as other caps, drawn as paths. */
function EnterCap() {
  return (
    <svg className="enter-cap" viewBox="0 0 150 200" preserveAspectRatio="none">
      <linearGradient id="enter-face" x1="0" y1="0" x2="0" y2="1">
        <stop className="face-top" />
        <stop className="face-bottom" offset="1" />
      </linearGradient>
      <path
        className="enter-skirt"
        d="M16 2H134Q148 2 148 16V184Q148 198 134 198H41Q27 198 27 184V106Q27 98 19 98H16Q2 98 2 84V16Q2 2 16 2Z"
      />
      <path
        className="enter-face"
        fill="url(#enter-face)"
        d="M22 6H128Q138 6 138 16V174Q138 184 128 184H47Q37 184 37 174V94Q37 84 27 84H22Q12 84 12 74V16Q12 6 22 6Z"
      />
    </svg>
  );
}
