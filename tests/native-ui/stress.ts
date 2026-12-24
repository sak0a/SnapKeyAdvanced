/**
 * Click stress test against the real window. See README.md. Not part of CI.
 *
 *   node tests/native-ui/stress.ts [path to snapkey-advanced.exe] [rounds] [scale]
 */
import { clickTour } from '../ui/clickTour.ts';
import { Human } from '../ui/human.ts';
import { connect, DEFAULT_EXE, withFreshApp } from './app.ts';

const [exe = DEFAULT_EXE, rounds = '6', scale] = process.argv.slice(2);
let missed = 1;
await withFreshApp(exe, async () => {
  const { browser, page } = await connect();
  await page.keyboard.press('Escape'); // the welcome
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
  const human = new Human(page, 4);
  try {
    await clickTour(human, Number(rounds));
  } finally {
    console.log(human.report());
  }
  missed = human.misses.length;
  await browser.close();
});
process.exit(missed > 0 ? 1 : 0);
