/**
 * Ask User — інтерактивні запитання до користувача через popup у TUI
 *
 * Інструменти:
 *   question — питання з варіантами відповіді + "Type something" (вільне введення)
 *   confirm  — питання так/ні
 *   input    — питання з вільною відповіддю (одне поле вводу)
 *
 * Workflow (див. AGENTS.md): коли агенту потрібне рішення користувача —
 * він викликає один із цих інструментів замість питання текстом.
 * У не-TUI режимах інструменти повертають текст помилки — агент бачить це
 * і формулює питання звичайним чином.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	Editor,
	type EditorTheme,
	Key,
	matchesKey,
	Text,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { Type } from "typebox";

interface OptionWithDesc {
	label: string;
	description?: string;
}

type DisplayOption = OptionWithDesc & { isOther?: boolean };

const OptionSchema = Type.Object({
	label: Type.String({ description: "Display label for the option" }),
	description: Type.Optional(Type.String({ description: "Optional description shown below the label" })),
});

export default function askUser(pi: ExtensionAPI) {
	// --- /question: вибір з варіантів ---
	pi.registerTool({
		name: "question",
		label: "Question",
		description:
			"Ask the user a question with a popup of options (plus free-text input). ALWAYS use this instead of asking questions in plain text when you need the user's decision to proceed. The question MUST be specific (e.g. 'Яку базу даних обрати?'), never generic ('Що робити?'). Options MUST be concrete choices from context (technologies, files, paths, actions) with a short description each — never empty 'Так'/'Ні'/'Ок'/'Продовжити' unless the decision is truly binary.",
		parameters: Type.Object({
			question: Type.String({ description: "The question to ask the user" }),
			options: Type.Array(OptionSchema, { description: "Options for the user to choose from (2-5)" }),
		}),
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const simpleOptions = params.options.map((o) => o.label);

			if (ctx.mode !== "tui") {
				return {
					content: [
						{
							type: "text",
							text: `UI unavailable (non-interactive mode). Question for the user: ${params.question}\nOptions: ${simpleOptions.join(", ")}`,
						},
					],
					details: { question: params.question, options: simpleOptions, answer: null },
				};
			}
			if (params.options.length === 0) {
				return {
					content: [{ type: "text", text: "Error: no options provided" }],
					details: { question: params.question, options: [], answer: null },
				};
			}

			const allOptions: DisplayOption[] = [...params.options, { label: "Type something.", isOther: true }];

			const result = await ctx.ui.custom<{ answer: string; wasCustom: boolean; index?: number } | null>(
				(tui, theme, _kb, done) => {
					let optionIndex = 0;
					let editMode = false;
					let cachedLines: string[] | undefined;

					const editorTheme: EditorTheme = {
						borderColor: (s) => theme.fg("accent", s),
						selectList: {
							selectedPrefix: (t) => theme.fg("accent", t),
							selectedText: (t) => theme.fg("accent", t),
							description: (t) => theme.fg("muted", t),
							scrollInfo: (t) => theme.fg("dim", t),
							noMatch: (t) => theme.fg("warning", t),
						},
					};
					const editor = new Editor(tui, editorTheme);

					editor.onSubmit = (value) => {
						const trimmed = value.trim();
						if (trimmed) {
							done({ answer: trimmed, wasCustom: true });
						} else {
							editMode = false;
							editor.setText("");
							refresh();
						}
					};

					function refresh() {
						cachedLines = undefined;
						tui.requestRender();
					}

					function handleInput(data: string) {
						if (editMode) {
							if (matchesKey(data, Key.escape)) {
								editMode = false;
								editor.setText("");
								refresh();
								return;
							}
							editor.handleInput(data);
							refresh();
							return;
						}
						if (matchesKey(data, Key.up)) {
							optionIndex = Math.max(0, optionIndex - 1);
							refresh();
							return;
						}
						if (matchesKey(data, Key.down)) {
							optionIndex = Math.min(allOptions.length - 1, optionIndex + 1);
							refresh();
							return;
						}
						if (matchesKey(data, Key.enter)) {
							const selected = allOptions[optionIndex];
							if (selected.isOther) {
								editMode = true;
								refresh();
							} else {
								done({ answer: selected.label, wasCustom: false, index: optionIndex + 1 });
							}
							return;
						}
						if (matchesKey(data, Key.escape)) {
							done(null);
						}
					}

					function render(width: number): string[] {
						if (cachedLines) return cachedLines;
						const lines: string[] = [];
						const renderWidth = Math.max(1, width);

						const addWrapped = (text: string) => lines.push(...wrapTextWithAnsi(text, renderWidth));
						const addWrappedWithPrefix = (prefix: string, text: string) => {
							const prefixWidth = visibleWidth(prefix);
							if (prefixWidth >= renderWidth) {
								addWrapped(prefix + text);
								return;
							}
							const wrapped = wrapTextWithAnsi(text, renderWidth - prefixWidth);
							const continuationPrefix = " ".repeat(prefixWidth);
							for (let i = 0; i < wrapped.length; i++) {
								lines.push(`${i === 0 ? prefix : continuationPrefix}${wrapped[i]}`);
							}
						};

						lines.push(theme.fg("accent", "─".repeat(renderWidth)));
						addWrappedWithPrefix(" ", theme.fg("text", params.question));
						lines.push("");
						for (let i = 0; i < allOptions.length; i++) {
							const opt = allOptions[i];
							const selected = i === optionIndex;
							const isOther = opt.isOther === true;
							const prefix = selected ? theme.fg("accent", "> ") : "  ";
							const label = `${i + 1}. ${opt.label}${isOther && editMode ? " ✎" : ""}`;
							const color = selected || (isOther && editMode) ? "accent" : "text";
							addWrappedWithPrefix(prefix, theme.fg(color, label));
							if (opt.description) {
								addWrappedWithPrefix("     ", theme.fg("muted", opt.description));
							}
						}
						if (editMode) {
							lines.push("");
							addWrappedWithPrefix(" ", theme.fg("muted", "Your answer:"));
							for (const line of editor.render(Math.max(1, renderWidth - 2))) {
								lines.push(` ${line}`);
							}
						}
						lines.push("");
						addWrappedWithPrefix(
							" ",
							theme.fg(
								"dim",
								editMode ? "Enter to submit • Esc to go back" : "↑↓ navigate • Enter to select • Esc to cancel",
							),
						);
						lines.push(theme.fg("accent", "─".repeat(renderWidth)));

						cachedLines = lines;
						return lines;
					}

					return { render, invalidate: () => (cachedLines = undefined), handleInput };
				},
			);

			if (!result) {
				return {
					content: [{ type: "text", text: "User cancelled the selection. Ask differently or proceed with a reasonable default, stating your assumption." }],
					details: { question: params.question, options: simpleOptions, answer: null },
				};
			}
			const prefix = result.wasCustom ? "User wrote: " : `User selected: ${result.index}. `;
			return {
				content: [{ type: "text", text: `${prefix}${result.answer}` }],
				details: { question: params.question, options: simpleOptions, answer: result.answer, wasCustom: result.wasCustom },
			};
		},

		renderCall(args, theme, _context) {
			let text = theme.fg("toolTitle", theme.bold("question ")) + theme.fg("muted", args.question);
			const opts = Array.isArray(args.options) ? args.options : [];
			if (opts.length) {
				const numbered = [...opts.map((o: OptionWithDesc) => o.label), "Type something."]
					.map((o, i) => `${i + 1}. ${o}`)
					.join(", ");
				text += `\n${theme.fg("dim", `  Options: ${numbered}`)}`;
			}
			return new Text(text, 0, 0);
		},

		renderResult(result, _options, theme, _context) {
			const details = result.details as { answer: string | null; wasCustom?: boolean; options: string[] } | undefined;
			if (!details) {
				const text = result.content[0];
				return new Text(text?.type === "text" ? text.text : "", 0, 0);
			}
			if (details.answer === null) return new Text(theme.fg("warning", "Cancelled"), 0, 0);
			if (details.wasCustom) {
				return new Text(theme.fg("success", "✓ ") + theme.fg("muted", "(wrote) ") + theme.fg("accent", details.answer), 0, 0);
			}
			const idx = details.options.indexOf(details.answer) + 1;
			const display = idx > 0 ? `${idx}. ${details.answer}` : details.answer;
			return new Text(theme.fg("success", "✓ ") + theme.fg("accent", display), 0, 0);
		},
	});

	// --- /confirm: так/ні ---
	pi.registerTool({
		name: "confirm",
		label: "Confirm",
		description:
			"Ask the user a yes/no question via a confirm dialog. Use before destructive or irreversible actions, or whenever you need explicit approval.",
		parameters: Type.Object({
			question: Type.String({ description: "The yes/no question" }),
			detail: Type.Optional(Type.String({ description: "Extra context shown in the dialog" })),
		}),
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (ctx.mode !== "tui") {
				return {
					content: [{ type: "text", text: `UI unavailable (non-interactive). Confirm needed: ${params.question}` }],
					details: { question: params.question, approved: null },
				};
			}
			const approved = await ctx.ui.confirm("Confirm", params.detail ? `${params.question}\n\n${params.detail}` : params.question);
			return {
				content: [{ type: "text", text: approved ? "User approved: yes" : "User rejected: no" }],
				details: { question: params.question, approved },
			};
		},

		renderCall(args, theme, _context) {
			return new Text(theme.fg("toolTitle", theme.bold("confirm ")) + theme.fg("muted", args.question), 0, 0);
		},

		renderResult(result, _options, theme, _context) {
			const approved = (result.details as { approved: boolean | null } | undefined)?.approved;
			if (approved === true) return new Text(theme.fg("success", "✓ approved"), 0, 0);
			if (approved === false) return new Text(theme.fg("warning", "✗ rejected"), 0, 0);
			const text = result.content[0];
			return new Text(theme.fg("dim", text?.type === "text" ? text.text : ""), 0, 0);
		},
	});

	// --- /input: вільна відповідь ---
	pi.registerTool({
		name: "input",
		label: "Input",
		description: "Ask the user an open-ended question with a free-text input box. Use when the answer can't be reduced to options.",
		parameters: Type.Object({
			question: Type.String({ description: "The question to ask" }),
			placeholder: Type.Optional(Type.String({ description: "Input placeholder hint" })),
		}),
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (ctx.mode !== "tui") {
				return {
					content: [{ type: "text", text: `UI unavailable (non-interactive). Question for the user: ${params.question}` }],
					details: { question: params.question, answer: null },
				};
			}
			const answer = await ctx.ui.input("Question", params.placeholder ?? params.question);
			if (answer === undefined || answer === null || String(answer).trim() === "") {
				return {
					content: [{ type: "text", text: "User cancelled the input." }],
					details: { question: params.question, answer: null },
				};
			}
			return {
				content: [{ type: "text", text: `User wrote: ${answer}` }],
				details: { question: params.question, answer: String(answer) },
			};
		},

		renderCall(args, theme, _context) {
			return new Text(theme.fg("toolTitle", theme.bold("input ")) + theme.fg("muted", args.question), 0, 0);
		},

		renderResult(result, _options, theme, _context) {
			const answer = (result.details as { answer: string | null } | undefined)?.answer;
			if (answer) return new Text(theme.fg("success", "✓ ") + theme.fg("accent", answer), 0, 0);
			return new Text(theme.fg("warning", "Cancelled"), 0, 0);
		},
	});
}