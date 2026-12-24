import type { DetectedLayout, KeyCode, Layout, LayoutSetting } from './types';

/**
 * Board geometry and legends. A key is always identified by its physical `code`;
 * the layout only changes which legend is printed on it and ANSI vs. ISO shape.
 */

export interface KeyShape {
  code: KeyCode;
  /** Position and size in key units (1u = one letter key). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The ISO Enter key is a 1.5u x 2u box with the lower-left corner cut out. */
  isoEnter?: boolean;
}

export interface Legend {
  main: string;
  /** Secondary (usually shifted) character, printed small. */
  alt?: string;
}

export const BOARD_WIDTH = 22.5;
export const BOARD_HEIGHT = 6.25;

type RowItem = KeyCode | [KeyCode, number] | number;

/** Lay out a row: strings are 1u keys, tuples are `[code, width]`, numbers are gaps. */
function row(y: number, x: number, items: RowItem[]): KeyShape[] {
  const out: KeyShape[] = [];
  for (const item of items) {
    if (typeof item === 'number') {
      x += item;
      continue;
    }
    const [code, w] = typeof item === 'string' ? [item, 1] : item;
    out.push({ code, x, y, w, h: 1 });
    x += w;
  }
  return out;
}

const letters = (s: string): KeyCode[] => [...s].map((c) => `Key${c}`);
const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => `Digit${d}`);

function mainBlock(iso: boolean): KeyShape[] {
  const y = 1.25;
  const f = (a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, i) => `F${a + i}`) as RowItem[];
  return [
    ...row(0, 0, ['Escape', 1, ...f(1, 4), 0.5, ...f(5, 8), 0.5, ...f(9, 12)]),
    ...row(y, 0, ['Backquote', ...digits, 'Minus', 'Equal', ['Backspace', 2]]),
    ...row(y + 1, 0, [
      ['Tab', 1.5],
      ...letters('QWERTYUIOP'),
      'BracketLeft',
      'BracketRight',
      ...(iso ? [] : ([['Backslash', 1.5]] as RowItem[])),
    ]),
    ...row(y + 2, 0, [
      ['CapsLock', 1.75],
      ...letters('ASDFGHJKL'),
      'Semicolon',
      'Quote',
      ...(iso ? (['Backslash'] as RowItem[]) : ([['Enter', 2.25]] as RowItem[])),
    ]),
    ...(iso ? [{ code: 'Enter', x: 13.5, y: y + 1, w: 1.5, h: 2, isoEnter: true }] : []),
    ...row(y + 3, 0, [
      ['ShiftLeft', iso ? 1.25 : 2.25],
      ...(iso ? (['IntlBackslash'] as RowItem[]) : []),
      ...letters('ZXCVBNM'),
      'Comma',
      'Period',
      'Slash',
      ['ShiftRight', 2.75],
    ]),
    ...row(y + 4, 0, [
      ['ControlLeft', 1.25],
      ['MetaLeft', 1.25],
      ['AltLeft', 1.25],
      ['Space', 6.25],
      ['AltRight', 1.25],
      ['MetaRight', 1.25],
      ['ContextMenu', 1.25],
      ['ControlRight', 1.25],
    ]),
  ];
}

function sideBlocks(): KeyShape[] {
  const y = 1.25;
  const nav = 15.25;
  const pad = 18.5;
  return [
    ...row(0, nav, ['PrintScreen', 'ScrollLock', 'Pause']),
    ...row(y, nav, ['Insert', 'Home', 'PageUp']),
    ...row(y + 1, nav, ['Delete', 'End', 'PageDown']),
    ...row(y + 3, nav + 1, ['ArrowUp']),
    ...row(y + 4, nav, ['ArrowLeft', 'ArrowDown', 'ArrowRight']),
    ...row(y, pad, ['NumLock', 'NumpadDivide', 'NumpadMultiply', 'NumpadSubtract']),
    ...row(y + 1, pad, ['Numpad7', 'Numpad8', 'Numpad9']),
    ...row(y + 2, pad, ['Numpad4', 'Numpad5', 'Numpad6']),
    ...row(y + 3, pad, ['Numpad1', 'Numpad2', 'Numpad3']),
    ...row(y + 4, pad, [['Numpad0', 2], 'NumpadDecimal']),
    { code: 'NumpadAdd', x: pad + 3, y: y + 1, w: 1, h: 2 },
    { code: 'NumpadEnter', x: pad + 3, y: y + 3, w: 1, h: 2 },
  ];
}

