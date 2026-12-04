// UserPromptSubmit: one line that reminds Claude to save a remark. The prompt itself is not read or kept.
const { REMINDER } = require('../lib/brief.js');

process.stdout.write(
  JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: REMINDER } }),
);
