import path from 'node:path';
import { test } from 'node:test';
import { RuleTester } from 'eslint';
import { moduleBoundaries } from './module-boundaries.mjs';

const file = (name) => path.resolve('src', name);

test('modül sınırı kuralı', () => {
  new RuleTester().run('module-boundaries', moduleBoundaries, {
    valid: [
      { code: "import '../accounting';", filename: file('modules/treasury/a.js') },
      { code: "import '../accounting/index';", filename: file('modules/treasury/a.js') },
      { code: "import './repo/x';", filename: file('modules/treasury/a.js') },
      { code: "import './modules/health';", filename: file('app.js') },
      { code: "import 'pg';", filename: file('modules/treasury/a.js') },
    ],
    invalid: [
      {
        code: "import '../accounting/journal.repository';",
        filename: file('modules/treasury/a.js'),
        errors: [{ messageId: 'internal' }],
      },
      {
        code: "export * from '../../accounting/repo/x';",
        filename: file('modules/treasury/deep/a.js'),
        errors: [{ messageId: 'internal' }],
      },
      {
        code: "import './modules/health/health.service';",
        filename: file('app.js'),
        errors: [{ messageId: 'internal' }],
      },
    ],
  });
});
