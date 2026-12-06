// UserPromptSubmit: one line that reminds Claude to save a remark (naming the people the message
// credits, for --who), then the rules whose keywords the message uses. The message is matched and
// never kept.
const fs = require('node:fs');
const { REMINDER } = require('../lib/brief.js');

let note = '';
let hint = '';
try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { whoHint } = require('../lib/who.js');
  hint = whoHint(input.prompt);
  const { openStore } = require('../lib/store.js');
  const { promptNote } = require('../lib/scope.js');
  const store = openStore(input.cwd || process.cwd());
  hint = whoHint(input.prompt, (name) => store.clean(name) === name);
  note = promptNote(store.rules, input.prompt);
} catch {
  // The reminder still comes; the session brief reports a broken rules.json.
}

const reminder = hint ? `${REMINDER} ${hint}` : REMINDER;
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: note ? `${reminder}\n\n${note}` : reminder },
  }),
);
