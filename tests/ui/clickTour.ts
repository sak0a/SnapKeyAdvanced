import type { Locator } from '@playwright/test';
import type { Human } from './human.ts';

const LETTERS = 'QERTZUIOPFGHKXCVBNM'.split('').map((c) => `Key${c}`);

/**
 * Clicks through every view the way a person would and checks that each click did its job.
 * Works against the browser build and the real window; it never turns remapping on.
 */
export async function clickTour(human: Human, rounds: number): Promise<void> {
  const { page, pick } = human;
  const button = (name: string | RegExp, exact = true): Locator =>
    page.getByRole('button', { name, exact }).first();
  const key = (code: string) => page.locator(`[data-code="${code}"]`);
  const has = (code: string, attribute: string, value: string) => async () =>
    (await key(code).getAttribute(attribute)) === value;
  const shown = (l: Locator) => () => l.isVisible();
  const hidden = (l: Locator) => async () => !(await l.isVisible());
  const checked = (l: Locator) => () => l.isChecked();
  const count = async (l: Locator) => Number(await l.textContent());
  const navigation = page.getByRole('navigation');
  const goTo = async (name: string) => {
    const entry = navigation.getByRole('button', { name });
    const there = async () =>
      (await page.getByRole('heading', { level: 1 }).textContent()) === name;
    await human.click(`nav ${name}`, entry, there);
    // Carry on after a miss.
    if (!(await there())) await entry.click();
  };
  const rows = page.getByRole('list', { name: 'Remaps' }).getByRole('listitem');
  const more = async (l: Locator, by: number) => {
    const before = await l.count();
    return async () => (await l.count()) === before + by;
  };
  const cancelDialog = async (what: string) => {
    const dialog = page.getByRole('dialog');
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    await human.click(`${what}: Cancel`, cancel, hidden(dialog));
    // Carry on after a miss.
    if (await dialog.isVisible()) await page.keyboard.press('Escape');
  };
  const reset = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(20);
  };

  for (let round = 0; round < rounds; round++) {
    /* Bindings: pick, add, edit, switch, delete, undo */
    await goTo('Remap keys');
    const free: string[] = [];
    for (const code of LETTERS)
      if (!/mapped/.test((await key(code).textContent()) ?? '')) free.push(code);
    const from = pick(free);
    const to = pick(LETTERS.filter((c) => c !== from));
    await human.click(`key ${from}`, key(from), has(from, 'data-mark', 'from'));
    if (!(await has(from, 'data-mark', 'from')())) await reset();
    else {
      await human.click(`key ${to}`, key(to), has(to, 'data-mark', 'to'));
      const target = pick(LETTERS.filter((c) => c !== from && c !== to));
      await human.click(`key ${target}`, key(target), has(target, 'data-mark', 'to'));
      if (await has(target, 'data-mark', 'to')())
        await human.click('Add remap', button('Add remap'), await more(rows, 1));
      await reset();
    }
    await human.click('Press a key', button('Press a key'), shown(button(/^Cancel \(Esc\)/)));
    if (await button(/^Cancel \(Esc\)/).isVisible())
      await human.click('Cancel capture', button(/^Cancel \(Esc\)/), shown(button('Press a key')));
    await reset();
    for (let i = 0; i < 2 && (await rows.count()) > 0; i++) {
      const row = rows.nth(Math.floor(human.between(0, await rows.count())));
      const toggle = row.getByRole('switch');
      const was = await toggle.getAttribute('aria-checked');
      await human.click(
        'binding switch',
        toggle,
        async () => (await toggle.getAttribute('aria-checked')) !== was,
      );
      await human.click(
        'edit binding',
        row.getByRole('button', { name: /^Edit/ }),
        shown(button('Save change')),
      );
      await human.click('cancel edit', button('Cancel'), hidden(button('Save change')));
      await reset();
    }
    if ((await rows.count()) > 1) {
      const last = rows.last().getByRole('button', { name: /^Delete/ });
      await human.click('delete binding', last, await more(rows, -1));
      // The next click comes while the list is still moving and the toast slides in.
      await human.click('undo', button('Undo'), await more(rows, 1));
      await human.click('redo', button('Redo'), await more(rows, -1));
    }

    /* Groups */
    await goTo('Key groups');
    await human.click('New group', button('New group'), shown(button('Create group')));
    if (await button('Create group').isVisible()) {
      for (const code of [pick(LETTERS.slice(0, 9)), pick(LETTERS.slice(9))]) {
        const expected = (await key(code).getAttribute('data-mark')) ? null : 'member';
        await human.click(
          `group key ${code}`,
          key(code),
          async () => (await key(code).getAttribute('data-mark')) === expected,
        );
      }
      const chips = page.getByRole('button', { name: /^Remove / });
      if ((await chips.count()) > 0)
        await human.click('remove key chip', chips.last(), await more(chips, -1));
      await human.click('cancel group', button('Cancel'), hidden(button('Create group')));
      if (await button('Create group').isVisible()) await button('Cancel').click();
    }
    const groups = page.getByRole('list', { name: 'Key groups' }).getByRole('button');
    // Leaving a name field saves it, which must not cost the click that left it.
    const field = page.getByLabel('Name');
    await field.fill(`Group ${round}`);
    for (let i = 0; i < 2; i++) {
      const group = groups.nth((round + i) % Math.max(1, await groups.count()));
      await human.click(
        'group row',
        group,
        async () => (await group.getAttribute('aria-pressed')) === 'true',
      );
    }
    for (const name of [
      pick(['Neither', 'First pressed']),
      'Last pressed',
      pick([/Teal/, /Pink/]),
    ]) {
      const radio = page.getByRole('radio', { name });
      await human.click(`radio ${String(name)}`, radio, checked(radio));
    }

    /* Test bench: every click is one press and one release */
    await goTo('Test bench');
    const history = page.getByTestId('history-count');
    for (let i = 0; i < 5; i++) {
      const code = pick([...LETTERS, 'Space', 'Enter', 'ArrowUp', 'Digit4', 'F5']);
      const before = await count(history);
      await human.click(
        `test key ${code}`,
        key(code),
        async () => (await count(history)) === before + 2,
      );
    }
    await human.click('Start test', button('Start test'), shown(button('Stop test')));
    await human.click('Stop test', button('Stop test'), shown(button('Start test')));
    await human.click('Play', button('Play'), shown(button('Stop')));
    if (await button('Stop').isVisible())
      await human.click('Stop', button('Stop'), shown(button('Play')));
    await human.click('Clear', button('Clear'), async () => (await count(history)) === 0);

    /* Help and window controls that do not end the tour */
    const steps = page.getByRole('list', { name: 'How to use this view' });
    await human.click('hide steps', button('Help'), hidden(steps));
    await human.click('show steps', button('Help'), shown(steps));
    // The real window is resized here, so it is put back right after.
    if (await button('Maximize window').isVisible()) {
      await human.click('maximize', button('Maximize window'), shown(button('Restore window')));
      await human.click('restore', button('Restore window'), shown(button('Maximize window')));
    }

    /* Profiles */
    await goTo('Profiles');
    await human.click('New profile', button('New profile'), shown(page.getByLabel('Profile name')));
    // The new profile's name field has the focus; this click also ends renaming.
    const names = page.getByRole('radio');
    const first = names.first();
    await human.click('profile card', first, checked(first));
    const remove = page.getByRole('button', { name: /^Delete / }).last();
    await human.click('delete profile', remove, shown(page.getByRole('dialog')));
    if (await page.getByRole('dialog').isVisible()) {
      const confirm = page.getByRole('dialog').getByRole('button', { name: 'Delete profile' });
      await human.click('confirm delete', confirm, hidden(page.getByRole('dialog')));
    }
    await human.click('Paste JSON', button('Paste JSON'), shown(page.getByRole('dialog')));
    if (await page.getByRole('dialog').isVisible()) await cancelDialog('paste');

    /* App rules: add, toggle live groups, switch action, delete */
    await goTo('App rules');
    const appRules = page.getByRole('list', { name: 'App rules' }).getByRole('listitem');
    const exe = `tour${round}.exe`;
    await page.getByLabel('Program file name').fill(exe);
    await human.click('Add rule', button('Add rule'), await more(appRules, 1));
    const ruleRow = appRules.filter({ hasText: exe }).first();
    if ((await ruleRow.count()) > 0) {
      const live = ruleRow.getByRole('switch', { name: 'Apply key groups live' });
      if (await live.isVisible()) {
        const was = await live.getAttribute('aria-checked');
        await human.click(
          'apply groups live',
          live,
          async () => (await live.getAttribute('aria-checked')) !== was,
        );
      }
      const block = ruleRow.getByRole('radio', { name: 'Block' });
      await human.click('rule to block', block, checked(block));
      const del = ruleRow.getByRole('button', { name: /^Delete the rule/ });
      await human.click('delete rule', del, await more(appRules, -1));
    }

    /* Remapping: only up to the consent dialogs */
    await goTo('Remapping');
    const on = button(/^Turn on/);
    if (await on.isEnabled()) {
      await human.click('Turn on', on, shown(page.getByRole('dialog')));
      if (await page.getByRole('dialog').isVisible()) await cancelDialog('consent');
    }

    /* Settings */
    await goTo('Settings');
    for (const [group, names] of [
      ['Theme', ['Light', 'Dark', 'System']],
      ['Keyboard layout', ['QWERTY', 'AZERTY', 'QWERTZ']],
    ] as const)
      for (const name of names) {
        const radio = page
          .getByRole('group', { name: group, exact: true })
          .getByRole('radio', { name, exact: true });
        await human.click(`radio ${name}`, radio, checked(radio));
      }
    for (const name of ['Keep running when closed', 'Timing diagnostics']) {
      const toggle = page.getByRole('switch', { name });
      const was = await toggle.getAttribute('aria-checked');
      await human.click(
        `switch ${name}`,
        toggle,
        async () => (await toggle.getAttribute('aria-checked')) !== was,
      );
    }

    /* Command palette, then three view changes in quick succession */
    await human.click('Search', button('Search commands'), shown(page.getByRole('dialog')));
    if (await page.getByRole('dialog').isVisible())
      await human.click(
        'palette About',
        page.getByRole('option', { name: /^About/ }),
        async () => (await page.getByRole('heading', { level: 1 }).textContent()) === 'About',
      );
    for (const name of ['Key groups', 'Settings', 'Profiles']) await goTo(name);
  }
}
