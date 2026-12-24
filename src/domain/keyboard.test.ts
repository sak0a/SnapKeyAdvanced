import { describe, expect, it } from 'vitest';
import {
  boardFor,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  keyName,
  legendFor,
  neighbour,
  rowEdge,
  SUPPORTED_CODES,
  type Direction,
} from './keyboard';
import type { Layout } from './types';

const LAYOUTS: Layout[] = ['qwerty', 'qwertz', 'azerty'];

describe('board geometry', () => {
  it('has 104 ANSI and 105 ISO keys', () => {
    expect(boardFor('qwerty')).toHaveLength(104);
    expect(boardFor('qwertz')).toHaveLength(105);
    expect(boardFor('azerty')).toHaveLength(105);
    expect(SUPPORTED_CODES.size).toBe(105);
    expect(boardFor('qwerty').some((k) => k.code === 'IntlBackslash')).toBe(false);
  });

  it.each(LAYOUTS)('%s keys stay on the board and do not overlap', (layout) => {
    // The ISO Enter box has a cut-out corner; treat it as its two visible parts.
    const boxes = boardFor(layout).flatMap((k) =>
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

  it.each(LAYOUTS)('%s: every key is reachable with arrow keys', (layout) => {
    const board = boardFor(layout);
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
    const board = boardFor('qwerty');
    expect(neighbour(board, 'KeyA', 'right')).toBe('KeyS');
    expect(neighbour(board, 'KeyA', 'left')).toBe('CapsLock');
    expect(neighbour(board, 'KeyG', 'down')).toBe('KeyV');
    expect(neighbour(board, 'Escape', 'left')).toBe('Escape');
    expect(rowEdge(board, 'KeyG', 'start')).toBe('CapsLock');
    expect(rowEdge(board, 'KeyQ', 'end')).toBe('NumpadAdd');
  });
});

describe('legends', () => {
  it.each(LAYOUTS)('%s names every key uniquely', (layout) => {
    const names = boardFor(layout).map((k) => keyName(k.code, layout));
    expect(names.filter((n) => n === '')).toEqual([]);
    expect(names.length - new Set(names).size).toBe(0);
  });

  it('follows the layout while codes stay physical', () => {
    const row = (layout: Layout) =>
      ['KeyQ', 'KeyW', 'KeyA', 'KeyZ', 'KeyY', 'KeyM', 'Semicolon'].map(
        (c) => legendFor(c, layout).main,
      );
    expect(row('qwerty')).toEqual(['Q', 'W', 'A', 'Z', 'Y', 'M', ';']);
    expect(row('qwertz')).toEqual(['Q', 'W', 'A', 'Y', 'Z', 'M', 'Ö']);
    expect(row('azerty')).toEqual(['A', 'Z', 'Q', 'W', 'Y', ',', 'M']);
  });

  it('keeps digits recognisable on AZERTY', () => {
    expect(legendFor('Digit2', 'azerty')).toEqual({ main: '2', alt: 'é' });
    expect(keyName('Digit0', 'azerty')).toBe('0');
  });
});
