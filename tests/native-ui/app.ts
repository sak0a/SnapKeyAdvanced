import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';

const PORT = 9222;
const NAME = 'snapkey-advanced.exe';
export const DEFAULT_EXE = join('target', 'release', NAME);
const config = join(process.env.APPDATA ?? '', 'com.sak0a.snapkeyadvanced', 'config.json');
const backup = `${config}.stress-backup`;

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function quit(): void {
  try {
    execFileSync('taskkill', ['/F', '/T', '/IM', NAME], { stdio: 'ignore' });
  } catch {
    // It was not running.
  }
}

/** Starts the app, or asks the running one for its window. */
export function launch(exe: string): void {
  spawn(exe, {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    },
  }).unref();
}

export async function connect(): Promise<{ browser: Browser; page: Page }> {
  for (let i = 0; i < 40; i++) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
      const page = browser.contexts()[0]?.pages()[0];
      if (page) {
        await page.getByRole('heading', { level: 1 }).waitFor();
        return { browser, page };
      }
      await browser.close();
    } catch {
      // Not there yet.
    }
    await sleep(250);
  }
  throw new Error('The window did not open its debugging port');
}

/** Runs `test` on a fresh configuration and puts the previous one back afterwards. */
export async function withFreshApp(exe: string, test: () => Promise<void>): Promise<void> {
  if (existsSync(backup))
    throw new Error(`${backup} is left from an earlier run. Restore it first.`);
  quit();
  await sleep(500);
  const had = existsSync(config);
  if (had) copyFileSync(config, backup);
  rmSync(config, { force: true });
  try {
    launch(exe);
    await test();
  } finally {
    quit();
    await sleep(500);
    rmSync(config, { force: true });
    if (had) {
      copyFileSync(backup, config);
      rmSync(backup);
    }
  }
}
