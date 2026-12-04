// SessionStart (startup, resume, clear, compact): how to save, and what was already agreed.
const fs = require('node:fs');
const { INSTRUCTIONS, sessionBrief } = require('../lib/brief.js');
const { openStore } = require('../lib/store.js');

function say(additionalContext) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  say(sessionBrief(openStore(input.cwd || process.cwd())));
} catch (error) {
  // A broken store is worth telling; its message never quotes the file.
  const problem = /rules\.json/.test(error.message) ? `\n\nTell the person: ${error.message}` : '';
  say(INSTRUCTIONS + problem);
}
