import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { Theme } from '../../src/domain/types';
import { GERMAN } from '../../src/backend/mock/layouts';
import { goTo, key, open, sampleConfig, VIEWS } from './helpers';

const THEMES = ['dark', 'light'] as const;

function seed(theme: Theme) {
  const config = sampleConfig();
  config.settings.theme = theme;
  config.settings.reducedMotion = 'on';
  return config;
}

/** Bring a view into a state worth checking instead of its idle one. */
async function stage(page: Page, view: (typeof VIEWS)[number]): Promise<void> {
  await goTo(page, view);
  if (view === 'Bindings') {
    await key(page, 'KeyA').click();
    await key(page, 'KeyB').click();
  }
  if (view === 'Test bench') {
    await key(page, 'KeyJ').click();
    await key(page, 'KeyA').click({ modifiers: ['Shift'] });
    await key(page, 'KeyD').click({ modifiers: ['Shift'] });
    await expect(page.getByTestId('history-count')).toHaveText('4');
  }
}

for (const theme of THEMES) {
  for (const view of VIEWS) {
    test(`${view} is accessible in ${theme}`, async ({ page }) => {
      await open(page, seed(theme));
      await stage(page, view);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join('\n')}`);
      expect(serious).toEqual([]);
    });
  }

  test(`dialogs are accessible in ${theme}`, async ({ page }) => {
    await open(page, seed(theme));
    await goTo(page, 'Remapping');
    await page.getByRole('button', { name: 'Turn on' }).click();
    const { violations } = await new AxeBuilder({ page }).include('dialog').analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });

  test(`command palette is accessible in ${theme}`, async ({ page }) => {
    await open(page, seed(theme));
    await page.keyboard.press('Control+k');
    const { violations } = await new AxeBuilder({ page }).include('dialog').analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });

  test(`Remapping is accessible in ${theme} while on`, async ({ page }) => {
    await open(page, seed(theme));
    await page.evaluate(() => window.__snapkeyMock?.emit({ state: 'running' }));
    await goTo(page, 'Remapping');
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });

  test(`screenshots in ${theme}`, async ({ page }) => {
    await open(page, seed(theme), { detected: GERMAN });
    for (const view of VIEWS) {
      await stage(page, view);
      await page.mouse.move(0, 0);
      const file = `${view.toLowerCase().replace(' ', '-')}-${theme}.png`;
      await page.screenshot({ path: `docs/screenshots/${file}` });
    }
    if (theme !== 'dark') return;

    await goTo(page, 'Test bench');
    await page.getByRole('button', { name: 'Start test' }).click();
    for (const code of ['KeyJ', 'KeyA', 'KeyD', 'KeyL']) {
      await page.keyboard.down(code);
      if (code === 'KeyJ') await page.keyboard.up(code);
      await page.waitForTimeout(60);
    }
    await expect(page.getByTestId('history-count')).toHaveText('5');
    await page.screenshot({ path: 'docs/screenshots/test-bench-active-dark.png' });
    await goTo(page, 'Bindings');
    await page.keyboard.press('Control+k');
    await page.screenshot({ path: 'docs/screenshots/command-palette-dark.png' });
  });
}

for (const [width, height] of [
  [820, 560],
  [1040, 680],
  [1600, 1000],
] as const) {
  test(`fits ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, seed('dark'));
    for (const view of VIEWS) {
      await stage(page, view);
      const overflow = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html, main, .view, .lower, .composer, .form, .groups-side, .test-controls, .signal-panel, .topbar, .head, .engine, .block',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => `${el.tagName}.${el.className}`),
      );
      expect(overflow, view).toEqual([]);
      if (view === 'Bindings' || view === 'Groups' || view === 'Test bench') {
        await expect(page.getByTestId('board')).toBeInViewport({ ratio: 1 });
        for (const code of ['Escape', 'ControlLeft', 'NumpadEnter'])
          await expect(key(page, code)).toBeInViewport({ ratio: 1 });
      }
    }
  });
}
