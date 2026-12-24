import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockBackend } from '../backend/mock';
import { defaultConfig } from '../domain/config';
import type { Profile } from '../domain/types';
import { createTestSession, INPUT_HISTORY_LIMIT, type TestSession } from './testSession';

const profile = defaultConfig().profiles[0] as Profile;
let session: TestSession;
const state = () => session.store.getState();
const settle = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
  session = createTestSession(createMockBackend(), profile);
});

describe('test session', () => {
  it('resolves opposing keys and restores the held one', async () => {
    session.press('KeyA', 'keyboard');
    session.press('KeyD', 'keyboard');
    await settle();
    expect(state().held).toEqual(['KeyA', 'KeyD']);
    expect(state().result).toMatchObject({ logicalDown: ['KeyD'], suppressed: ['KeyA'] });
    expect(state().result.conflicts[0]?.winner).toBe('KeyD');
    session.release('KeyD');
    await settle();
    expect(state().result.logicalDown).toEqual(['KeyA']);
    expect(state().history[0]?.outputs).toEqual([
      { code: 'KeyD', down: false },
      { code: 'KeyA', down: true },
    ]);
  });

  it('keeps order when the backend answers out of order', async () => {
    const backend = createMockBackend();
    const { simulate } = backend;
    let delay = 20;
    backend.simulate = async (p, e) => {
      await new Promise((r) => setTimeout(r, (delay -= 9)));
      return simulate(p, e);
    };
    session = createTestSession(backend, profile);
    session.press('KeyA', 'board');
    session.release('KeyA');
    await new Promise((r) => setTimeout(r, 60));
    expect(state().history.map((h) => h.down)).toEqual([false, true]);
    expect(state().result.physicalDown).toEqual([]);
  });

  it('caps the history and clears it', async () => {
    for (let i = 0; i < 130; i++) {
      session.press('KeyJ', 'keyboard');
      session.release('KeyJ');
    }
    await settle();
    expect(state().history).toHaveLength(INPUT_HISTORY_LIMIT);
    expect(state().total).toBe(260);
    session.clear();
    expect(state().history).toEqual([]);
  });

  it('latches keys until toggled again', async () => {
    session.toggleLatch('KeyA');
    expect(state()).toMatchObject({ held: ['KeyA'], latched: ['KeyA'] });
    session.toggleLatch('KeyA');
    expect(state()).toMatchObject({ held: [], latched: [] });
  });

  it('releases everything on stop and drops late replies', async () => {
    session.startCapture();
    session.press('KeyA', 'keyboard');
    session.stop();
    await settle();
    expect(state()).toMatchObject({ mode: 'idle', held: [], history: [] });
    expect(state().result.logicalDown).toEqual([]);
  });

  it('plays a scenario to the end', async () => {
    vi.useFakeTimers();
    await session.play('swap');
    expect(state()).toMatchObject({ mode: 'playing', isSample: true });
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(state()).toMatchObject({ mode: 'idle', held: [], isSample: false });
    expect(state().history).toHaveLength(8);
  });
});
