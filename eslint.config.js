const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*', 'supabase/functions/*'] },
  {
    // expo-file-system's write, move and copy return before the file is there. Await them, or use the Sync ones (D81).
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExpressionStatement > CallExpression[callee.property.name=/^(write|move|copy)$/]',
          message: 'write, move and copy finish later: await them, or use writeSync, moveSync or copySync.',
        },
      ],
    },
  },
]);
