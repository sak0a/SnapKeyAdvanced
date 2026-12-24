import { expect, test } from '@playwright/test';
import { GERMAN } from '../../src/backend/mock/layouts';
import { clickTour } from './clickTour.ts';
import { open, sampleConfig } from './helpers';
import { Human } from './human.ts';

for (const [seed, width, height] of [
  [1, 1040, 680],
  [2, 820, 560],
  [3, 1040, 680],
] as const)
  test(`every human-like click counts (seed ${seed}, ${width}x${height})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    await open(page, sampleConfig(), { detected: GERMAN, frame: true });
    const human = new Human(page, seed);
    await clickTour(human, 4).finally(() => console.log(human.report()));
    expect(human.misses).toEqual([]);
  });
