import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { goTo, key, open, sampleConfig } from './helpers';

test('creates a binding with the mouse, then undoes and redoes it', async ({ page }) => {
  await open(page);
  await key(page, 'KeyA').click();
  await key(page, 'KeyB').click();
  await page.getByRole('button', { name: 'Add binding' }).click();
  await expect(key(page, 'KeyA')).toHaveAccessibleName('A key, mapped to B, in group Horizontal');
  await expect(page.getByRole('row')).toHaveCount(2);

  await page.keyboard.press('Control+z');
  await expect(page.getByText('No bindings in this profile yet')).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Undone: Add binding A → B');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.keyboard.press('Control+y');
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect
    .poll(() => page.evaluate(() => window.__snapkeyMock?.saved.profiles[0]?.bindings.length))
    .toBe(1);
});

test('creates a binding with the keyboard only', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Tab');
  await expect(page.getByText('Skip to main content')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  // Profile select, undo, redo, then the board as a single tab stop.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(key(page, 'Escape')).toBeFocused();
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'Enter'])
    await page.keyboard.press(k);
  await expect(key(page, 'KeyA')).toHaveAttribute('data-mark', 'from');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(key(page, 'KeyS')).toHaveAttribute('data-mark', 'to');

  const add = page.getByRole('button', { name: 'Add binding' });
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    if (await add.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(key(page, 'KeyA')).toHaveAccessibleName(/mapped to S/);
});

test('reaches every view with the keyboard', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Tab');
  for (const name of [
    'Bindings',
    'Groups',
    'Test bench',
    'Profiles',
    'Remapping',
    'Settings',
    'About',
  ]) {
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  }
});

test('captures a pressed key by position and Escape cancels', async ({ page }) => {
  await open(page);
  const capture = page.getByRole('button', { name: 'Press a key', exact: true });
  await capture.click();
  await page.keyboard.press('Tab');
  await expect(key(page, 'Tab')).toHaveAttribute('data-mark', 'from');
  await capture.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText('Key capture cancelled');
  await expect(key(page, 'Tab')).toHaveAttribute('data-mark', 'from');
  await capture.click();
  await page.keyboard.press('KeyK');
  await expect(key(page, 'KeyK')).toHaveAttribute('data-mark', 'to');
});

test('shows validation inline and blocks invalid bindings', async ({ page }) => {
  await open(page, sampleConfig());
  await key(page, 'KeyA').click();
  await key(page, 'KeyA').click();
  await expect(page.getByRole('alert')).toHaveText('A key cannot be mapped to itself.');
  await expect(page.getByRole('button', { name: 'Add binding' })).toBeDisabled();
  await page.keyboard.press('Escape');

  // Swapping with a key that is already mapped conflicts with its binding.
  await page.getByLabel('Swap both keys').check();
  await key(page, 'KeyA').click();
  await key(page, 'KeyJ').click();
  await expect(page.getByRole('alert')).toHaveText('This key already has an enabled binding.');
});

test('edits, disables and deletes a binding', async ({ page }) => {
  await open(page, sampleConfig());
  await key(page, 'KeyJ').click();
  await key(page, 'KeyH').click();
  await page.getByRole('button', { name: 'Save change' }).click();
  await expect(key(page, 'KeyJ')).toHaveAccessibleName(/mapped to H/);
  await page.getByRole('switch', { name: 'Enable J to H' }).click();
  await expect(key(page, 'KeyJ')).toHaveAccessibleName(/mapped to H \(off\)/);
  await page.getByRole('button', { name: 'Delete J to H' }).click();
  await expect(key(page, 'KeyJ')).toHaveAccessibleName('J key');
});

test('creates, edits and deletes groups', async ({ page }) => {
  await open(page);
  await goTo(page, 'Groups');
  await expect(page.getByText('never applied to live input')).toBeVisible();
  await page.getByRole('button', { name: 'New group' }).click();
  const create = page.getByRole('button', { name: 'Create group' });
  await expect(create).toBeDisabled();
  await key(page, 'KeyA').click();
  await expect(page.getByRole('alert')).toHaveText('A is already in group Horizontal.');
  await key(page, 'KeyJ').click();
  await key(page, 'KeyL').click();
  await page.getByLabel('Name').fill('Lean');
  await create.click();
  await expect(key(page, 'KeyJ')).toHaveAccessibleName(/in group Lean/);

  await page.getByRole('radio', { name: 'Neutral' }).check();
  await page.getByRole('radio', { name: 'Teal' }).check();
  await key(page, 'KeyL').click();
  await expect(page.getByRole('alert')).toContainText('at least 2 keys');
  await key(page, 'KeyK').click();
  await page.getByLabel('Name').fill('Tilt');
  await page.getByLabel('Name').press('Enter');
  await expect(key(page, 'KeyK')).toHaveAccessibleName(/in group Tilt/);
  await expect
    .poll(() => page.evaluate(() => window.__snapkeyMock?.saved.profiles[0]?.groups[2]))
    .toMatchObject({
      name: 'Tilt',
      keys: ['KeyJ', 'KeyL', 'KeyK'],
      resolution: 'neutral',
      color: 3,
    });

  await page.getByRole('button', { name: 'Delete group' }).click();
  await expect(key(page, 'KeyJ')).toHaveAccessibleName('J key');
});

