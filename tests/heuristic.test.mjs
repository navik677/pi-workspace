// Тест евристики containsQuestion (копія з popup-enforcer/index.ts)
function containsQuestion(text) {
	const t = text.trim();
	if (!t) return false;
	const lastLines = t.split("\n").slice(-6).join(" ");
	const questionEnders = /\?\s*$/;
	const actionPhrases = /(що робити|який варіант|продовжити|підтверд|обери|вибери|обері|давай|створити|створи|запустит|запусти|видалити|видали|перезапустит|перезапусти|reload)/i;
	return questionEnders.test(lastLines) || actionPhrases.test(t);
}

const cases = [
	["Яку гілку створити?", true],
	["Готово. Файл створено.", false],
	["Що робити далі?", true],
	["Продовжити?", true],
	["Код виглядає добре.", false],
	["Ок, зрозумів. Перезапусти pi.", true],
	["Обери варіант: A чи B", true],
	["", false],
	["Можна створити нову гілку?", true],
	["Виконав команду, все спрацювало.", false],
];

let pass = 0;
for (const [text, expected] of cases) {
	const got = containsQuestion(text);
	const ok = got === expected;
	if (ok) pass++;
	console.log(`${ok ? "✓" : "✗"} "${text.slice(0, 40)}" → ${got} (очікував ${expected})`);
}
console.log(`\n${pass}/${cases.length} passed`);
process.exit(pass === cases.length ? 0 : 1);