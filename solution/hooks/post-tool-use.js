// PostToolUse and PostToolUseFailure: an action that broke a rule has now run, so it is counted.
// The next attempt is blocked by PreToolUse. Tool output is never read or kept.
const fs = require('node:fs');

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { after } = require('../lib/decide.js');
  const output = after(input);
  if (output) process.stdout.write(JSON.stringify(output));
} catch (error) {
  process.stdout.write(JSON.stringify({ systemMessage: `never-say-it-twice: a broken rule could not be counted (${error.code || error.name}).` }));
}
