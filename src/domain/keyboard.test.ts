import { describe, expect, it } from 'vitest';
import {
  boardFor,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  keyName,
  codeOfLetter,
  LAYOUTS,
  legendFor,
  resolveLayout,
  neighbour,
  rowEdge,
  SUPPORTED_CODES,
  type Direction,
} from './keyboard';
import { DVORAK, GERMAN, US_ENGLISH } from '../backend/mock/layouts';
import type { DetectedLayout, Layout } from './types';

const FAMILIES: Layout[] = ['qwerty', 'qwertz', 'azerty'];

describe('board geometry', () => {
  it('has 104 ANSI and 105 ISO keys', () => {
    expect(boardFor(LAYOUTS.qwerty)).toHaveLength(104);
    expect(boardFor(LAYOUTS.qwertz)).toHaveLength(105);
    expect(boardFor(LAYOUTS.azerty)).toHaveLength(105);
    expect(SUPPORTED_CODES.size).toBe(105);
    expect(boardFor(LAYOUTS.qwerty).some((k) => k.code === 'IntlBackslash')).toBe(false);
  });

  it.each(FAMILIES)('%s keys stay on the board and do not overlap', (layout) => {
    // The ISO Enter box has a cut-out corner; treat it as its two visible parts.
    const boxes = boardFor(LAYOUTS[layout]).flatMap((k) =>
      k.isoEnter
        ? [
            { ...k, h: 1 },
            { ...k, x: k.x + 0.25, w: 1.25, y: k.y + 1, h: 1 },
          ]
        : [k],
    );
    for (const [i, a] of boxes.entries()) {
      expect(a.x + a.w).toBeLessThanOrEqual(BOARD_WIDTH);
      expect(a.y + a.h).toBeLessThanOrEqual(BOARD_HEIGHT);
      for (const b of boxes.slice(i + 1)) {
        const overlaps = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlaps, `${a.code} / ${b.code}`).toBe(false);
      }
    }
  });

  it.each(FAMILIES)('%s: every key is reachable with arrow keys', (layout) => {
    const board = boardFor(LAYOUTS[layout]);
    const seen = new Set(['Escape']);
    const todo = ['Escape'];
    for (let code = todo.pop(); code; code = todo.pop())
      for (const dir of ['left', 'right', 'up', 'down'] as Direction[]) {
        const next = neighbour(board, code, dir);
        if (!seen.has(next)) {
          seen.add(next);
          todo.push(next);
        }
      }
    expect(board.map((k) => k.code).filter((c) => !seen.has(c))).toEqual([]);
  });

  it('moves to the expected neighbours', () => {
    const board = boardFor(LAYOUTS.qwerty);
    expect(neighbour(board, 'KeyA', 'right')).toBe('KeyS');
    expect(neighbour(board, 'KeyA', 'left')).toBe('CapsLock');
    expect(neighbour(board, 'KeyG', 'down')).toBe('KeyV');
    expect(neighbour(board, 'Escape', 'left')).toBe('Escape');
    expect(rowEdge(board, 'KeyG', 'start')).toBe('CapsLock');
    expect(rowEdge(board, 'KeyQ', 'end')).toBe('NumpadAdd');
  });
});

describe('legends', () => {
  it.each(FAMILIES)('%s names every key uniquely', (layout) => {
    const names = boardFor(LAYOUTS[layout]).map((k) => keyName(k.code, LAYOUTS[layout]));
    expect(names.filter((n) => n === '')).toEqual([]);
    expect(names.length - new Set(names).size).toBe(0);
  });

  it('follows the layout while codes stay physical', () => {
    const row = (layout: Layout) =>
      ['KeyQ', 'KeyW', 'KeyA', 'KeyZ', 'KeyY', 'KeyM', 'Semicolon'].map(
        (c) => legendFor(c, LAYOUTS[layout]).main,
      );
    expect(row('qwerty')).toEqual(['Q', 'W', 'A', 'Z', 'Y', 'M', ';']);
    expect(row('qwertz')).toEqual(['Q', 'W', 'A', 'Y', 'Z', 'M', 'Ö']);
    expect(row('azerty')).toEqual(['A', 'Z', 'Q', 'W', 'Y', ',', 'M']);
  });

  it('keeps digits recognisable on AZERTY', () => {
    expect(legendFor('Digit2', LAYOUTS.azerty)).toEqual({ main: '2', alt: 'é' });
    expect(keyName('Digit0', LAYOUTS.azerty)).toBe('0');
  });
});

describe('detected layout', () => {
  it('uses the detected legends and ISO geometry', () => {
    const layout = resolveLayout('auto', GERMAN);
    expect(layout).toMatchObject({
      name: 'German',
      origin: 'detected',
      family: 'qwertz',
      iso: true,
    });
    expect(legendFor('KeyY', layout).main).toBe('Z');
    expect(legendFor('Semicolon', layout).main).toBe('Ö');
    // The shifted character comes from the family's own table.
    expect(legendFor('Digit3', layout)).toEqual({ main: '3', alt: '§' });
    expect(legendFor('Minus', layout)).toEqual({ main: 'ß', alt: '?' });
  });

  it('uses ANSI geometry only for US English', () => {
    expect(resolveLayout('auto', US_ENGLISH).iso).toBe(false);
    expect(resolveLayout('auto', DVORAK).iso).toBe(true);
  });

  it('shows layouts outside the three families', () => {
    const layout = resolveLayout('auto', DVORAK);
    expect(layout.family).toBe('qwerty');
    expect(legendFor('KeyS', layout)).toEqual({ main: 'O' });
    expect(keyName('KeyD', layout)).toBe('E');
    expect(codeOfLetter('Z', layout)).toBe('Slash');
  });

  it('falls back per key and ignores labels for keys that never change', () => {
    const partial: DetectedLayout = {
      id: '0000040c',
      name: 'French',
      family: 'azerty',
      legends: { KeyQ: 'a', Digit2: 'é', Digit3: '~', Minus: ' ', Enter: 'x', Nope: 'x' },
    };
    const layout = resolveLayout('auto', partial);
    expect(legendFor('KeyQ', layout).main).toBe('A');
    expect(legendFor('Digit2', layout)).toEqual({ main: '2', alt: 'é' });
    expect(legendFor('Digit3', layout)).toEqual({ main: '3', alt: '~' });
    expect(legendFor('Minus', layout)).toEqual({ main: ')', alt: '°' });
    expect(legendFor('Enter', layout).main).toBe('Enter');
    expect(layout.legends.Nope).toBeUndefined();
  });

  it('lets a manual choice win and copes without an answer', () => {
    expect(resolveLayout('azerty', GERMAN)).toBe(LAYOUTS.azerty);
    expect(resolveLayout('auto', null)).toMatchObject({ origin: 'fallback', iso: false });
  });

  it('names every key uniquely', () => {
    for (const detected of [GERMAN, US_ENGLISH, DVORAK]) {
      const layout = resolveLayout('auto', detected);
      const names = boardFor(layout).map((k) => keyName(k.code, layout));
      expect(names.length, detected.name).toBe(new Set(names).size);
    }
  });
});