const readingOrder = (a: KeyShape, b: KeyShape) => a.y - b.y || a.x - b.x;
const ANSI = [...mainBlock(false), ...sideBlocks()].sort(readingOrder);
const ISO = [...mainBlock(true), ...sideBlocks()].sort(readingOrder);

export function boardFor(layout: BoardLayout): KeyShape[] {
  return layout.iso ? ISO : ANSI;
}

/** Colorway: letters and digits are light caps, the rest dark, Esc and Enter the accent. */
export function capTone(code: KeyCode): 'alpha' | 'mod' | 'accent' {
  if (code === 'Escape' || code === 'Enter') return 'accent';
  if (code in FIXED && code !== 'Space' && !/^Numpad(\d|Decimal)$/.test(code)) return 'mod';
  return 'alpha';
}

export const SUPPORTED_CODES: ReadonlySet<KeyCode> = new Set([...ANSI, ...ISO].map((k) => k.code));

export function isSupportedCode(code: string): boolean {
  return SUPPORTED_CODES.has(code);
}

/* ---------------------------------------------------------------- legends */

/** Layout-independent keys: `[short legend, spoken / full name]`. */
const FIXED: Record<KeyCode, [string, string]> = {
  Escape: ['Esc', 'Escape'],
  Tab: ['Tab', 'Tab'],
  CapsLock: ['Caps', 'Caps Lock'],
  ShiftLeft: ['Shift', 'Left Shift'],
  ShiftRight: ['Shift', 'Right Shift'],
  ControlLeft: ['Ctrl', 'Left Ctrl'],
  ControlRight: ['Ctrl', 'Right Ctrl'],
  AltLeft: ['Alt', 'Left Alt'],
  AltRight: ['Alt', 'Right Alt'],
  MetaLeft: ['Win', 'Left Windows'],
  MetaRight: ['Win', 'Right Windows'],
  ContextMenu: ['Menu', 'Menu'],
  Space: ['Space', 'Space'],
  Enter: ['Enter', 'Enter'],
  Backspace: ['Back', 'Backspace'],
  PrintScreen: ['PrtSc', 'Print Screen'],
  ScrollLock: ['ScrLk', 'Scroll Lock'],
  Pause: ['Pause', 'Pause'],
  Insert: ['Ins', 'Insert'],
  Delete: ['Del', 'Delete'],
  Home: ['Home', 'Home'],
  End: ['End', 'End'],
  PageUp: ['PgUp', 'Page Up'],
  PageDown: ['PgDn', 'Page Down'],
  ArrowUp: ['↑', 'Up Arrow'],
  ArrowDown: ['↓', 'Down Arrow'],
  ArrowLeft: ['←', 'Left Arrow'],
  ArrowRight: ['→', 'Right Arrow'],
  NumLock: ['Num', 'Num Lock'],
  NumpadDivide: ['/', 'Numpad /'],
  NumpadMultiply: ['*', 'Numpad *'],
  NumpadSubtract: ['-', 'Numpad -'],
  NumpadAdd: ['+', 'Numpad +'],
  NumpadEnter: ['Enter', 'Numpad Enter'],
  NumpadDecimal: ['.', 'Numpad .'],
};
for (let i = 0; i <= 9; i++) FIXED[`Numpad${i}`] = [`${i}`, `Numpad ${i}`];
for (let i = 1; i <= 12; i++) FIXED[`F${i}`] = [`F${i}`, `F${i}`];