test.describe('test bench', () => {
  test('reads nothing before Start and resolves held keys after', async ({ page }) => {
    await open(page);
    await goTo(page, 'Test bench');
    await page.keyboard.press('KeyA');
    await page.keyboard.press('KeyD');
    await expect(page.getByTestId('history-count')).toHaveText('0');

    await page.getByRole('button', { name: 'Start test' }).click();
    await page.keyboard.down('KeyA');
    await page.keyboard.down('KeyD');
    await expect(key(page, 'KeyA')).toHaveAccessibleName(/pressed, suppressed/);
    await expect(key(page, 'KeyD')).toHaveAccessibleName(/pressed, output active/);
    await expect(page.getByText('Horizontal: D wins')).toBeVisible();
    await page.keyboard.up('KeyD');
    await expect(key(page, 'KeyA')).toHaveAccessibleName(/output active/);
    await page.keyboard.up('KeyA');
    await expect(page.getByTestId('history-count')).toHaveText('4');
  });

  test('keeps Tab in the test, stops on double Escape', async ({ page }) => {
    await open(page);
    await goTo(page, 'Test bench');
    await page.getByRole('button', { name: 'Start test' }).click();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('history-count')).toHaveText('2');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Stop test' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Start test' })).toBeFocused();
    const count = await page.getByTestId('history-count').textContent();
    await page.keyboard.press('KeyQ');
    await expect(page.getByTestId('history-count')).toHaveText(count ?? '');
  });

  test('stops when focus leaves and with the Stop button', async ({ page }) => {
    await open(page);
    await goTo(page, 'Test bench');
    await page.getByRole('button', { name: 'Start test' }).click();
    await page.getByRole('heading', { name: 'Right now' }).click();
    await expect(page.getByRole('button', { name: 'Start test' })).toBeVisible();
    await page.getByRole('button', { name: 'Start test' }).click();
    await page.getByRole('button', { name: 'Stop test' }).click();
    await expect(page.getByText('Your keyboard is not being read.')).toBeVisible();
  });

  test('caps, clears and wipes the history', async ({ page }) => {
    await open(page);
    await goTo(page, 'Test bench');
    await page.getByRole('button', { name: 'Start test' }).click();
    for (let i = 0; i < 105; i++) await page.keyboard.press('KeyJ');
    await expect(page.getByTestId('history-count')).toHaveText('200');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByTestId('history-count')).toHaveText('0');

    await key(page, 'KeyJ').click();
    await expect(page.getByTestId('history-count')).toHaveText('2');
    await goTo(page, 'Bindings');
    await goTo(page, 'Test bench');
    await expect(page.getByTestId('history-count')).toHaveText('0');
  });

  test('latches with Shift-click and plays scenarios', async ({ page }) => {
    await open(page);
    await goTo(page, 'Test bench');
    await key(page, 'KeyA').click({ modifiers: ['Shift'] });
    await expect(key(page, 'KeyA')).toHaveAccessibleName(/held down, output active/);
    await key(page, 'KeyD').click({ modifiers: ['Shift'] });
    await expect(key(page, 'KeyA')).toHaveAccessibleName(/held down, suppressed/);
    await key(page, 'KeyA').click();
    await expect(key(page, 'KeyA')).toHaveAccessibleName('A key, in group Horizontal');

    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByLabel('Scenario').selectOption('Swap binding');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.getByText('Uses a sample setup')).toBeVisible();
    await expect(page.getByTestId('history-count')).toHaveText('8');
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  });

  test('refuses keyboard capture while remapping is on', async ({ page }) => {
    await open(page);
    await goTo(page, 'Test bench');
    await page.getByRole('button', { name: 'Start test' }).click();
    await page.evaluate(() => window.__snapkeyMock?.emit({ state: 'running' }));
    await expect(page.getByRole('button', { name: 'Start test' })).toBeDisabled();
    await page.getByRole('button', { name: 'Turn remapping off' }).click();
    await expect(page.getByRole('button', { name: 'Start test' })).toBeEnabled();
  });
});

