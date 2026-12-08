#!/bin/sh
# Runs a command with a Node that Vite 8 accepts (^20.19 or >= 22.12). The deploy servers default to
# Node 18, so look for a newer one: the current node, fnm, nvm, then /usr/local/node-*.
set -e

ok() {
  v=$("$1" -v 2>/dev/null | sed 's/^v//') || return 1
  major=${v%%.*}; rest=${v#*.}; minor=${rest%%.*}
  [ "$major" -ge 23 ] && return 0
  [ "$major" -eq 22 ] && [ "$minor" -ge 12 ] && return 0
  [ "$major" -eq 20 ] && [ "$minor" -ge 19 ] && return 0
  return 1
}

for candidate in "$(command -v node 2>/dev/null)" \
  $(ls -d "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node "$HOME"/.fnm/node-versions/*/installation/bin/node 2>/dev/null | sort -rV) \
  $(ls -d "${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/node 2>/dev/null | sort -rV) \
  $(ls -d /usr/local/node-*/bin/node /opt/node-*/bin/node 2>/dev/null | sort -rV); do
  if [ -n "$candidate" ] && [ -x "$candidate" ] && ok "$candidate"; then
    PATH="$(dirname "$candidate"):$PATH"
    export PATH
    exec "$@"
  fi
done

echo "with-node20.sh: no Node ^20.19 or >= 22.12 found (have $(node -v 2>/dev/null || echo none))." >&2
exit 1
