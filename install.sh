#!/usr/bin/env bash
# install.sh — підключає pi-workspace до pi через symlink'и (ідемпотентний)
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
BIN_DIR="$HOME/.local/bin"

mkdir -p "$AGENT_DIR/extensions" "$BIN_DIR"

link() { # link <src> <dst>
  local src="$1" dst="$2"
  if [ -L "$dst" ]; then
    rm "$dst"
  elif [ -e "$dst" ]; then
    echo "SKIP: $dst уже існує і не є symlink (видалили вручну?)" >&2
    return 1
  fi
  ln -s "$src" "$dst"
  echo "OK: $dst -> $src"
}

link "$REPO/extensions/my-commands" "$AGENT_DIR/extensions/my-commands"
link "$REPO/extensions/ask-user" "$AGENT_DIR/extensions/ask-user"
link "$REPO/extensions/session-stats" "$AGENT_DIR/extensions/session-stats"
link "$REPO/extensions/popup-enforcer" "$AGENT_DIR/extensions/popup-enforcer"
link "$REPO/extensions/memory" "$AGENT_DIR/extensions/memory"
link "$REPO/extensions/subagent" "$AGENT_DIR/extensions/subagent"
link "$REPO/AGENTS.md" "$AGENT_DIR/AGENTS.md"

# Субагент-визначення: agents/ → ~/.pi/agent/agents/
if [ ! -e "$AGENT_DIR/agents" ]; then
  ln -s "$REPO/agents" "$AGENT_DIR/agents"
  echo "OK: $AGENT_DIR/agents -> $REPO/agents"
fi

# Prompt templates та теми: каталоги → agent-dir (окремо, бо link() не створює родителей,
# а в agent-dir уже можуть бути свої prompts/ чи themes/)
for d in prompts themes; do
  if [ ! -e "$AGENT_DIR/$d" ]; then
    ln -s "$REPO/$d" "$AGENT_DIR/$d"
    echo "OK: $AGENT_DIR/$d -> $REPO/$d"
  fi
done

link "$REPO/bin/pi-sessions" "$BIN_DIR/pi-sessions"
link "$REPO/bin/piq" "$BIN_DIR/piq"

echo
echo "Готово. У pi виконай /reload (або перезапусти)."