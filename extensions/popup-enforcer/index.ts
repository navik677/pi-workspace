/**
 * Popup Enforcer — гарантує, що питання до користувача йдуть через popup
 *
 * Три механізми (разом):
 *
 * 1. SYSTEM PROMPT PATCH (before_agent_start)
 *    Додає жорстку інструкцію в системний промпт: "коли потрібне рішення —
 *    викликай question/confirm/input, НЕ пиши питання текстом". Це надійніше
 *    за AGENTS.md, бо інжектиться в кожен запит.
 *
 * 2. ASSISTANT QUESTION DETECTOR (message_end)
 *    Якщо відповідь моделі містить явне питання до користувача (а модель
 *    не викликала popup-інструмент) — показує popup з питанням і варіантами,
 *    які модель сама згенерувала. Так навіть попри інструкцію popup з'явиться.
 *
 * 3. USER INPUT INTERCEPTOR (input)
 *    Якщо користувач пише щось, що виглядає як питання-clareification
 *    (наприклад "яку гілку створити?"), пропонує перетворити в popup.
 *
 * У не-TUI режимах усі механізми мовчать (не ламають RPC/print).
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SYSTEM_PROMPT_ADDON = `

## ПИТАННЯ КОРИСТУВАЧА — ТІЛЬКИ ЧЕРЕЗ POPUP

Коли тобі потрібно рішення користувача, відомість, або підтвердження:
- НЕ пиши питання звичайним текстом у відповіді.
- НЕ закінчуй відповідь питанням "Що робити далі?" / "Який варіант?" / "Продовжити?".
- Виклич ОДИН із інструментів:
  • question — коли є 2-5 варіантів (з description для пояснень)
  • confirm — так/ні, особливо перед деструктивними діями
  • input — коли відповідь не зводиться до варіантів

Якщо popup скасовано — не питай знову те саме; зроби розумну дію
за замовчуванням і чітко скажи, що припустив.

Якщо питання вже було поставлено текстом (до цієї інструкції) —
в наступній відповіді переформатуй його через popup-інструмент.
`;

// Евристика: чи містить текст явне питання до користувача
function containsQuestion(text: string): boolean {
	const t = text.trim();
	if (!t) return false;
	// Питання в кінці відповіді (найдостовірніший сигнал)
	const lastLines = t.split("\n").slice(-6).join(" ");
	const questionEnders = /\?\s*$/;
	// Типові фрази-заклики до дії
	// Без \b: word boundary не працює з українськими літерами.
	// Форми: інфінітив + наказовий спосіб.
	const actionPhrases = /(що робити|який варіант|продовжити|підтверд|обери|вибери|обері|давай|створити|створи|запустит|запусти|видалити|видали|перезапустит|перезапусти|reload)/i;
	return questionEnders.test(lastLines) || actionPhrases.test(t);
}

// Витягнути питання з тексту (останнє речення з ?)
function extractQuestion(text: string): string | null {
	const sentences = text.split(/(?<=[?!.])\s+/);
	for (let i = sentences.length - 1; i >= 0; i--) {
		const s = sentences[i].trim();
		if (s.endsWith("?")) return s;
	}
	// Фолбек: останні 200 символів
	return text.slice(-200).trim() || null;
}

// Фолбек-варіанти, якщо модель недоступна
function fallbackOptions(question: string): Array<{ label: string; description?: string }> {
	const q = question.toLowerCase();
	if (/(так|чи|підтверд|схвал|дозвол)/.test(q)) {
		return [
			{ label: "Так", description: "Підтверджую" },
			{ label: "Ні", description: "Відхилити" },
		];
	}
	return [
		{ label: "Так", description: "Погоджуюсь, продовжуй" },
		{ label: "Ні", description: "Ні, зміни щось" },
		{ label: "Пропустити", description: "Пропусти цей крок" },
	];
}

const OPTION_GEN_PROMPT = `Твоя задача: з тексту відповіді асистента витягни ПИТАННЯ, яке він поставив користувачу, і згенеруй 2-5 ЛОГІЧНИХ варіантів відповіді на це питання.

Варіанти мають бути:
- конкретними діями/рішеннями (не "так/ні" якщо є реальний вибір)
- короткими (до 60 символів), мовою питання
- взаємовиключними, що покривають реалістичні сценарії

Відповідай ТІЛЬКИ валідним JSON без markdown-огороджень:
{"question": "текст питання", "options": [{"label": "варіант", "description": "коротке пояснення (опціонально)"}]}`;

interface GeneratedQuestion {
	question: string;
	options: Array<{ label: string; description?: string }>;
}

// Згенерувати питання + смислові варіанти через модель (з фолбеком)
async function generateQuestion(
	ctx: any,
	text: string,
): Promise<GeneratedQuestion | null> {
	const fallbackQ = extractQuestion(text);
	if (!fallbackQ) return null;

	try {
		if (!ctx.model) throw new Error("no model");
		const response = await ctx.modelRegistry.complete(
			ctx.model,
			{
				systemPrompt: OPTION_GEN_PROMPT,
				messages: [{ role: "user", content: [{ type: "text", text }], timestamp: Date.now() }],
			},
			{ signal: ctx.signal },
		);
		const raw = response.content
			.filter((c: any) => c.type === "text")
			.map((c: any) => c.text)
			.join("\n");
		// Витягнути JSON з відповіді (модель може додати text навколо)
		const match = raw.match(/\{[\s\S]*\}/);
		if (!match) throw new Error("no JSON");
		const parsed = JSON.parse(match[0]) as GeneratedQuestion;
		if (!parsed.question || !Array.isArray(parsed.options) || parsed.options.length < 2) {
			throw new Error("bad shape");
		}
		// Валідувати варіанти
		parsed.options = parsed.options
			.filter((o) => o && typeof o.label === "string" && o.label.trim())
			.slice(0, 5)
			.map((o) => ({ label: o.label.trim().slice(0, 80), description: o.description?.trim().slice(0, 120) || undefined }));
		if (parsed.options.length < 2) throw new Error("too few options");
		return parsed;
	} catch {
		return { question: fallbackQ, options: fallbackOptions(fallbackQ) };
	}
}

export default function (pi: ExtensionAPI) {
	let usedPopupThisTurn = false;

	// Скидаємо прапорець на початку кожного ходу
	pi.on("turn_start", async () => {
		usedPopupThisTurn = false;
	});

	// Відстежуємо, чи модель викликала popup-інструмент
	pi.on("tool_execution_start", async (event) => {
		if (["question", "confirm", "input"].includes(event.toolName)) {
			usedPopupThisTurn = true;
		}
	});

	// 1. СИСТЕМНИЙ ПРОМПТ: жорстка інструкція
	pi.on("before_agent_start", async (event) => {
		return {
			systemPrompt: event.systemPrompt + SYSTEM_PROMPT_ADDON,
		};
	});

	// 2. DETECTOR: якщо модель поставила питання текстом і не використала popup
	pi.on("message_end", async (event, ctx) => {
		// Тільки assistant-повідомлення; select/input працюють і в TUI, і в RPC
		if (event.message.role !== "assistant") return;
		if (!ctx.hasUI) return;
		if (usedPopupThisTurn) return; // popup уже був — не дублюємо

		const textParts = (event.message.content || [])
			.filter((c: any) => c.type === "text")
			.map((c: any) => c.text);
		const text = textParts.join("\n");

		if (!containsQuestion(text)) return;

		// Генеруємо питання + смислові варіанти через модель
		const generated = await generateQuestion(ctx, text);
		if (!generated) return;

		const result = await ctx.ui.select(
			generated.question,
			[...generated.options.map((o) => (o.description ? `${o.label} — ${o.description}` : o.label)), "✏️ Ввести своє"],
		);

		if (!result) {
			ctx.ui.notify("Питання проігноровано (скасовано)", "warning");
			return;
		}

		if (result === "✏️ Ввести своє") {
			const answer = await ctx.ui.input("Твоя відповідь", generated.question);
			if (answer) {
				pi.sendUserMessage(answer, { deliverAs: "followUp" });
				ctx.ui.notify("Відповідь надіслано", "info");
			}
			return;
		}

		// Вибрав варіант — знімаємо description (усе після " — ") і надсилаємо як followUp
		const dashIdx = result.indexOf(" — ");
		const answer = dashIdx > 0 ? result.slice(0, dashIdx) : result;
		pi.sendUserMessage(answer, { deliverAs: "followUp" });
		ctx.ui.notify(`Відповідь: ${answer}`, "info");
	});

	// 3. INTERCEPTOR: питання від користувача → popup
	pi.on("input", async (event, ctx) => {
		if (!ctx.hasUI) return { action: "continue" };
		// Тільки quando користувач сам пише питання (не команда, не image)
		if (event.source !== "interactive") return { action: "continue" };
		if (event.text.startsWith("/")) return { action: "continue" };

		// Якщо текст користувача — це питання-clareification до агента,
		// пропонуємо перетворити в popup-сценарій
		const looksLikeQuestion = /\?\s*$/.test(event.text.trim()) && event.text.length < 200;
		if (!looksLikeQuestion) return { action: "continue" };

		const convert = await ctx.ui.confirm(
			"Перетворити в popup?",
			`Твій ввід виглядає як питання:\n\n"${event.text}"\n\nПеретворити в popup-сценарій?`,
		);
		if (!convert) return { action: "continue" };

		// Генеруємо смислові варіанти через модель
		const generated = await generateQuestion(ctx, event.text);
		if (!generated) return { action: "continue" };
		const answer = await ctx.ui.select(
			generated.question,
			[...generated.options.map((o) => o.label), "✏️ Ввести своє"],
		);
		if (answer && answer !== "✏️ Ввести своє") {
			return { action: "transform", text: answer };
		}
		if (answer === "✏️ Ввести своє") {
			const custom = await ctx.ui.input("Уточни", generated.question);
			if (custom) return { action: "transform", text: custom };
		}
		return { action: "continue" };
	});
}