test('imports a version 3 file after showing the report', async ({ page }) => {
  await open(page, sampleConfig());
  await goTo(page, 'Profiles');
  await page.getByRole('button', { name: 'Paste JSON' }).click();
  await page.getByLabel('Configuration JSON').fill(readFileSync('legacy/config.json', 'utf8'));
  await page.getByRole('button', { name: 'Check' }).click();
  const dialog = page.getByRole('dialog', { name: 'Review import' });
  await expect(dialog).toContainText('version 3.0.0');
  await expect(dialog).toContainText('Movement Keys 1, Movement Keys 2');
  await expect(dialog).toContainText('randomized delays are intentionally not carried over');
  // Nothing is applied before the confirmation.
  expect(await page.evaluate(() => window.__snapkeyMock?.saveCount)).toBe(0);
  await dialog.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.getByRole('radio')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('radio')).toHaveCount(3);
});

test('lists import problems with their paths', async ({ page }) => {
  await open(page);
  await goTo(page, 'Profiles');
  await page.getByRole('button', { name: 'Paste JSON' }).click();
  const bad = sampleConfig();
  Object.assign(bad.profiles[0]?.bindings[0] ?? {}, { to: 'KeyÄ' });
  await page.getByLabel('Configuration JSON').fill(JSON.stringify(bad));
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByRole('alert')).toContainText('/profiles/0/bindings/0/to');
});

test('manages profiles', async ({ page }) => {
  await open(page);
  await goTo(page, 'Profiles');
  await expect(page.getByLabel('The last profile cannot be deleted')).toBeDisabled();
  await page.getByRole('button', { name: 'New profile' }).click();
  await expect(page.getByLabel('Profile name')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Work');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Rename Work' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('zzz');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Rename Work' })).toBeFocused();

  await page.getByRole('radio', { name: /Work/ }).check();
  await expect(page.getByRole('radio', { name: /Work/ })).toBeFocused();
  await expect(page.locator('.profile-select select')).toHaveValue(/^p-/);
  await page.getByRole('button', { name: 'Duplicate Work' }).click();
  await expect(page.getByRole('radio')).toHaveCount(3);
  await page.getByRole('button', { name: 'Delete Work', exact: true }).click();
  await page.getByRole('button', { name: 'Delete profile' }).click();
  await expect(page.getByRole('radio')).toHaveCount(2);

  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('button', { name: 'Reset everything' }).click();
  await expect(page.getByRole('radio')).toHaveCount(1);
  await expect(page.getByRole('status')).toHaveText('Reset to defaults');
});

test('asks for consent once before live remapping, dialog keeps focus', async ({ page }) => {
  await open(page, sampleConfig());
  await goTo(page, 'Remapping');
  const turnOn = page.getByRole('button', { name: 'Turn on' });
  await turnOn.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('low-level keyboard hook');
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(turnOn).toBeFocused();
  await expect(page.getByText('Remapping off')).toBeVisible();

  await turnOn.click();
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Remapping on, 3 bindings')).toBeVisible();
  await page.getByRole('button', { name: 'Turn off' }).click();
  await turnOn.click();
  await expect(page.getByText('Remapping on, 3 bindings')).toBeVisible();
});

test('applies and removes the system-wide remap with consent', async ({ page }) => {
  await open(page, sampleConfig());
  await goTo(page, 'Remapping');
  await page.getByRole('button', { name: 'Apply 3 bindings' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('No system-wide remaps.')).toBeVisible();
  await page.getByRole('button', { name: 'Apply 3 bindings' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Restart Windows for the latest change')).toBeVisible();
  await page.getByRole('button', { name: 'Remove from Windows' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('No system-wide remaps.')).toBeVisible();
});

test('switches theme, layout and motion', async ({ page }) => {
  await open(page, sampleConfig());
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await goTo(page, 'Settings');
  await page.getByRole('radio', { name: 'Light' }).check();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(html).toHaveCSS('color-scheme', 'light');
  await page.getByRole('radio', { name: 'QWERTZ' }).check();
  await page.getByRole('group', { name: 'Reduce motion' }).getByLabel('On').check();
  await expect(html).toHaveAttribute('data-motion', 'reduced');
  await goTo(page, 'Bindings');
  await expect(key(page, 'KeyY')).toHaveAccessibleName('Z key');
  await expect(key(page, 'IntlBackslash')).toBeVisible();
  // The backslash key next to the L-shaped Enter must stay fully clickable.
  await key(page, 'Backslash').click({ position: { x: 28, y: 10 } });
  await expect(key(page, 'Backslash')).toHaveAttribute('data-mark', 'from');
});

test('makes no network requests beyond its own files', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:1421/')) foreign.push(r.url());
  });
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await open(page);
  for (const v of ['Groups', 'Test bench', 'About'] as const) await goTo(page, v);
  expect(foreign).toEqual([]);
  // Includes violations of the content security policy.
  expect(errors).toEqual([]);
});
