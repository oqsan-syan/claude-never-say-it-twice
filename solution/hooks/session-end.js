// SessionEnd: the session's note of failed commands is removed. Nothing else is kept between
// sessions except rules.json.
const fs = require('node:fs');

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  require('../lib/lessons.js').forget(input.session_id);
} catch {
  // SessionStart removes it after a day anyway.
}
