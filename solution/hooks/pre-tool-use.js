// PreToolUse: blocks a rule that was already broken, asks the person before a rule is loosened,
// blocks a secret written into a file Claude Code reads back, and lets a plain `nsit` call run
// without a permission prompt. If anything goes wrong it blocks nothing: the action goes ahead
// with the normal permission prompt, and the person sees a one-line note.
const fs = require('node:fs');

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { before } = require('../lib/decide.js');
  const output = before(input);
  if (output) process.stdout.write(JSON.stringify(output));
} catch (error) {
  process.stdout.write(JSON.stringify({ systemMessage: `never-say-it-twice: rule check skipped (${error.code || error.name}).` }));
}
