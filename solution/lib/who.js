// Who a rule is from: the people a remark credits with it. English only.

// A person the sentence only says to go to ("ask Ana") is not who decided the rule. "Approval
// from Ana" is not listed: there Ana did decide.
const GO_TO = '(?:ask|tell|ping|e-?mail|message|contact|notify|check(?:ing)? with|talk(?:ing)? to|confirm(?:ing)? with|asking|telling|pinging|e-?mailing|messaging|contacting|notifying)';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordOf = (name) => `(?<![\\p{L}\\p{N}_])${escape(name)}(?![\\p{L}\\p{N}_])`;

// True when every mention of the name follows one of those words.
function onlyMentioned(name, sentences) {
  const word = wordOf(name);
  const all = sentences.match(new RegExp(word, 'giu'));
  const goTo = sentences.match(new RegExp(`\\b${GO_TO}\\s+${word}`, 'giu'));
  return Boolean(all && goTo && all.length === goTo.length);
}

// The person typing, as --who gives them.
const ME = /^(?:me|i|we|us|myself|ourselves)$/i;

const split = (value) => value.split(/\s*(?:,|&|\band\b)\s*/i).map((part) => part.trim()).filter(Boolean);

// "Ana", "Ana and Marco", "Ana, Marco and Lena".
function joinNames(list) {
  return list.length < 2 ? list[0] || '' : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

// --who as it is saved. `me()` is the git user, for "me". With `sentences`, a name that is only
// mentioned in them is dropped (nsit add); without, every name is taken as given (nsit update).
function resolveWho(given, me, sentences) {
  const kept = [];
  const dropped = [];
  for (const part of split(String(given || ''))) {
    const name = ME.test(part) ? me() : part;
    if (sentences && !ME.test(part) && onlyMentioned(part, sentences)) dropped.push(part);
    else if (!kept.some((other) => other.toLowerCase() === name.toLowerCase())) kept.push(name);
  }
  return { who: joinNames(kept), dropped };
}

// The names a message credits with a decision or rule: "Marco and I agreed", "Ana says",
// "Lena from the core team decided", "according to Omar". Someone only to go to, or who only
// suggested something, is not credited. The message itself is never kept.
const NAME = '\\p{Lu}\\p{Ll}[\\p{L}-]{0,28}';
const PERSON = `(?:${NAME}|[Ii]|[Mm]e|[Ww]e)`;
const GROUP = `${PERSON}(?:\\s*,\\s*${PERSON})*(?:,?\\s+(?:and|&)\\s+${PERSON})?`;
const FROM = '(?:\\s+(?:from|on|in|of|at)\\s+(?:the\\s+|our\\s+|their\\s+)?\\p{Ll}[\\p{L}-]*(?:\\s+\\p{Ll}[\\p{L}-]*){0,2}?)?';
const ROLE = '(?:\\s*,\\s*(?:our|the|my)\\s+[\\p{Ll}\\s-]{1,30},)?';
const ADVERB = '(?:\\s+(?:already|also|just|finally|both|all|has|have|had|really|explicitly|firmly))*';
const VERB = '(?:decided|decides|decide|agreed|agrees|agree|says|said|say|wants|wanted|want|insists|insisted|insist|approved|approves|approve|prefers|preferred|prefer|chose|chooses|choose|picked|confirmed|confirms|confirm|ruled|(?:told|tells|asked|asks)\\s+us)';
const CREDIT = new RegExp(`(?<![\\p{L}\\p{N}_])(${GROUP})${FROM}${ROLE}${ADVERB}\\s+${VERB}(?![\\p{L}])`, 'gu');
const SOURCE = new RegExp(`(?:\\b(?:according\\s+to|per)\\s+(${NAME})(?![\\p{L}])|(?<![\\p{L}])(${NAME})['’]s\\s+(?:call|decision|choice|rule)\\b)`, 'gu');

// Capitalised words that start a sentence and are not people.
const NOT_PEOPLE = new Set(
  ('The This That These Those They He She It You Everyone Everybody Nobody Someone Somebody Anyone People ' +
    'Team Docs Management Legal Security Product Our My Your Their His Her Also And But So Then Now Btw Nah ' +
    'Ok Okay Yes No Well Actually Maybe Please Just Sure Hey Hi Hello Thanks Today Yesterday Tomorrow Last Finally Anyway ' +
    'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August ' +
    'September October November December').split(' '),
);

function creditedNames(message) {
  if (typeof message !== 'string') return { names: [], me: false };
  const names = [];
  let me = false;
  const add = (name, at) => {
    if (NOT_PEOPLE.has(name)) return;
    if (new RegExp(`\\b${GO_TO}\\s+$`, 'iu').test(message.slice(Math.max(0, at - 30), at))) return;
    if (!names.includes(name)) names.push(name);
  };
  for (const match of message.matchAll(CREDIT)) {
    const group = match[1];
    let offset = match.index;
    for (const part of group.split(/(\s*,\s*|,?\s+(?:and|&)\s+)/)) {
      if (ME.test(part)) me = true;
      else if (new RegExp(`^${NAME}$`, 'u').test(part)) add(part, offset);
      offset += part.length;
    }
  }
  for (const match of message.matchAll(SOURCE)) add(match[1] || match[2], match.index);
  return { names, me };
}

// One sentence for the reminder sent with a message that credits someone, or ''.
function whoHint(message, isClean = () => true) {
  const { names, me } = creditedNames(message);
  const people = names.filter(isClean);
  if (!people.length) return '';
  const list = people.join(', ');
  // "Nah, let's not. Ana says…": the person typing makes the call too. "Ana decided we use pnpm": only Ana.
  const typerToo = /\blet['’]?s\b|\blet us\b|(?<![\p{L}])I(?![\p{L}'’])/u.test(message);
  let give = `--who '${list}'`;
  if (me) give = `--who '${list}, me' ('me' is the person typing)`;
  else if (typerToo) give += `, or --who '${list}, me' if the person typing decided too`;
  return `This message credits ${joinNames(people)}: if you save a rule from it, give ${give}. Leave out a team, a bot, or someone only to be asked.`;
}

module.exports = { GO_TO, onlyMentioned, resolveWho, joinNames, creditedNames, whoHint };
