// Decides whether a Bash command is one plain `nsit` call that is safe to run without asking.
// Anything the shell could expand, chain or redirect makes the answer no, and the normal
// permission prompt applies.

const PLAIN = /[A-Za-z0-9_.,:\/=@%+-]/;

function isSingleNsitCommand(command) {
  if (typeof command !== 'string') return false;
  const text = command.trim();
  if (!/^nsit([ \t]|$)/.test(text)) return false;

  let quote = null;
  let wordStart = true;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote === "'") {
      if (char === "'") quote = null;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === '$' || char === '`' || char === '\\') return false;
    } else if (char === ' ' || char === '\t') {
      wordStart = true;
      continue;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === '\\' && text[i + 1] === "'") {
      i++; // \' is a literal apostrophe, as in 'don'\''t'
    } else if (!PLAIN.test(char) || (char === '=' && wordStart)) {
      return false; // zsh expands a word that starts with =
    }
    wordStart = false;
  }
  return quote === null;
}

module.exports = { isSingleNsitCommand };
