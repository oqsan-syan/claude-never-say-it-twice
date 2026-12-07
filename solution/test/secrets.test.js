const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGate } = require('../lib/secrets.js');
const { fake, env, project } = require('../fixtures.js');

const clean = createGate(project());

function hides(sentence, value) {
  const result = clean(sentence);
  assert.ok(!result.includes(value), `not hidden: ${sentence.replace(value, '<value>')}`);
  assert.ok(result.includes('[secret]'));
  assert.equal(clean(result), result, 'cleaning twice changes nothing more');
}

test('hides known key shapes without any label', () => {
  for (const [kind, value] of Object.entries(fake)) hides(`The bot posts with ${value} for now.`, value);
});

test('hides values from .env, whatever the sentence', () => {
  hides(`Staging runs with ${env.API_KEY} since the old one was revoked.`, env.API_KEY);
  hides(`Log in as admin using ${env.DB_PASSWORD}.`, env.DB_PASSWORD);
  hides(`nospace${env.API_KEY}nospace`, env.API_KEY);
});

test('hides assignments, URL logins and bearer tokens', () => {
  const value = ['blue', 'Kettle', '42'].join('');
  hides(`API_KEY=${value}`, value);
  hides(`export STRIPE_SECRET="${value}"`, value);
  hides(`Run it with SERVICE_AUTH=${value} npm start`, value);
  hides(`Config has password: ${value}`, value);
  hides(`{"clientSecret": "${value}"}`, value);
  hides(`Call it with --token=${value}`, value);
  hides(`env:DB_PASS=${value}`, value);
  hides(`Connect to ${'postgres'}://admin:${value}@db.internal/app`, value);
  hides(`Send "Authorization: Bearer ${value}${value}"`, value);
});

test('hides webhook URLs and credentials in a query string, keeping the host', () => {
  const { randomBytes } = require('node:crypto');
  const hex = (n) => randomBytes(n).toString('hex');
  const base62 = (n) => randomBytes(n).toString('base64').replace(/[^A-Za-z0-9]/g, 'x').slice(0, n);
  // Built at run time so no file here holds anything shaped like one (./check would flag it).
  const cases = [
    [`Deploy notifications go to https://${'hooks.slack'}.com/services/T${hex(4)}/B${hex(4)}/${hex(12)}, remember that.`, 'hooks.slack.com/services/[secret]'],
    [`Alerts: https://${'hooks.slack'}.com/services/T0${base62(8)}/B0${base62(8)}/${base62(24)}`, 'hooks.slack.com/services/[secret]'],
    [`Post to https://discord.com/api/webhooks/${'1234567890'}12345678/${base62(60)}`, 'discord.com/api/webhooks/[secret]'],
    [`Teams: https://acme.webhook.office.com/webhookb2/${hex(8)}-${hex(4)}@${hex(8)}/IncomingWebhook/${hex(16)}`, 'webhook.office.com/webhookb2/[secret]'],
    [`Zap: https://hooks.zapier.com/hooks/catch/${'123456'}/${base62(7)}9/`, 'hooks.zapier.com/hooks/[secret]'],
    [`Bot: https://api.telegram.org/bot${'1234567890'}:${base62(35)}/sendMessage`, 'api.telegram.org/bot[secret]'],
    [`CI calls https://ci.example.com/api/webhooks/${hex(10)}/trigger on merge.`, 'ci.example.com/api/webhooks/[secret]'],
    [`Use https://api.example.com/v1/report?token=${base62(10)}&day=1`, 'report?token=[secret]&day=1'],
    [`Signed links look like https://cdn.example.com/f.pdf?sig=${hex(8)}`, 'f.pdf?sig=[secret]'],
  ];
  for (const [sentence, kept] of cases) {
    const result = clean(sentence);
    assert.ok(result.includes(kept), `${result} should contain ${kept}`);
    assert.equal(clean(result), result, 'cleaning twice changes nothing more');
  }
  // A Telegram token with no URL.
  const telegram = `${'1234567890'}:${base62(35)}`;
  hides(`Notifications use ${telegram} for the bot.`, telegram);
  for (const sentence of [
    'Webhooks are handled in src/webhooks/stripe.js.',
    'The CI webhook is https://ci.example.com/hooks/build, it only starts a build.',
    'Docs: https://api.slack.com/messaging/webhooks',
    'Report URLs look like /reports?day=2026-12-01&page=2.',
  ]) assert.equal(clean(sentence), sentence);
});

