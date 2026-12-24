import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'target',
      'crates',
      'src-tauri',
      'legacy',
      'test-results',
      'playwright-report',
      '.github',
      'scripts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  reactHooks.configs.flat['recommended-latest'],
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      // Typed text must never be read anywhere in the app: physical codes only.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[object.name=/^(e|ev|event)$/][property.name=/^(key|keyCode|charCode|which)$/]',
          message: 'Use event.code (physical key). event.key can contain typed text.',
        },
      ],
      'no-console': 'error',
    },
  },
);
