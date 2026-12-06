// SessionStart (startup, resume, clear, compact): imports CLAUDE.md, ends the rules whose condition
// is met, looks for paths that are gone, then tells Claude how to save and what was already agreed.
const fs = require('node:fs');
const { INSTRUCTIONS, sessionBrief } = require('../lib/brief.js');
const { openStore } = require('../lib/store.js');
const { importClaudeMd } = require('../lib/claude-md.js');

function say(additionalContext, systemMessage) {
  const output = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } };
  if (systemMessage) output.systemMessage = systemMessage;
  process.stdout.write(JSON.stringify(output));
}

try {
  require('../lib/lessons.js').sweep(); // notes of failed commands from sessions that ended without saying so
} catch {
  // nothing to remove
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const store = openStore(input.cwd || process.cwd());
  let alike = [];
  try {
    ({ alike } = importClaudeMd(store));
  } catch {
    // The brief still comes, with what was saved before.
  }
  let ended = [];
  let open = [];
  let stale = [];
  try {
    ({ ended, open } = require('../lib/until.js').settle(store));
  } catch {
    // Nothing ends: every rule stays as it was.
  }
  try {
    stale = require('../lib/stale.js').staleRefs(store);
  } catch {
    // No flags this time.
  }
  const { endedNotice, openNotice, staleNotice, alikeNotice, personMessage } = require('../lib/notices.js');
  say(sessionBrief(store, [endedNotice(store, ended), openNotice(open), staleNotice(stale), alikeNotice(store, alike)]), personMessage(ended, stale));
} catch (error) {
  // A broken store is worth telling; its message never quotes the file.
  const problem = /rules\.json/.test(error.message) ? `\n\nTell the person: ${error.message}` : '';
  say(INSTRUCTIONS + problem);
}