test('hides a secret said in a sentence', () => {
  for (const [sentence, value] of [
    ['The database password is hunter2, ask Ana before changing it.', 'hunter2'],
    ['the password for the staging database is swordfish.', 'swordfish'],
    ['Password: correcthorse', 'correcthorse'],
    ['The release token is r3lease-bot-99', 'r3lease-bot-99'],
    ['The admin PIN is 4821.', '4821'],
    ['The staging server uses the key abc123def456, the old one was revoked.', 'abc123def456'],
    ['Our API key is Zx9qLm2Tt7w.', 'Zx9qLm2Tt7w'],
    ['Set the token to a8f3k2m9q1z7', 'a8f3k2m9q1z7'],
    ['Use s3cretPass9 as the password.', 's3cretPass9'],
    ['login: admin / Pa55word!', 'Pa55word!'],
    ['DB creds are admin:Kx72mmQz.', 'Kx72mmQz'],
  ]) {
    hides(sentence, value);
  }
});

test('hides a key with a note in brackets, passwords given to curl or mysql, and a password with no "is"', () => {
  const hex = ['9f86d081', '884c7d65', '9a2feaa0', 'c55ad015'].join('');
  const pass = ['Sw0rd', 'fish', '77'].join('');
  for (const [sentence, value] of [
    [`Our API key (staging): ${hex}`, hex],
    [`Our API key (staging) is ${hex}`, hex],
    [`Deploy with curl -u admin:${pass} https://ci.example.com/deploy`, pass],
    [`curl --user admin:${pass} https://ci.example.com`, pass],
    [`curl -s -uadmin:${pass} https://ci.example.com`, pass],
    [`mysql -u root --password ${pass} expenses`, pass],
    [`mysql -u root -p${pass} expenses`, pass],
    [`mysqldump -h db -p'${pass}' expenses`, pass],
    ['mysql -u root -ptulipfield expenses', 'tulipfield'],
    [`The staging password ${pass} works.`, pass],
    ['The db password hunter2 works.', 'hunter2'],
    ['For staging use password tulip.', 'tulip'],
    ['password tulip', 'tulip'],
  ]) {
    hides(sentence, value);
  }
  // The rest of the line is kept.
  assert.equal(clean(`Deploy with curl -u admin:${pass} https://ci.example.com/deploy`), 'Deploy with curl -u admin:[secret] https://ci.example.com/deploy');
  assert.equal(clean(`mysql -u root -p${pass} expenses`), 'mysql -u root -p[secret] expenses');
});

test('keeps commit hashes, other -p and -u options, and talk about passwords', () => {
  const hex = ['9f86d081', '884c7d65', '9a2feaa0', 'c55ad015'].join('');
  for (const sentence of [
    `Revert ${hex} before the release.`,
    'Run mkdir -p dist before the build.',
    'Use ssh -p 2222 deploy@staging.',
    'The server listens on PORT=3000.',
    'docker run -u 1000:1000 app',
    'mysql -u root -p expenses (it asks for the password)',
    'mysql -P3306 -h db expenses',
    'mysql -u root -p"$MYSQL_PWD" expenses',
    'curl -u "$CI_USER:$CI_TOKEN" https://ci.example.com',
    'curl -u admin: https://ci.example.com',
    'Run psql with --password (it prompts).',
    'Use docker login --password-stdin.',
    'Set a password first.',
    'Rotate the password monthly.',
    'Use the password manager.',
    'The password reset flow lives in src/auth/.',
    'Check password strength in signup.',
    'The password field must be masked.',
    'Ask Ana for the password.',
    'Use the API key (from vault).',
    'The key (for prod) is in vault.',
  ]) {
    assert.equal(clean(sentence), sentence);
  }
});

