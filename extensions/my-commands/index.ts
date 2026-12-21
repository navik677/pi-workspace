/**
 * My Commands — набір кастомних slash-команд для pi
 *
 * Команди:
 *   /btw <питання>   — побічне питання (модель відповідає стисло, нічого не змінює)
 *   /sessions [n]    — список останніх сесій (n = скільки показати, default 20)
 *   /status          — модель, thinking level, cwd, токен-статистика
 *   /note <текст>    — зберегти нотатку в сесії (відображається у TUI)
 *   /summary         — попросити модель підсумувати поточну розмову
 *   /todo <текст>    — додати задачу в сесію, /todos — показати список
 *   /commit <msg>    — git add -A && git commit
 *   /disk [шлях]     — розмір папки (du -sh)
 *
 * Встановлено в ~/.pi/agent/extensions/my-commands/ → підхопиться автоматично.
 * Після змін: /reload
 */

import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Text } from "@earendil-works/pi-tui";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

const NOTE_TYPE = "my-note";
const TODO_TYPE = "my-todo";

interface SessionInfo {
	file: string;
	id: string;
	cwd: string;
	started: string;
	messages: number;
	modifiedMs: number;
	name?: string;
}

async function readSessionInfo(file: string): Promise<SessionInfo | null> {
	try {
		const raw = await fs.readFile(file, "utf8");
		const lines = raw.split("\n");
		const header = JSON.parse(lines[0]) as { id?: string; cwd?: string; timestamp?: string };
		if (!header.cwd) return null;

		let messages = 0;
		let name: string | undefined;
		for (const line of lines) {
			if (!line) continue;
			if (line.startsWith('{"type":"message"')) messages++;
			else if (!name && line.includes('"session_info"')) {
				try {
					const e = JSON.parse(line) as { name?: string };
					name = e.name;
				} catch {}
			}
		}

		const stat = await fs.stat(file);
		return {
			file,
			id: header.id ?? path.basename(file, ".jsonl"),
			cwd: header.cwd,
			started: header.timestamp ?? new Date(stat.mtimeMs).toISOString(),
			messages,
			modifiedMs: stat.mtimeMs,
			name,
		};
	} catch {
		return null;
	}
}

function fmtAgo(ms: number): string {
	const s = Math.floor((Date.now() - ms) / 1000);
	if (s < 60) return `${s}с тому`;
	if (s < 3600) return `${Math.floor(s / 60)}хв тому`;
	if (s < 86400) return `${Math.floor(s / 3600)}год тому`;
	return `${Math.floor(s / 86400)}д тому`;
}

async function listSessions(sessionDir: string, limit: number): Promise<SessionInfo[]> {
	const dirs = await fs.readdir(sessionDir).catch(() => [] as string[]);
	const files: string[] = [];
	for (const d of dirs) {
		const dirPath = path.join(sessionDir, d);
		const st = await fs.stat(dirPath).catch(() => null);
		if (!st?.isDirectory()) continue;
		for (const f of await fs.readdir(dirPath).catch(() => [])) {
			if (f.endsWith(".jsonl")) files.push(path.join(dirPath, f));
		}
	}
	files.sort((a, b) => b.localeCompare(a)); // імена містять ISO-час → сортування за датою

	const infos = (await Promise.all(files.slice(0, limit * 3).map(readSessionInfo)))
		.filter((x): x is SessionInfo => x !== null)
		.sort((a, b) => b.modifiedMs - a.modifiedMs);
	return infos.slice(0, limit);
}

