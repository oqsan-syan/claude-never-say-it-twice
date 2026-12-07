// UserPromptSubmit: one line that reminds Claude to save a remark (naming the people the message
// credits, for --who), then the rules whose keywords the message uses. The message is matched and
// never kept. End conditions are checked again here too, so a branch merged while the session is
// open ends its rule before Claude reads the next message, even if Claude never tries the action.
const fs = require('node:fs');
const { REMINDER } = require('../lib/brief.js');

let note = '';
let hint = '';
let news = '';
let told = '';
try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { whoHint } = require('../lib/who.js');
  hint = whoHint(input.prompt);
  const { openStore } = require('../lib/store.js');
  const { promptNote } = require('../lib/scope.js');
  const store = openStore(input.cwd || process.cwd());
  hint = whoHint(input.prompt, (name) => store.clean(name) === name);
  try {
    const { settle } = require('../lib/until.js');
    const { endedNotice, personMessage } = require('../lib/notices.js');
    const waiting = store.rules.filter((rule) => rule.status === 'active' && rule.until && rule.untilSeen?.state === 'waiting').map((rule) => rule.id);
    const { ended } = waiting.length ? settle(store, waiting) : { ended: [] };
    news = endedNotice(store, ended);
    told = personMessage(ended, []);
  } catch {
    // Nothing ends: the rules apply as they did.
  }
  note = promptNote(store.rules, input.prompt);
} catch {
  // The reminder still comes; the session brief reports a broken rules.json.
}

const reminder = hint ? `${REMINDER} ${hint}` : REMINDER;
const context = [news, reminder, note].filter(Boolean).join('\n\n');
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context },
    ...(told ? { systemMessage: told } : {}),
  }),
);
