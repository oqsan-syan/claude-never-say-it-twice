// SessionStart (startup, resume, clear, compact): imports CLAUDE.md, then tells Claude how to save
// and what was already agreed.
const fs = require('node:fs');
const { INSTRUCTIONS, sessionBrief } = require('../lib/brief.js');
const { openStore } = require('../lib/store.js');
const { importClaudeMd } = require('../lib/claude-md.js');

function say(additionalContext) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
}

try {
  require('../lib/lessons.js').sweep(); // notes of failed commands from sessions that ended without saying so
} catch {
  // nothing to remove
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const store = openStore(input.cwd || process.cwd());
  try {
    importClaudeMd(store);
  } catch {
    // The brief still comes, with what was saved before.
  }
  say(sessionBrief(store));
} catch (error) {
  // A broken store is worth telling; its message never quotes the file.
  const problem = /rules\.json/.test(error.message) ? `\n\nTell the person: ${error.message}` : '';
  say(INSTRUCTIONS + problem);
}