export default function (pi: ExtensionAPI) {
	// --- Рендерер нотаток ---
	pi.registerEntryRenderer<{ text: string }>(NOTE_TYPE, (entry) => {
		const text = entry.data?.text ?? "(порожня нотатка)";
		return new Text(`📝 [нотатка] ${text}`, 0, 0);
	});

	// --- /btw: побічне питання ---
	pi.registerCommand("btw", {
		description: "Побічне питання: /btw <текст> (модель відповідає стисло, нічого не змінюючи)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const q = args.trim();
			if (!q) {
				ctx.ui.notify("Використання: /btw <питання>", "warning");
				return;
			}
			pi.sendUserMessage(
				`[btw] Побічне питання, не впливає на основну задачу. Відповідай стисло, не виконуй жодних дій із файлами та командами.\n\n${q}`,
				{ deliverAs: "steer" },
			);
			ctx.ui.notify("Питання надіслано (steer)", "info");
		},
	});

	// --- /sessions: список сесій ---
	pi.registerCommand("sessions", {
		description: "Показати останні сесії: /sessions [кількість]",
		getArgumentCompletions: (prefix) => {
			const matches = ["5", "10", "20", "50"].filter((s) => s.startsWith(prefix));
			return matches.length > 0 ? matches.map((s) => ({ value: s, label: s })) : null;
		},
		handler: async (args, ctx: ExtensionCommandContext) => {
			const limit = Math.min(Math.max(parseInt(args.trim()) || 20, 1), 100);
			const sessionDir = ctx.sessionManager.getSessionDir();
			const sessions = await listSessions(sessionDir, limit);

			if (sessions.length === 0) {
				ctx.ui.notify("Сесій не знайдено", "warning");
				return;
			}

			const currentFile = ctx.sessionManager.getSessionFile();
			const items = sessions.map((s) => {
				const cur = s.file === currentFile ? " ← поточна" : "";
				const name = s.name ? ` «${s.name}»` : "";
				return `${s.cwd}${name} · ${s.messages} повідомл. · ${fmtAgo(s.modifiedMs)}${cur}`;
			});

			const selected = await ctx.ui.select("Сесії (останні спочатку)", items);
			if (!selected) return;

			const idx = items.indexOf(selected);
			const s = sessions[idx];
			const detail = [
				`ID: ${s.id}`,
				`Cwd: ${s.cwd}`,
				`Початок: ${new Date(s.started).toLocaleString()}`,
				`Файл: ${s.file}`,
				``,
				`Щоб відкрити: /resume і вибери цю сесію,`,
				`або з термінала: pi -r ${s.id}`,
			].join("\n");
			ctx.ui.notify(detail, "info");
		},
	});

	// --- /status: поточний стан ---
	pi.registerCommand("status", {
		description: "Показати модель, thinking level, cwd та використання контексту",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const usage = ctx.getContextUsage();
			const usageStr = usage
				? `${usage.tokens?.toLocaleString() ?? "?"} токенів${usage.contextWindow ? ` / ${usage.contextWindow.toLocaleString()}` : ""}`
				: "н/д";
			const lines = [
				`🤖 Модель: ${ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "не вибрано"}`,
				`🧠 Thinking: ${ctx.thinkingLevel ?? "н/д"}`,
				`📁 Cwd: ${ctx.cwd}`,
				`💾 Сесія: ${path.basename(ctx.sessionManager.getSessionFile() ?? "(ephemeral)")}`,
				`📊 Контекст: ${usageStr}`,
				`⏳ Стан: ${ctx.isIdle() ? "очікує" : "працює"}${ctx.hasPendingMessages() ? " (+ черга повідомлень)" : ""}`,
				`🕐 ${new Date().toLocaleString()}`,
			];
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});

	// --- /note: нотатка в сесії ---
	pi.registerCommand("note", {
		description: "Зберегти нотатку в сесії: /note <текст>",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const text = args.trim();
			if (!text) {
				ctx.ui.notify("Використання: /note <текст>", "warning");
				return;
			}
			pi.appendEntry(NOTE_TYPE, { text });
			ctx.ui.notify("Нотатку збережено 📝", "info");
		},
	});

	// --- Рендерер задач ---
	pi.registerEntryRenderer<{ text: string }>(TODO_TYPE, (entry) => {
		const text = entry.data?.text ?? "?";
		return new Text(`⬜ [todo] ${text}`, 0, 0);
	});

	// --- /todo: додати задачу ---
	pi.registerCommand("todo", {
		description: "Додати задачу: /todo <текст> (список: /todos)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const text = args.trim();
			if (!text) {
				ctx.ui.notify("Використання: /todo <текст>", "warning");
				return;
			}
			pi.appendEntry(TODO_TYPE, { text });
			ctx.ui.notify(`Задачу додано: ${text}`, "info");
		},
	});

	// --- /todos: список задач ---
	pi.registerCommand("todos", {
		description: "Показати список задач сесії",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const todos = ctx.sessionManager
				.getEntries()
				.filter((e) => e.type === "custom" && (e as any).customType === TODO_TYPE)
				.map((e) => (e as any).data as { text: string });

			if (todos.length === 0) {
				ctx.ui.notify("Задач немає. Додай: /todo <текст>", "info");
				return;
			}
			const lines = todos.map((t, i) => `⬜ ${i + 1}. ${t.text}`);
			ctx.ui.notify(`${lines.join("\n")}\n\nВсього: ${todos.length}`, "info");
		},
	});

	// --- /commit: git commit ---
	pi.registerCommand("commit", {
		description: "git add -A та commit: /commit <message>",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const msg = args.trim();
			if (!msg) {
				ctx.ui.notify("Використання: /commit <message>", "warning");
				return;
			}
			try {
				const add = await pi.exec("git", ["add", "-A"], { cwd: ctx.cwd });
				if (add.code !== 0) throw new Error(add.stderr || add.stdout || "git add failed");
				const commit = await pi.exec("git", ["commit", "-m", msg], { cwd: ctx.cwd });
				if (commit.code !== 0) throw new Error(commit.stderr || commit.stdout || "git commit failed");
				ctx.ui.notify(`✅ ${commit.stdout.trim().split("\n")[0]}`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /disk: використання диска ---
	pi.registerCommand("disk", {
		description: "Показати розмір папки: /disk [шлях] (default: cwd)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const target = args.trim() || ctx.cwd;
			try {
				const res = await pi.exec("du", ["-sh", target], { cwd: ctx.cwd, timeout: 30_000 });
				const out = res.stdout.trim();
				if (out) {
					const warn = res.code !== 0 ? "\n(частково: деякі папки закриті)" : "";
					ctx.ui.notify(out + warn, "info");
				} else {
					ctx.ui.notify(`❌ ${res.stderr.trim().split("\n")[0] || "du failed"}`, "error");
				}
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /summary: підсумок розмови ---
	pi.registerCommand("summary", {
		description: "Попросити модель стисло підсумувати поточну розмову",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			pi.sendUserMessage(
				"Зроби стислий підсумок нашої розмови: що ми робили, які рішення прийняли, що зроблено, що залишилось. Без виклику інструментів.",
				{ deliverAs: "followUp" },
			);
			ctx.ui.notify("Запит на підсумок надіслано", "info");
		},
	});
}