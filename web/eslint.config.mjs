import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const config = [
  { ignores: ['.next/**', '.old/**', 'next-env.d.ts', 'test-results/**', 'playwright-report/**'] },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // wallet icons are data URLs handed over by the wallet; next/image has nothing to optimise
      '@next/next/no-img-element': 'off',
    },
  },
];

export default config;
