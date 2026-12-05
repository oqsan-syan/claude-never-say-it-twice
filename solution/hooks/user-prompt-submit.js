// UserPromptSubmit: one line that reminds Claude to save a remark, then the rules whose keywords
// the message uses. The message is matched and never kept.
const fs = require('node:fs');
const { REMINDER } = require('../lib/brief.js');

let note = '';
try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { openStore } = require('../lib/store.js');
  const { promptNote } = require('../lib/scope.js');
  note = promptNote(openStore(input.cwd || process.cwd()).rules, input.prompt);
} catch {
  // The reminder still comes; the session brief reports a broken rules.json.
}

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: note ? `${REMINDER}\n\n${note}` : REMINDER },
  }),
);
