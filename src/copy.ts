/**
 * Everything the UI says about where key groups apply, in one place. Key groups always run in
 * the Test bench. On a real keyboard they act only in the apps the user allows with an App rule
 * (`applyGroups`). Keep these texts honest and in step with App rules.
 */
export const GROUPS_COPY = {
  /** Next to titles, and wherever a group is shown as winning or not applied. */
  tag: 'Live only in apps you allow',
  /** Under the title of Key groups. */
  purpose:
    'Choose which key wins when opposing keys, like A and D, are both held. Key groups always run in the Test bench, and act on your real keyboard only in the apps you allow in App rules.',
  /** The line about key groups where remapping is previewed, when none is applied live. */
  remapping: 'Key groups: live only in the apps you allow in App rules',
  /** In the consent dialog of live remapping. */
  consent:
    'It changes keys one for one. Key groups act live only in the apps you allow in App rules. There are no timing changes, randomization or automated input.',
  welcome: {
    panel:
      'When opposing keys are held together, which one wins? You choose the rule. It runs in the Test bench, and on your real keyboard in the apps you allow in App rules.',
    /** The bold sentence, then the rest. */
    statement:
      'Key groups always run in the Test bench; on your real keyboard only where you allow it.',
    details:
      'Choosing a winner between opposing keys, also known as “Snap Tap” or SOCD last-input priority, runs in the Test bench. On your real keyboard it acts only in the apps you turn it on for in App rules.',
  },
} as const;

/** What is said about remaps, and must stay true next to the above. */
export const REMAPS_COPY = {
  purpose:
    'Make one key act as another. It works on your real keyboard only while remapping is on.',
  welcome:
    'One key acts as another. Applied to your real keyboard, and only while remapping is on. It starts off.',
} as const;

/** The App rules view and its help, in one place. */
export const APP_RULES_COPY = {
  purpose:
    'Choose what SnapKey does in specific apps. Add an app by its program file name, then block SnapKey there or run a profile — and optionally let that profile’s key groups act on your real keyboard while that app is in front.',
  steps: [
    'Add an app by its program file name, like game.exe.',
    'Block SnapKey there, or run a profile.',
    'For a profile, optionally let its key groups act live in that app.',
  ],
  /** The fallback for apps with no rule. */
  noRule: 'Apps with no rule use your active profile’s remaps only.',
  /** The "apply key groups live" toggle, explained. */
  applyGroups:
    'Opposing-key resolution (key groups) acts on your real input while this app is in front.',
} as const;

export const NO_GAME_CLAIMS =
  'SnapKey makes no claim that it works with online games or is safe from bans, and it does not hide that its input is injected. Check the rules of each game.';
