/**
 * Click stress test against the real window. See README.md. Not part of CI.
 *
 *   node tests/native-ui/stress.ts [path to snapkey-advanced.exe] [rounds] [scale] [screenshot]
 */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { clickTour } from '../ui/clickTour.ts';
import { Human } from '../ui/human.ts';

const PORT = 9222;
const NAME = 'snapkey-advanced.exe';
const [exe = join('target', 'release', NAME), rounds = '6', scale, shot] = process.argv.slice(2);
const config = join(process.env.APPDATA ?? '', 'com.sak0a.snapkeyadvanced', 'config.json');
const backup = `${config}.stress-backup`;

const quit = () => {
  try {
    execFileSync('taskkill', ['/F', '/T', '/IM', NAME], { stdio: 'ignore' });
  } catch {
    // It was not running.
  }
};
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    } catch {
      await sleep(250);
    }
  }
  throw new Error('The window did not open its debugging port');
}

if (existsSync(backup)) throw new Error(`${backup} is left from an earlier run. Restore it first.`);
quit();
await sleep(500);
const had = existsSync(config);
if (had) copyFileSync(config, backup);
rmSync(config, { force: true });
let missed: number;
try {
  spawn(exe, {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    },
  }).unref();
  const browser = await connect();
  const page = browser.contexts()[0]?.pages()[0] as Page;
  await page.getByRole('heading', { level: 1 }).waitFor();
  const cdp = await page.context().newCDPSession(page);
  // Lays the page out as on a display with this scaling, whatever the real one has.
  if (scale)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1040,
      height: 680,
      deviceScaleFactor: Number(scale),
      mobile: false,
    });
  console.log(await page.evaluate(() => `${innerWidth}x${innerHeight} @${devicePixelRatio}`));
  if (shot) {
    await sleep(1500);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(shot, Buffer.from(data, 'base64'));
  }
  const human = new Human(page, 4);
  try {
    await clickTour(human, Number(rounds));
  } finally {
    console.log(human.report());
  }
  missed = human.misses.length;
  await browser.close();
} finally {
  quit();
  await sleep(500);
  rmSync(config, { force: true });
  if (had) {
    copyFileSync(backup, config);
    rmSync(backup);
  }
}
process.exit(missed > 0 ? 1 : 0);
