// Core ESLint rules only: @eslint/js and globals are not installed, so the
// recommended preset and global lists are declared here explicitly.
const sharedGlobals = {
  console: 'readonly',
  fetch: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  AbortController: 'readonly',
  Response: 'readonly',
  Request: 'readonly',
  Headers: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  atob: 'readonly',
  btoa: 'readonly',
  structuredClone: 'readonly',
};

const nodeGlobals = {
  ...sharedGlobals,
  require: 'readonly',
  module: 'writable',
  exports: 'writable',
  process: 'readonly',
  __dirname: 'readonly',
  __filename: 'readonly',
  Buffer: 'readonly',
  global: 'readonly',
  setImmediate: 'readonly',
};

const browserGlobals = {
  ...sharedGlobals,
  window: 'readonly',
  document: 'readonly',
  localStorage: 'readonly',
  firebase: 'readonly',
  alert: 'readonly',
};

const correctnessRules = {
  'constructor-super': 'error',
  'for-direction': 'error',
  'getter-return': 'error',
  'no-async-promise-executor': 'error',
  'no-case-declarations': 'error',
  'no-compare-neg-zero': 'error',
  'no-cond-assign': 'error',
  'no-const-assign': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-debugger': 'error',
  'no-dupe-args': 'error',
  'no-dupe-else-if': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-empty-pattern': 'error',
  'no-ex-assign': 'error',
  'no-fallthrough': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-invalid-regexp': 'error',
  'no-irregular-whitespace': ['error', { skipComments: true }],
  'no-loss-of-precision': 'error',
  'no-self-assign': 'error',
  'no-setter-return': 'error',
  'no-sparse-arrays': 'error',
  'no-this-before-super': 'error',
  'no-undef': 'error',
  'no-unreachable': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  'no-useless-catch': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
};

module.exports = [
  {
    files: ['scripts/**/*.js', 'api/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: nodeGlobals },
    rules: correctnessRules,
  },
  {
    files: ['scripts/migrate-to-firestore.js'],
    languageOptions: { sourceType: 'script', globals: browserGlobals },
  },
  {
    files: ['js/admin-*.js', 'js/referee*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...sharedGlobals, crypto: 'readonly' } },
    // Top-level functions are the file's public surface: admin.html calls them as globals.
    rules: { ...correctnessRules, 'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none' }] },
  },
  {
    files: ['middleware.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        ...sharedGlobals,
        crypto: 'readonly',
        TextEncoder: 'readonly',
        process: 'readonly',
      },
    },
    rules: correctnessRules,
  },
];
