/** DEV/TEST ONLY. Example answers of `detect_keyboard_layout`. */
import type { DetectedLayout, KeyCode } from '../../domain/types';

const CODES = [
  'Backquote',
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => `Digit${d}`),
  'Minus',
  'Equal',
  ...[...'QWERTYUIOP'].map((c) => `Key${c}`),
  'BracketLeft',
  'BracketRight',
  'Backslash',
  ...[...'ASDFGHJKL'].map((c) => `Key${c}`),
  'Semicolon',
  'Quote',
  'IntlBackslash',
  ...[...'ZXCVBNM'].map((c) => `Key${c}`),
  'Comma',
  'Period',
  'Slash',
];

const legends = (labels: string): Record<KeyCode, string> =>
  Object.fromEntries([...labels].map((label, i) => [CODES[i] as string, label]));

export const GERMAN: DetectedLayout = {
  id: '00000407',
  name: 'German',
  family: 'qwertz',
  legends: legends('^1234567890ß´qwertzuiopü+#asdfghjklöä<yxcvbnm,.-'),
};

export const US_ENGLISH: DetectedLayout = {
  id: '00000409',
  name: 'US English',
  family: 'qwerty',
  legends: legends("`1234567890-=qwertyuiop[]\\asdfghjkl;'\\zxcvbnm,./"),
};

/** Not one of the three families, so it only works through the detected legends. */
export const DVORAK: DetectedLayout = {
  id: '00010409',
  name: 'US Dvorak',
  family: null,
  legends: legends("`1234567890[]',.pyfgcrl/=\\aoeuidhtns-\\;qjkxbmwvz"),
};
