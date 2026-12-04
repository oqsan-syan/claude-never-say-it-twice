// Temporary development probe. Does nothing unless NSIT_PROBE_DIR is set.
// NSIT_PROBE_DENY=<text>     deny a tool call whose input contains <text>
// NSIT_PROBE_CONTEXT=<text>  add <text> as context before every tool call
const fs = require('node:fs');
const path = require('node:path');

const dir = process.env.NSIT_PROBE_DIR;
if (!dir) process.exit(0);

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'hooks.jsonl'), JSON.stringify(input) + '\n');

  if (input.hook_event_name === 'PreToolUse') {
    const out = {};
    const deny = process.env.NSIT_PROBE_DENY;
    if (deny && JSON.stringify(input.tool_input).includes(deny)) {
      out.permissionDecision = 'deny';
      out.permissionDecisionReason = 'Blocked by the never-say-it-twice probe.';
    }
    if (process.env.NSIT_PROBE_CONTEXT) out.additionalContext = process.env.NSIT_PROBE_CONTEXT;
    if (Object.keys(out).length) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...out } }));
    }
  }
} catch {
  // A probe must never get in the way of the session.
}
