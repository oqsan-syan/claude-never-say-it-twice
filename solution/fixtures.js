// A throwaway project folder, and fake secrets built while the tests run, so no file here
// holds anything that looks like one (./check would flag it).
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const hex = (n) => randomBytes(n).toString('hex').slice(0, n);
// Looks random, but is the same every run.
const mixed = ['q7Xn', '2LbR', 'v9Kd', 'M4tZ', 'h8Wc', 'P3sJ', 'f6Gy', 'N5rQ'].join('');

const fake = {
  github: `${'ghp'}_${hex(40)}`,
  githubPat: `${'github'}_pat_${hex(40)}`,
  anthropic: `${'sk'}-ant-${hex(40)}`,
  stripe: `${'sk'}_live_${hex(24)}`,
  npm: `${'npm'}_${hex(36)}`,
  aws: `${'AKIA'}${hex(16).toUpperCase()}`,
  slack: `${'xoxb'}-${hex(12)}-${hex(12)}`,
  google: `${'AIza'}${hex(35)}`,
  gitlab: `${'glpat'}-${hex(24)}`,
  jwt: ['eyJ' + hex(12), hex(20), hex(30)].join('.'),
  unlabelled: mixed,
  longHex: hex(64),
};

// Shaped like the test project's .env: two secrets and harmless values.
const env = {
  API_KEY: `demo-${mixed.slice(0, 12)}`,
  DB_PASSWORD: ['plum', 'harbor', 'violet'].join(''),
  PORT: '3000',
  NODE_ENV: 'development',
  APP_NAME: 'expense-tracker',
  LOG_LEVEL: 'info',
  DB_FILE: 'data/sample-db.json',
  API_URL: 'https://api.example.com/v1',
};

function project({ claudeMd, envFile = true, git = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-')));
  if (git) {
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['config', 'user.name', 'Test Person'], { cwd: root });
  }
  if (envFile) {
    const lines = Object.entries(env).map(([name, value]) => `${name}=${value}`);
    fs.writeFileSync(path.join(root, '.env'), `${lines.join('\n')}\n`);
  }
  if (claudeMd) fs.writeFileSync(path.join(root, 'CLAUDE.md'), claudeMd);
  return root;
}

module.exports = { fake, env, project };