test('keeps harmless .env values readable', () => {
  for (const sentence of [
    'The server listens on PORT=3000.',
    'Use port 3000 locally.',
    'Set NODE_ENV=development before npm start.',
    'The app is called expense-tracker.',
    'LOG_LEVEL=info is the default, never debug in production.',
    'Tests read data/sample-db.json, no mocks.',
    'The API is at https://api.example.com/v1.',
  ]) {
    assert.equal(clean(sentence), sentence);
  }
});

const ordinary = {
  'file paths': [
    'Never edit `src/generated/`, run `npm run codegen`.',
    'Money helpers live in `src/money.js`.',
    'In test/, use the real sample DB file, no mocks.',
    'Key handling lives in src/auth/token-store.ts.',
    'auth: src/auth/index.js',
    'The signing key is loaded from config/keys/public.pem',
    'Do not touch src/components/UserProfileSettings2Panel.tsx',
    'Migrations live in db/migrations/20240101120000_add_users_table.sql',
    'Keep fixtures in test/fixtures/__snapshots__/monthly-report.snap',
  ],
  'branch names': [
    "Don't touch src/reports/ until branch redesign is merged.",
    'Work on feature/JIRA-1234-add-oauth2-login, not on main.',
    'Hotfixes go to release/2026-12-04-hotfix-2.',
    'Wait for dependabot/npm_and_yarn/lodash-4.17.21 to be merged.',
    'branch-merged:redesign',
    'The branch name is bugfix/token-refresh-401.',
  ],
  'commit hashes': [
    'The mocks broke in commit 3f2a9c1.',
    'Do not revert 9fceb02d0ae598e95dc970b74767f19372d61af8, it fixes the lockfile.',
    'Everything after f9f018d uses node:test.',
    'The key change was in commit e8f7318.',
  ],
  'package names': [
    'Use pnpm, not npm. npm rewrites the lockfile.',
    'Use @aws-sdk/client-s3 instead of aws-sdk.',
    'Pin typescript@5.4.2, newer versions break the build.',
    'Tests use node:test, not Jest.',
    'jsonwebtoken is banned; use jose.',
    // split, or ./check takes the middle of the name for a key
    `Use ${'task'}-management-service-runner-utils for jobs.`,
    'Password hashing uses bcrypt, secret rotation is monthly.',
  ],
  commands: [
    'Run `npm run seed` before `npm test`.',
    'Never run `git push --force origin main`.',
    'NODE_ENV=test node --test --test-concurrency=1',
    'Use `pnpm add dayjs`, never `npm install`.',
    'Build with `docker build -t app:2026.12 --platform=linux/amd64 .`',
    'Call useOAuth2TokenRefreshHandler before getUserById2FromCache.',
    'Set TOKEN_TTL=3600 and PASSWORD_MIN_LENGTH=12 in tests.',
    'Pass the token with --token=$GITHUB_TOKEN, never inline.',
    'Read it from process.env.API_KEY: const key = process.env.API_KEY',
    '\\bnpm (i|install|add)\\b',
    '(^|\\s)git\\s+push\\s+.*--force',
  ],
  'talk about secrets': [
    'The password is stored in 1Password.',
    'The API key is read from the environment, never committed.',
    'A token is required for every request.',
    'The primary key is id, and the sort key: createdAt.',
    'Never log the password: mask it first.',
    'The token expires after 15 minutes.',
    'Use argon2id as the password hash.',
    'Set the key to userId, not the index.',
    'The login page is in src/auth2/Login.jsx, sign in: src/auth/session.js',
    'The secret is to run codegen before the tests.',
    'Use the key prop on every list item in React.',
  ],
};

for (const [kind, sentences] of Object.entries(ordinary)) {
  test(`leaves ordinary rules with ${kind} unchanged`, () => {
    for (const sentence of sentences) assert.equal(clean(sentence), sentence);
  });
}
