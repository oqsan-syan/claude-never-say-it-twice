#!/bin/sh
# Every hook starts here: `sh run.sh <hook name>`. With Node.js on the PATH it runs <hook name>.js.
# Without it, nothing is blocked (exit 0), and the person is told once, when a session starts.
# Only what the shell has built in is needed to decide that.

if command -v node >/dev/null 2>&1; then
  exec node "${0%/*}/$1.js"
fi

if [ "$1" != session-start ]; then
  cat >/dev/null 2>&1 # take the hook's input, so that writing it doesn't fail
  exit 0
fi

input=
while IFS= read -r line || [ -n "$line" ]; do
  input=$input$line
done

# After an automatic or manual compact the person has already been told.
case $input in
  *'"source":"compact"'* | *'"source": "compact"'*) exit 0 ;;
esac

printf '%s\n' "{\"systemMessage\":\"never-say-it-twice needs Node.js and can't find it, so it is off: no rule is saved, checked or blocked, and the secret check is off too. Install Node.js (or add it to your PATH) and restart Claude Code.\"}"
exit 0
