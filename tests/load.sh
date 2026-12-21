#!/usr/bin/env bash
# tests/load.sh — CI-тест: усі розширення workspace завантажуються без помилок
# Використання: ./tests/load.sh
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FAILED=0

echo "=== Тест завантаження розширень ==="

# 1. Кожне розширення окремо (ізонований agent-dir, щоб уникнути впливу конфігу)
for ext in "$REPO"/extensions/*/index.ts; do
	name="$(basename "$(dirname "$ext")")"
	out=$(PI_CODING_AGENT_DIR=/tmp/pi-load-test timeout 60 pi -p "ok" --no-session -nt -e "$ext" 2>&1)
	if echo "$out" | grep -qi "Failed to load extension\|ParseError\|SyntaxError"; then
		echo "❌ $name: помилка завантаження"
		echo "$out" | grep -i "failed\|error" | head -3
		FAILED=1
	else
		echo "✅ $name"
	fi
done

# 2. Heuristic-тести
if [ -f "$REPO/tests/heuristic.test.mjs" ]; then
	if node "$REPO/tests/heuristic.test.mjs" > /dev/null 2>&1; then
		echo "✅ heuristic.test.mjs"
	else
		echo "❌ heuristic.test.mjs"
		FAILED=1
	fi
fi

# 3. JSON-валідність (package.json, теми)
for json in "$REPO/package.json" "$REPO"/themes/*.json; do
	if python3 -m json.tool "$json" > /dev/null 2>&1; then
		echo "✅ $(basename "$json")"
	else
		echo "❌ $(basename "$json"): невалідний JSON"
		FAILED=1
	fi
done

# 4. Синтаксична валідність TS-файлів через jiti-сумісний парсер (node --check не вміє TS,
#    тому просто перевіряємо що pi може імпортувати — вже зроблено в п.1)

rm -rf /tmp/pi-load-test

if [ "$FAILED" -eq 0 ]; then
	echo "=== Усі тести пройшли ==="
else
	echo "=== Є помилки ==="
fi
exit $FAILED