const PRINTABLE_ORDER = [
  'Backquote',
  ...digits,
  'Minus',
  'Equal',
  'BracketLeft',
  'BracketRight',
  'Backslash',
  'Semicolon',
  'Quote',
  'IntlBackslash',
  'Comma',
  'Period',
  'Slash',
];

/** Printable legends in PRINTABLE_ORDER. Digits always lead so "1" is "1" on AZERTY too. */
const PRINTABLE: Record<Layout, string> = {
  qwerty: '`~ 1! 2@ 3# 4$ 5% 6^ 7& 8* 9( 0) -_ =+ [{ ]} \\| ;: \'" \\| ,< .> /?',
  qwertz: '^° 1! 2" 3§ 4$ 5% 6& 7/ 8( 9) 0= ß? ´` Ü +* #\' Ö Ä <> ,; .: -_',
  azerty: '² 1& 2é 3" 4\' 5( 6- 7è 8_ 9ç 0à )° =+ ^¨ $£ *µ M ù% <> ;. :/ !§',
};

const LETTER_SWAPS: Record<Layout, Record<string, Legend>> = {
  qwerty: {},
  qwertz: { KeyY: { main: 'Z' }, KeyZ: { main: 'Y' } },
  azerty: {
    KeyQ: { main: 'A' },
    KeyA: { main: 'Q' },
    KeyW: { main: 'Z' },
    KeyZ: { main: 'W' },
    KeyM: { main: ',', alt: '?' },
  },
};

const LEGENDS = Object.fromEntries(
  (Object.keys(PRINTABLE) as Layout[]).map((layout) => {
    const table: Record<KeyCode, Legend> = {};
    for (const [code, [main]] of Object.entries(FIXED)) table[code] = { main };
    for (const code of letters('ABCDEFGHIJKLMNOPQRSTUVWXYZ')) table[code] = { main: code.slice(3) };
    PRINTABLE[layout].split(' ').forEach((chars, i) => {
      const [main = '', alt] = [...chars];
      table[PRINTABLE_ORDER[i] as string] = alt ? { main, alt } : { main };
    });
    return [layout, { ...table, ...LETTER_SWAPS[layout] }];
  }),
) as Record<Layout, Record<KeyCode, Legend>>;

/** What the UI needs to draw and name keys: a manual choice or the detected OS layout. */
export interface BoardLayout {
  name: string;
  /** `fallback`: detection was asked for but had no answer. */
  origin: 'manual' | 'detected' | 'fallback';
  /** Closest family, for places that need one of the three (reading version 3 files). */
  family: Layout;
  /** ISO (105 keys) or ANSI (104 keys) shape. */
  iso: boolean;
  legends: Record<KeyCode, Legend>;
}

export const LAYOUTS: Record<Layout, BoardLayout> = {
  qwerty: manual('qwerty', false),
  qwertz: manual('qwertz', true),
  azerty: manual('azerty', true),
};

function manual(family: Layout, iso: boolean): BoardLayout {
  const legends = LEGENDS[family];
  return { name: family.toUpperCase(), origin: 'manual', family, iso, legends };
}

const FALLBACK: BoardLayout = { ...LAYOUTS.qwerty, origin: 'fallback' };
const US_ENGLISH_ID = '00000409';

