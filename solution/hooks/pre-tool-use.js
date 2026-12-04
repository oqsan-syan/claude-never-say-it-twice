// PreToolUse: lets a plain `nsit` call run without a permission prompt.
const fs = require('node:fs');
const { isSingleNsitCommand } = require('../lib/nsit-command.js');

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const allow =
    process.env.NSIT_PROBE_NO_ALLOW !== '1' && // temporary: to compare with and without
    input.tool_name === 'Bash' &&
    !input.tool_input?.dangerouslyDisableSandbox &&
    isSingleNsitCommand(input.tool_input?.command);

  if (allow) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason: 'A single nsit command from the never-say-it-twice plugin.',
        },
      }),
    );
  }
} catch {
  // On any error say nothing, so the normal permission flow applies.
}
