/**
 * Checks our own title bar against the real window. See README.md. Not part of CI.
 *
 *   node tests/native-ui/window.ts [path to snapkey-advanced.exe] [screenshot.png]
 */
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { connect, DEFAULT_EXE, launch, sleep, withFreshApp } from './app.ts';

interface State {
  exists: boolean;
  visible?: boolean;
  covered?: boolean;
  maximized: boolean;
  minimized: boolean;
  resizable: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

const [exe = DEFAULT_EXE, shot] = process.argv.slice(2);
const script = join(import.meta.dirname, 'window.ps1');
const native = (...args: string[]): State =>
  JSON.parse(
    execFileSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
      { encoding: 'utf8' },
    ),
  ) as State;

let failed = 0;
const check = (what: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`, ok ? '' : detail);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const until = async (test: (s: State) => boolean): Promise<State> => {
  let state = native('state');
  for (let i = 0; i < 10 && !test(state); i++) {
    await sleep(200);
    state = native('state');
  }
  return state;
};

await withFreshApp(exe, async () => {
  let { browser, page } = await connect();
  const reopen = async () => {
    await browser.close().catch(() => undefined);
    launch(exe);
    ({ browser, page } = await connect());
    await sleep(500);
  };
  await page.getByRole('dialog', { name: 'How SnapKey works' }).waitFor();
  check('the first run shows the welcome', true);
  await page.keyboard.press('Escape');
  await sleep(1500);

  const start = await until((s) => s.visible === true);
  const scale = await page.evaluate(() => devicePixelRatio);
  const inner = await page.evaluate(() => [innerWidth, innerHeight]);
  console.log(`     ${JSON.stringify(start)} page ${inner.join('x')} @${scale}`);
  check('resizable', start.resizable);
  check(
    'the page fills the window, so there is no native title bar',
    Math.abs(start.height - (inner[1] ?? 0) * scale) <= 4,
  );
  if (shot) native('capture', resolve(shot));

  await button(page, 'Maximize window').click();
  await button(page, 'Restore window').waitFor();
  check('maximizes', (await until((s) => s.maximized)).maximized);
  await button(page, 'Restore window').click();
  await button(page, 'Maximize window').waitFor();
  const back = await until((s) => !s.maximized);
  check('restores its size', back.width === start.width && back.height === start.height, back);

  await button(page, 'Minimize window').click();
  check('minimizes', (await until((s) => s.minimized)).minimized);
  launch(exe);
  check('comes back', !(await until((s) => !s.minimized)).minimized);

  // Real mouse input from here on. The logo is an empty area at every size.
  const px = (n: number) => Math.round(n * scale);
  const grip = [px(40), px(24)] as const;
  const drag = async (what: string, x: number, y: number, dx: number, dy: number) => {
    const before = native('state');
    if (native('drag', `@${[x, y, dx, dy].join()}`).covered) {
      check(`${what} (another window was in the way)`, false);
      return { before, after: before };
    }
    await sleep(300);
    return { before, after: native('state') };
  };
  let { before, after } = await drag('drags', ...grip, 80, 60);
  check(
    'moves by its empty areas',
    Math.abs(after.x - before.x - 80) <= 8 &&
      Math.abs(after.y - before.y - 60) <= 8 &&
      after.width === before.width,
    { before, after },
  );
  const over = await button(page, 'Key groups').boundingBox();
  if (!over) throw new Error('no button');
  ({ before, after } = await drag('button', px(over.x + 20), px(over.y + 15), 60, 60));
  check('does not move by a button', after.x === before.x && after.y === before.y, after);

  for (const [edge, x, y, dx, dy] of [
    ['right', before.width + 3, 400, 50, 0],
    ['bottom', 400, before.height + 3, 0, -40],
    ['left', -4, 400, 40, 0],
    ['top', 700, 2, 0, 30],
  ] as const) {
    ({ before, after } = await drag(edge, x, y, dx, dy));
    check(
      `resizes by the ${edge} edge`,
      dx !== 0 ? after.width !== before.width : after.height !== before.height,
      { before, after },
    );
  }

  await button(page, 'Close window').click();
  check('closes to the tray', !(await until((s) => !s.exists)).exists);
  await reopen();
  const again = await until((s) => s.visible === true);
  check('opens again without a native title bar', again.visible === true && again.resizable);
  check('without the welcome', (await page.getByRole('dialog').count()) === 0);

  check('Alt+F4 reaches the window', !native('altf4').covered);
  check('Alt+F4 closes to the tray', !(await until((s) => !s.exists)).exists);
  await browser.close().catch(() => undefined);
});
process.exit(failed > 0 ? 1 : 0);