/** Detected labels win; keys without one fall back to the closest family. */
export function resolveLayout(
  setting: LayoutSetting,
  detected: DetectedLayout | null,
): BoardLayout {
  if (setting !== 'auto') return LAYOUTS[setting];
  if (!detected) return FALLBACK;
  const family = detected.family ?? 'qwerty';
  const legends = { ...LEGENDS[family] };
  for (const [code, raw] of Object.entries(detected.legends)) {
    const label = raw.trim();
    const known = legends[code];
    if (label === '' || !known || code in FIXED) continue;
    // Same label as the family's table: keep it, it also has the shifted character.
    if ([known.main, known.alt].some((k) => k?.toLowerCase() === label.toLowerCase())) continue;
    const upper = label.toUpperCase();
    const main = upper.length === label.length ? upper : label;
    // Digits lead even where they are the shifted character, so "1" is always "1".
    const digit = /^Digit(\d)$/.exec(code)?.[1];
    legends[code] = digit && digit !== main ? { main: digit, alt: label } : { main };
  }
  return {
    name: detected.name,
    origin: 'detected',
    family,
    iso: detected.id !== US_ENGLISH_ID,
    legends,
  };
}

/** Physical key that types `letter`, so shortcuts follow the printed letters. */
export function codeOfLetter(letter: string, layout: BoardLayout): KeyCode {
  const hit = Object.entries(layout.legends).find(([, legend]) => legend.main === letter);
  return hit?.[0] ?? `Key${letter}`;
}

export function legendFor(code: KeyCode, layout: BoardLayout): Legend {
  return layout.legends[code] ?? { main: code };
}

/** Full, unambiguous name for accessible labels and lists ("Left Shift", "Numpad 4", "A"). */
export function keyName(code: KeyCode, layout: BoardLayout): string {
  const fixed = FIXED[code];
  if (fixed) return fixed[1];
  const { main } = legendFor(code, layout);
  // ANSI/ISO have two physical keys that can carry the same legend.
  return code === 'IntlBackslash' ? `ISO ${main}` : main;
}

/** Compact but still side-specific label for key badges ("LShift", "N4", "Left"). */
export function shortName(code: KeyCode, layout: BoardLayout): string {
  const { main } = legendFor(code, layout);
  if (code.startsWith('Arrow')) return code.slice(5);
  if (/^(Shift|Control|Alt|Meta)Left$/.test(code)) return `L${main}`;
  if (/^(Shift|Control|Alt|Meta)Right$/.test(code)) return `R${main}`;
  if (code.startsWith('Numpad')) return `N${code === 'NumpadEnter' ? '⏎' : main}`;
  return main;
}

/* ------------------------------------------------------------- navigation */

export type Direction = 'left' | 'right' | 'up' | 'down';

/** Nearest key in a direction, used for arrow-key (roving tabindex) navigation. */
export function neighbour(board: KeyShape[], from: KeyCode, dir: Direction): KeyCode {
  const cur = board.find((k) => k.code === from);
  if (!cur) return board[0]?.code ?? from;
  const cx = (k: KeyShape) => k.x + k.w / 2;
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'left' || dir === 'up' ? -1 : 1;
  let best: KeyShape | undefined;
  let bestScore = Infinity;
  for (const k of board) {
    if (k === cur) continue;
    let score: number;
    if (horizontal) {
      const overlap = Math.min(k.y + k.h, cur.y + cur.h) - Math.max(k.y, cur.y);
      const dx = (cx(k) - cx(cur)) * sign;
      if (overlap <= 0 || dx <= 0) continue;
      score = dx * 10 + Math.abs(k.y - cur.y);
    } else {
      const gap = dir === 'down' ? k.y - (cur.y + cur.h) : cur.y - (k.y + k.h);
      if (gap < -0.01) continue;
      score = Math.round(gap) * 100 + Math.abs(cx(k) - cx(cur));
    }
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best?.code ?? from;
}

/** First / last key of the row a key sits in. */
export function rowEdge(board: KeyShape[], from: KeyCode, edge: 'start' | 'end'): KeyCode {
  const y = board.find((k) => k.code === from)?.y ?? 0;
  const keys = board.filter((k) => k.y === y).sort((a, b) => a.x - b.x);
  return (edge === 'start' ? keys[0] : keys.at(-1))?.code ?? from;
}
