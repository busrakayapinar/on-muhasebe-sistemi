import js from '@eslint/js';
import next from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { moduleBoundaries } from './tools/eslint/module-boundaries.mjs';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/.next/**', '**/.venv/**', '**/next-env.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      'no-console': 'error',
      // Para hesabında kayan nokta yasak: Decimal yardımcıları kullanılmalı.
      'no-restricted-globals': ['error', 'parseFloat'],
      'no-restricted-properties': ['error', { object: 'Number', property: 'parseFloat' }],
    },
  },
  {
    files: ['load/scenario.js'],
    // k6'nın kendi genel değişkenleri.
    languageOptions: { globals: { open: 'readonly', __ENV: 'readonly', __VU: 'readonly' } },
  },
  {
    files: ['apps/api/src/**/*.ts'],
    plugins: { local: { rules: { 'module-boundaries': moduleBoundaries } } },
    rules: { 'local/module-boundaries': 'error' },
  },
  {
    // ADR-002: ham veritabanı bağlantısı yalnızca altyapı klasöründe kurulur.
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/infrastructure/database/**'],
    rules: { 'no-restricted-imports': ['error', { paths: ['pg'] }] },
  },
  {
    // ADR-011: asistan SQL yazamaz ve veritabanına erişemez; yalnızca rapor servislerini çağırır.
    files: ['apps/api/src/modules/assistant/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^(pg|drizzle-orm)(/|$)|infrastructure/database' }] },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { '@next/next': next, 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    settings: { next: { rootDir: 'apps/web' } },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs['core-web-vitals'].rules,
      '@next/next/no-html-link-for-pages': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
);
