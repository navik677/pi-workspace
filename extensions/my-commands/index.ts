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
 *   /review [шлях]   — code-review змін/файла через модель (steer)
 *   /pr [title]      — git-флоу: diff, опис, push гілки
 *   /clean           — прибрати сміття (кеші, логи, артефакти з confirm)
 *   /model [p/id]    — перемкнути модель сесії
 *   /copy            — скопіювати останню відповідь моделі в буфер
 *   /replay          — пере-запустити останню відповідь моделі
 *   /git             — короткий git-стан (гілка, status, останні коміти)
 *   /deps            — аудит залежностей (npm audit / pip-audit)
 *   /translate [мова] — перекласти останню відповідь моделі
 *   /format          — відформатувати код у буфері/файлі
 *   /bookmark [n]    — закладка на позицію / перегляд закладок
 *   /watch [інтервал] — віджет-монітор системи (CPU/RAM/диск)
 *   /export-md [шлях] — експорт сесії в Markdown
 *   /history-search <запит> — пошук по всіх сесіях
 *   /doctor          — діагностика конфігурації pi
 *   /snapshot [msg]  — бекап поточної сесії у git-репо
 *   /context         — візуальний бар використання контексту
 *   /preset [save|apply|del|list] — швидкі комбінації модель+thinking
 *   /report          — звіт по всіх сесіях (кількість, повідомлення, активність)
 *   /worktree [гілка] — створити git worktree для паралельної роботи
 *   /ship [msg]     — commit + push однією командою
 *   /branches [clean] — список гілок / чистка merged
 *
 * Шорткати: alt+1 → /status, alt+2 → /context, alt+3 → /git, alt+4 → /todos
 *
 * Встановлено в ~/.pi/agent/extensions/my-commands/ → підхопиться автоматично.
 * Після змін: /reload
 */

import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import os from "node:os";
import { Text } from "@earendil-works/pi-tui";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

const NOTE_TYPE = "my-note";
const TODO_TYPE = "my-todo";
const BOOKMARK_TYPE = "my-bookmark";

interface TodoItem {
	id: number;
	text: string;
	done: boolean;
	created: string;
}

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
	// getSessionDir() повертає каталог ПОТОЧНОГО cwd (напр. .../sessions/--home-ona--),
	// тож скануємо БАТЬКІВСЬКИЙ каталог — усі проєкти, включая поточний
	const parentDir = path.dirname(sessionDir);
	const dirs = await fs.readdir(parentDir).catch(() => [] as string[]);
	const files: string[] = [];
	for (const d of dirs) {
		const dirPath = path.join(parentDir, d);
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

	// --- /find: пошук по історії сесій ---
	function extractText(content: unknown): string {
		if (typeof content === "string") return content;
		if (!Array.isArray(content)) return "";
		return content
			.map((p: any) => (typeof p === "string" ? p : p?.type === "text" ? p.text : ""))
			.filter(Boolean)
			.join("\n");
	}

	pi.registerCommand("find", {
		description: "Пошук по історії всіх сесій: /find <текст>",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const q = args.trim().toLowerCase();
			if (!q) {
				ctx.ui.notify("Використання: /find <текст>", "warning");
				return;
			}
			const sessionDir = ctx.sessionManager.getSessionDir();
			const parent = path.dirname(sessionDir);
			const dirs = await fs.readdir(parent).catch(() => [] as string[]);
			const files: string[] = [];
			for (const d of dirs) {
				const dirPath = path.join(parent, d);
				const st = await fs.stat(dirPath).catch(() => null);
				if (!st?.isDirectory()) continue;
				for (const f of await fs.readdir(dirPath).catch(() => [])) {
					if (f.endsWith(".jsonl")) files.push(path.join(dirPath, f));
				}
			}
			interface Hit { label: string; snippet: string }
			const hits: Hit[] = [];
			for (const file of files) {
				const raw = await fs.readFile(file, "utf8").catch(() => "");
				for (const line of raw.split("\n")) {
					if (!line.startsWith('{"type":"message"')) continue;
					let e: any;
					try { e = JSON.parse(line); } catch { continue; }
					const role = e.message?.role as string | undefined;
					if (role !== "user" && role !== "assistant") continue;
					const text = extractText(e.message?.content);
					const idx = text.toLowerCase().indexOf(q);
					if (idx === -1) continue;
					const start = Math.max(0, idx - 80);
					const snippet = (start > 0 ? "…" : "") + text.slice(start, idx + q.length + 120).replace(/\s+/g, " ") + "…";
					const time = (e.timestamp ?? "").slice(0, 16).replace("T", " ");
					hits.push({ label: `${time} ${role === "user" ? "👤" : "🤖"} ${path.basename(file, ".jsonl").slice(0, 15)} · ${snippet.slice(0, 100)}`, snippet: `[${time} ${role}] ${snippet}` });
					if (hits.length >= 200) break;
				}
				if (hits.length >= 200) break;
			}
			if (hits.length === 0) {
				ctx.ui.notify(`Нічого не знайдено по «${args.trim()}»`, "info");
				return;
			}
			const selected = await ctx.ui.select(`Знайдено ${hits.length} збігів`, hits.slice(0, 50).map((h) => h.label));
			if (!selected) return;
			const hit = hits.find((h) => h.label === selected);
			if (hit) ctx.ui.notify(hit.snippet, "info");
		},
	});

	// --- /alias: власні постійні aliases ---
	const ALIAS_FILE = path.join(os.homedir(), ".pi", "agent", "pi-aliases.json");
	const loadAliases = (): Record<string, string> => {
		try {
			return JSON.parse(fsSync.readFileSync(ALIAS_FILE, "utf8")) as Record<string, string>;
		} catch {
			return {};
		}
	};

	pi.registerCommand("alias", {
		description: "Власні команди-аліаси: /alias ім'я=команда · /alias -d ім'я · без аргументів — список",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const a = args.trim();
			const aliases = loadAliases();
			if (!a) {
				const entries = Object.entries(aliases);
				ctx.ui.notify(entries.length ? entries.map(([n, t]) => `/${n} → ${t}`).join("\n") : "Аліасів немає. Приклад: /alias f=find", "info");
				return;
			}
			if (a.startsWith("-d ")) {
				const name = a.slice(3).trim();
				delete aliases[name];
				await fs.writeFile(ALIAS_FILE, JSON.stringify(aliases, null, 2), "utf8");
				ctx.ui.notify(`Аліас /${name} видалено (/actions після /reload)`, "info");
				return;
			}
			const m = a.match(/^([a-zA-Z0-9_-]+)=(.+)$/);
			if (!m) {
				ctx.ui.notify("Формат: /alias ім'я=команда [аргументи], напр. /alias f=find", "warning");
				return;
			}
			aliases[m[1]] = m[2].trim();
			await fs.writeFile(ALIAS_FILE, JSON.stringify(aliases, null, 2), "utf8");
			ctx.ui.notify(`✅ /${m[1]} → ${m[2].trim()}\nПрацюватиме після /reload (або перезапуску pi)`, "info");
		},
	});

	// Авто-реєстрація аліасів на старте
	for (const [name, target] of Object.entries(loadAliases())) {
		try {
			pi.registerCommand(name, {
				description: `аліас → ${target}`,
				handler: async (a: string) => {
					const cmd = target.startsWith("/") ? target : `/${target}`;
					pi.sendUserMessage(`${cmd} ${a}`.trim(), { expandPromptTemplates: true });
				},
			});
		} catch {
			// конфлікт імен — пропускаємо мовчки
		}
	}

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

	// --- Рендерер закладок ---
	pi.registerEntryRenderer<{ note?: string; at?: string }>(BOOKMARK_TYPE, (entry, { expanded }) => {
		const note = entry.data?.note;
		const at = entry.data?.at?.slice(0, 8) ?? "";
		const base = `🔖 [закладка]${note ? ` ${note}` : ""}${at ? ` (${at})` : ""}`;
		return expanded ? new Text(`${base}\n   entry: ${entry.data?.at ?? "?"}`, 0, 0) : new Text(base, 0, 0);
	});

	// --- /todo: повний CRUD з файловим зберіганням ---
	// Файл: <cwd>/.pi-todos.json (додай у .gitignore)
	pi.registerCommand("todo", {
		description: "Задачі проєкту: /todo [add|done|rm|clear|list] — /todo <текст> = add",
		getArgumentCompletions: (prefix) => {
			const subs = ["add", "done", "rm", "clear", "list"];
			const matches = subs.filter((s) => s.startsWith(prefix));
			return matches.length > 0 ? matches.map((s) => ({ value: s, label: s })) : null;
		},
		handler: async (args, ctx: ExtensionCommandContext) => {
			const file = path.join(ctx.cwd, ".pi-todos.json");
			const arg = args.trim();

			const load = async (): Promise<TodoItem[]> => {
				try {
					return JSON.parse(await fs.readFile(file, "utf8"));
				} catch {
					return [];
				}
			};
			const save = async (todos: TodoItem[]) => {
				await fs.writeFile(file, JSON.stringify(todos, null, 2), "utf8");
			};

			let todos = await load();

			// /todo list (або просто /todo без аргументів) — список
			if (!arg || arg === "list" || arg === "ls") {
				if (todos.length === 0) {
					ctx.ui.notify("Задач немає. Додай: /todo <текст>", "info");
					return;
				}
				const lines = todos.map((t) => `${t.done ? "✅" : "⬜"} ${t.id}. ${t.text}`);
				const doneCount = todos.filter((t) => t.done).length;
				ctx.ui.notify(`${lines.join("\n")}\n\nВиконано: ${doneCount}/${todos.length}`, "info");
				return;
			}

			// /todo clear — очистити виконані
			if (arg === "clear") {
				const before = todos.length;
				todos = todos.filter((t) => !t.done);
				await save(todos);
				ctx.ui.notify(`🧹 Прибрано ${before - todos.length} виконаних задач`, "info");
				return;
			}

			// /todo done <id> | /todo rm <id>
			const sub = arg.split(/\s+/);
			if (["done", "rm", "del", "add"].includes(sub[0].toLowerCase())) {
				const action = sub[0].toLowerCase();
				const id = parseInt(sub[1]);
				const text = sub.slice(1).join(" ");

				if (action === "add") {
					if (!text) {
						ctx.ui.notify("Використання: /todo add <текст>", "warning");
						return;
					}
					const nextId = todos.reduce((m, t) => Math.max(m, t.id), 0) + 1;
					todos.push({ id: nextId, text, done: false, created: new Date().toISOString() });
					await save(todos);
					ctx.ui.notify(`⬜ Додано #${nextId}: ${text}`, "info");
					return;
				}

				if (isNaN(id)) {
					ctx.ui.notify("Використання: /todo done <id> або /todo rm <id>", "warning");
					return;
				}
				const idx = todos.findIndex((t) => t.id === id);
				if (idx === -1) {
					ctx.ui.notify(`Задачі #${id} немає`, "warning");
					return;
				}
				if (action === "rm" || action === "del") {
					const [removed] = todos.splice(idx, 1);
					await save(todos);
					ctx.ui.notify(`🗑️ Видалено #${id}: ${removed.text}`, "info");
				} else {
					todos[idx].done = !todos[idx].done;
					await save(todos);
					ctx.ui.notify(`${todos[idx].done ? "✅ Виконано" : "⬜ Повернуто в роботу"}: #${id} ${todos[idx].text}`, "info");
				}
				return;
			}

			// /todo <текст> — додати (швидкий шлях)
			const nextId = todos.reduce((m, t) => Math.max(m, t.id), 0) + 1;
			todos.push({ id: nextId, text: arg, done: false, created: new Date().toISOString() });
			await save(todos);
			ctx.ui.notify(`⬜ Додано #${nextId}: ${arg}`, "info");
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

	// --- /review: code-review змін/файла ---
	pi.registerCommand("review", {
		description: "Code-review змін або файлу: /review [шлях] (default: git diff)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const target = args.trim();
			let diff = "";
			try {
				if (target) {
					const res = await pi.exec("git", ["diff", "--", target], { cwd: ctx.cwd });
					diff = res.stdout;
					if (!diff.trim()) {
						const stat = await pi.exec("git", ["ls-files", "--error-unmatch", target], { cwd: ctx.cwd });
						if (stat.code === 0) {
							const file = await fs.readFile(path.join(ctx.cwd, target), "utf8");
							diff = `--- a/${target}\n+++ b/${target}\n${file}`;
						}
					}
				} else {
					const res = await pi.exec("git", ["diff", "HEAD"], { cwd: ctx.cwd });
					diff = res.stdout || (await pi.exec("git", ["diff", "--cached"], { cwd: ctx.cwd })).stdout;
				}
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
				return;
			}
			if (!diff.trim()) {
				ctx.ui.notify("Немає змін для review (порожній git diff)", "info");
				return;
			}
			const truncated = diff.length > 60_000 ? diff.slice(0, 60_000) + "\n... (обрізано)" : diff;
			pi.sendUserMessage(
				`Зроби code-review цих змін. Вкажи: проблеми коректності, безпеку, Стиль/чіткість, та конкретні пропозиції. Не редагуй файли.\n\nДiff:\n${truncated}`,
				{ deliverAs: "steer" },
			);
			ctx.ui.notify("Запит на review надіслано", "info");
		},
	});

	// --- /pr: git-флоу (diff → опис → push) ---
	pi.registerCommand("pr", {
		description: "Git-флоу: показати diff, запросити опис, запушити гілку: /pr [title]",
		handler: async (args, ctx: ExtensionCommandContext) => {
			try {
				const branch = (await pi.exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ctx.cwd })).stdout.trim();
				if (!branch || branch === "HEAD") {
					ctx.ui.notify("Не в git-репозиторії або detached HEAD", "warning");
					return;
				}
				const diff = (await pi.exec("git", ["diff", "HEAD"], { cwd: ctx.cwd })).stdout;
				const staged = (await pi.exec("git", ["diff", "--cached", "--stat"], { cwd: ctx.cwd })).stdout;
				if (!diff.trim() && !staged.trim()) {
					ctx.ui.notify("Немає змін для PR", "info");
					return;
				}
				const title = args.trim() || `Update ${branch}`;
				const summary = `Гілка: ${branch}\nЗмін: ${(diff + staged).split("\n").length} рядків`;
				const ok = await ctx.ui.confirm("Створити PR?", `${title}\n\n${summary}\n\nЗапушити гілку ${branch} та створити PR?`);
				if (!ok) {
					ctx.ui.notify("Скасовано", "info");
					return;
				}
				const add = await pi.exec("git", ["add", "-A"], { cwd: ctx.cwd });
				if (add.code !== 0) throw new Error(add.stderr || "git add failed");
				const commit = await pi.exec("git", ["commit", "-m", title], { cwd: ctx.cwd });
				if (commit.code !== 0) throw new Error(commit.stderr || "git commit failed");
				const push = await pi.exec("git", ["push", "-u", "origin", branch], { cwd: ctx.cwd });
				if (push.code !== 0) throw new Error(push.stderr || "git push failed");
				ctx.ui.notify(`✅ Запушено ${branch}. Створи PR на GitHub для перегляду.`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /clean: прибрати сміття ---
	pi.registerCommand("clean", {
		description: "Прибрати кеші/логи/артефакти з confirm: /clean",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const patterns = [
				"node_modules/.cache",
				"**/__pycache__",
				"**/*.pyc",
				"**/*.log",
				".pytest_cache",
				".mypy_cache",
				"dist",
				"build",
				"*.tmp",
			];
			const ok = await ctx.ui.confirm(
				"Прибрати сміття?",
				`Буде видалено в ${ctx.cwd}:\n${patterns.map((p) => `  • ${p}`).join("\n")}`,
			);
			if (!ok) {
				ctx.ui.notify("Скасовано", "info");
				return;
			}
			let removed = 0;
			const errors: string[] = [];
			for (const pat of patterns) {
				try {
					const res = await pi.exec("bash", ["-c", `find . -name '${pat}' -not -path '*/node_modules/*/node_modules/*' -exec rm -rf {} + 2>/dev/null; true`], { cwd: ctx.cwd, timeout: 30_000 });
					if (res.code !== 0 && res.stderr.trim()) errors.push(res.stderr.trim().split("\n")[0]);
				} catch {
					/* ігноруємо індивідуальні помилки */
				}
			}
			removed = patterns.length;
			ctx.ui.notify(`🧹 Прибрано ${removed} типів сміття${errors.length ? ` (попередження: ${errors.length})` : ""}`, "info");
		},
	});

	// --- /mymodel: перемкнути модель ---
	pi.registerCommand("mymodel", {
		description: "Перемкнути модель сесії: /mymodel [provider/model] (без аргументів — список)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim();
			if (!arg) {
				const models = ctx.modelRegistry.getAll();
				const items = models.slice(0, 50).map((m) => `${m.provider}/${m.id}`);
				const selected = await ctx.ui.select("Модель", items);
				if (!selected) return;
				const [provider, ...rest] = selected.split("/");
				const model = ctx.modelRegistry.find(provider, rest.join("/"));
				if (model) {
					const ok = await pi.setModel(model);
					ctx.ui.notify(ok ? `Модель: ${selected}` : `Не вдалося перемкнути на ${selected}`, ok ? "info" : "error");
				}
				return;
			}
			const [provider, ...rest] = arg.split("/");
			const model = ctx.modelRegistry.find(provider, rest.join("/"));
			if (!model) {
				ctx.ui.notify(`Модель ${arg} не знайдено. Використай /mymodel без аргументів для списку.`, "warning");
				return;
			}
			const ok = await pi.setModel(model);
			ctx.ui.notify(ok ? `Модель: ${arg}` : `Не вдалося перемкнути на ${arg}`, ok ? "info" : "error");
		},
	});

	// --- /pcopy: скопіювати останню відповідь ---
	pi.registerCommand("pcopy", {
		description: "Скопіювати останню відповідь моделі в буфер обміну: /pcopy",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const entries = ctx.sessionManager.getEntries();
			const lastAssistant = [...entries].reverse().find((e) => e.type === "message" && (e as any).message?.role === "assistant");
			const msg = (lastAssistant as any)?.message;
			if (!msg) {
				ctx.ui.notify("Немає відповіді моделі для копіювання", "warning");
				return;
			}
			const parts = Array.isArray(msg.content) ? msg.content : [msg.content];
			const text = parts
				.map((p: any) => (typeof p === "string" ? p : p?.type === "text" ? p.text : ""))
				.filter(Boolean)
				.join("\n");
			if (!text.trim()) {
				ctx.ui.notify("Порожня відповідь", "warning");
				return;
			}
			try {
				// Пишемо текст у temp-файл і перенаправляємо його у буфер обміну
				const tmp = path.join(os.tmpdir(), `pi-copy-${Date.now()}.txt`);
				await fs.writeFile(tmp, text, "utf8");
				const cmd = process.platform === "darwin" ? "pbcopy" : process.platform === "win32" ? "clip" : "xclip -selection clipboard";
				const res = await pi.exec("bash", ["-c", `${cmd} < ${JSON.stringify(tmp)}`], { cwd: ctx.cwd });
				await fs.unlink(tmp).catch(() => {});
				if (res.code !== 0) throw new Error(res.stderr || "копіювання не вдалося");
				ctx.ui.notify("📋 Скопійовано в буфер", "info");
			} catch {
				// фолбек: показати текст, щоб скопіювати вручну
				ctx.ui.notify(text.slice(0, 2000), "info");
			}
		},
	});

	// --- /replay: пере-запустити останню відповідь ---
	pi.registerCommand("replay", {
		description: "Пере-запустити останню відповідь моделі (повторити останній запит): /replay",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const entries = ctx.sessionManager.getEntries();
			const lastUser = [...entries].reverse().find((e) => e.type === "message" && (e as any).message?.role === "user");
			const msg = (lastUser as any)?.message;
			if (!msg) {
				ctx.ui.notify("Немає запиту користувача для повтору", "warning");
				return;
			}
			const parts = Array.isArray(msg.content) ? msg.content : [msg.content];
			const text = parts
				.map((p: any) => (typeof p === "string" ? p : p?.type === "text" ? p.text : ""))
				.filter(Boolean)
				.join("\n");
			if (!text.trim()) {
				ctx.ui.notify("Порожній запит", "warning");
				return;
			}
			pi.sendUserMessage(text, { deliverAs: "followUp" });
			ctx.ui.notify("🔁 Повторено останній запит", "info");
		},
	});

	// --- /git: короткий git-стан ---
	pi.registerCommand("git", {
		description: "Показати git-стан: гілка, status, останні коміти: /git",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			try {
				const branch = (await pi.exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ctx.cwd })).stdout.trim();
				if (!branch || branch === "HEAD") {
					ctx.ui.notify("Не в git-репозиторії", "warning");
					return;
				}
				const status = (await pi.exec("git", ["status", "--short", "--branch"], { cwd: ctx.cwd })).stdout.trim();
				const log = (await pi.exec("git", ["log", "--oneline", "-5"], { cwd: ctx.cwd })).stdout.trim();
				const lines = [`🌿 ${branch}`, "", status || "(чисто)", "", "Останні коміти:", log];
				ctx.ui.notify(lines.join("\n"), "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /deps: аудит залежностей ---
	pi.registerCommand("deps", {
		description: "Аудит залежностей: /deps [npm|pip] (auto-detect за файлами проєкту)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const kind = args.trim();
			try {
				let res;
				if (kind === "pip" || (!kind && (await fileExists(path.join(ctx.cwd, "requirements.txt"))))) {
					res = await pi.exec("bash", ["-c", "pip install pip-audit 2>/dev/null; pip-audit -r requirements.txt 2>&1 | tail -30 || echo 'pip-audit недоступний; спробуй: pip install pip-audit'"], { cwd: ctx.cwd, timeout: 60_000 });
				} else {
					res = await pi.exec("npm", ["audit", "--json"], { cwd: ctx.cwd, timeout: 60_000 });
					// npm audit повертає ненульовий код при знайдених вразливостях — це нормально
					const out = res.stdout.trim();
					let summary = out;
					try {
						const data = JSON.parse(out);
						const v = data.metadata?.vulnerabilities ?? {};
						summary = `Вразливості: critical=${v.critical ?? 0} high=${v.high ?? 0} moderate=${v.moderate ?? 0} low=${v.low ?? 0}`;
					} catch {
						/* якщо не JSON — показуємо як є */
					}
					res = { ...res, stdout: summary + (out ? `\n\n${out.slice(0, 1500)}` : "") };
				}
				ctx.ui.notify(res.stdout.trim() || res.stderr.trim() || "(порожній вивід)", "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /translate: перекласти останню відповідь ---
	pi.registerCommand("translate", {
		description: "Перекласти останню відповідь моделі: /translate [мова] (default: українська)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const lang = args.trim() || "українська";
			const text = lastAssistantText(ctx.sessionManager.getEntries());
			if (!text) {
				ctx.ui.notify("Немає відповіді моделі для перекладу", "warning");
				return;
			}
			pi.sendUserMessage(
				`Переклажи цей текст на ${lang}. Поверни тільки переклад, без коментарів:\n\n${text.slice(0, 20_000)}`,
				{ deliverAs: "steer" },
			);
			ctx.ui.notify(`Запит на переклад (${lang}) надіслано`, "info");
		},
	});

	// --- /format: відформатувати код ---
	pi.registerCommand("format", {
		description: "Відформатувати код у файлі: /format <шлях> (prettier/ruff/gofmt auto-detect)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const target = args.trim();
			if (!target) {
				ctx.ui.notify("Використання: /format <шлях до файлу>", "warning");
				return;
			}
			const ext = path.extname(target).toLowerCase();
			let cmd: string[] | null = null;
			if ([".ts", ".tsx", ".js", ".jsx", ".json", ".css", ".md", ".html"].includes(ext)) {
				cmd = ["npx", "prettier", "--write", target];
			} else if (ext === ".py") {
				cmd = ["ruff", "format", target];
			} else if (ext === ".go") {
				cmd = ["gofmt", "-w", target];
			}
			if (!cmd) {
				ctx.ui.notify(`Форматер не визначено для ${ext || "?"}. Підтримуються: ts/js/json/css/md/html, py, go`, "warning");
				return;
			}
			try {
				const res = await pi.exec(cmd[0], cmd.slice(1), { cwd: ctx.cwd, timeout: 60_000 });
				if (res.code !== 0) throw new Error(res.stderr || res.stdout || "форматування не вдалося");
				ctx.ui.notify(`✅ Відформатовано: ${target}`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /bookmark: закладки у сесії ---
	pi.registerCommand("bookmark", {
		description: "Закладка: /bookmark [нотатка] — поточна позиція; /bookmark list — список",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim();

			if (arg === "list" || arg === "ls") {
				const marks = ctx.sessionManager
					.getBranch()
					.filter((e) => e.type === "custom" && (e as any).customType === BOOKMARK_TYPE)
					.map((e) => (e as any));
				if (marks.length === 0) {
					ctx.ui.notify("Закладок немає. Додай: /bookmark [нотатка]", "info");
					return;
				}
				const items = marks.map((m, i) => {
					const label = ctx.sessionManager.getLabel(m.id);
					return `${i + 1}. ${m.data?.note || m.id}${label ? ` — ${label}` : ""}`;
				});
				const selected = await ctx.ui.select("Закладки", items);
				if (!selected) return;
				const mark = marks[items.indexOf(selected)];
				if (!mark) return;
				// Пропонуємо перейти до закладки через tree-навігацію
				const go = await ctx.ui.confirm("Перейти?", `Перейти до закладки ${mark.id}?`);
				if (go) {
					await ctx.navigateTree(mark.id);
				}
				return;
			}

			// Додати закладку на поточну позицію
			const leafId = ctx.sessionManager.getLeafId();
			if (!leafId) {
				ctx.ui.notify("Немає поточної позиції в сесії", "warning");
				return;
			}
			pi.appendEntry(BOOKMARK_TYPE, { note: arg || undefined, at: leafId });
			if (arg) pi.setLabel(leafId, `🔖 ${arg}`);
			ctx.ui.notify(arg ? `🔖 Закладку додано: ${arg}` : "🔖 Закладку додано", "info");
		},
	});

	// --- /watch: віджет-монітор системи ---
	let watchTimer: ReturnType<typeof setInterval> | undefined;
	let watchStop = false;

	const stopWatch = () => {
		watchStop = true;
		if (watchTimer) clearInterval(watchTimer);
		watchTimer = undefined;
	};

	pi.on("session_shutdown", async () => {
		stopWatch();
	});

	pi.registerCommand("watch", {
		description: "Віджет-монітор системи: /watch [start|stop|інтервал_сек] (default: 3с)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim().toLowerCase();

			if (arg === "stop") {
				stopWatch();
				ctx.ui.setWidget("system-watch", undefined);
				ctx.ui.notify("📉 Монітор зупинено", "info");
				return;
			}

			const intervalSec = arg && arg !== "start" ? parseInt(arg) : 3;
			const intervalMs = Math.min(Math.max(intervalSec || 3, 1), 60) * 1000;

			if (ctx.mode !== "tui") {
				ctx.ui.notify("/watch працює тільки в TUI", "warning");
				return;
			}

			watchStop = false;
			if (watchTimer) clearInterval(watchTimer);

			const renderWatch = async () => {
				if (watchStop) return;
				try {
					const load = os.loadavg()[0].toFixed(2);
					const memUsed = ((os.totalmem() - os.freemem()) / 1024 ** 3).toFixed(1);
					const memTotal = (os.totalmem() / 1024 ** 3).toFixed(0);
					const df = await pi.exec("df", ["-h", ctx.cwd], { timeout: 5_000 });
					const dfLine = df.stdout.trim().split("\n")[1]?.split(/\s+/) ?? [];
					const disk = dfLine[4] ? `${dfLine[4]} used (${dfLine[3]})` : "н/д";
					ctx.ui.setWidget("system-watch", [
						`📊 load=${load}  RAM=${memUsed}/${memTotal}G  Диск=${disk}`,
					]);
				} catch {
					/* мовчки пропускаємо помилки оновлення */
				}
			};

			await renderWatch();
			watchTimer = setInterval(renderWatch, intervalMs);
			ctx.ui.notify(`📈 Моніатор увімкнено (оновлення кожні ${intervalMs / 1000}с). Stop: /watch stop`, "info");
		},
	});

	// --- /export-md: експорт сесії в Markdown ---
	pi.registerCommand("export-md", {
		description: "Експорт сесії в Markdown: /export-md [шлях] (default: <session>-export.md)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim();
			const outPath = arg
				? path.resolve(ctx.cwd, arg)
				: path.join(ctx.cwd, `session-${ctx.sessionManager.getSessionId().slice(0, 8)}-export.md`);

			const entries = ctx.sessionManager.getBranch();
			const lines: string[] = [`# Експорт сесії ${ctx.sessionManager.getSessionId().slice(0, 8)}`, ""];

			for (const e of entries) {
				if (e.type !== "message") continue;
				const msg = (e as any).message;
				if (!msg || msg.role === "system") continue;
				const role = msg.role === "user" ? "👤 Користувач" : msg.role === "assistant" ? "🤖 Асистент" : "🔧 Інструмент";
				const parts = Array.isArray(msg.content) ? msg.content : [msg.content];
				const text = parts
					.map((p: any) => (typeof p === "string" ? p : p?.type === "text" ? p.text : ""))
					.filter(Boolean)
					.join("\n");
				if (!text.trim()) continue;
				lines.push(`## ${role}`, "", text.trim(), "");
			}

			try {
				await fs.writeFile(outPath, lines.join("\n"), "utf8");
				ctx.ui.notify(`✅ Експортовано: ${outPath} (${lines.filter((l) => l.startsWith("##")).length} повідомлень)`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /history-search: пошук по всіх сесіях ---
	pi.registerCommand("history-search", {
		description: "Пошук по всіх сесіях: /history-search <запит>",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const query = args.trim();
			if (!query) {
				ctx.ui.notify("Використання: /history-search <запит>", "warning");
				return;
			}
			const q = query.toLowerCase();
			const sessionDir = ctx.sessionManager.getSessionDir() || path.join(os.homedir(), ".pi", "agent", "sessions");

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
			files.sort((a, b) => b.localeCompare(a));

			interface Hit {
				file: string;
				cwd: string;
				count: number;
				snippet: string;
				when: string;
			}
			const hits: Hit[] = [];

			for (const file of files.slice(0, 100)) {
				if (hits.length >= 20) break;
				try {
					const raw = await fs.readFile(file, "utf8");
					let cwd = "?";
					let count = 0;
					let snippet = "";
					for (const line of raw.split("\n")) {
						if (!line) continue;
						if (!snippet && line.startsWith('{"type":"session"')) {
							try {
								cwd = (JSON.parse(line) as { cwd?: string }).cwd ?? "?";
							} catch {}
							continue;
						}
						if (!line.includes('{"type":"message"')) continue;
						if (line.toLowerCase().includes(q)) {
							count++;
							if (!snippet) {
								// Витягнути текст повідомлення навколо збігу
							try {
									const e = JSON.parse(line) as any;
									const parts = e.message?.content;
									const text = Array.isArray(parts)
										? parts.map((p: any) => (p?.type === "text" ? p.text : typeof p === "string" ? p : "")).join(" ")
										: typeof parts === "string"
											? parts
											: "";
									const idx = text.toLowerCase().indexOf(q);
									if (idx >= 0) {
										const from = Math.max(0, idx - 40);
										snippet = (from > 0 ? "…" : "") + text.slice(from, idx + q.length + 60).replace(/\n/g, " ") + "…";
									}
								} catch {}
							}
						}
					}
					if (count > 0) {
						hits.push({
							file,
							cwd,
							count,
							snippet: snippet || "(збіг у службовому вмісті)",
							when: path.basename(file).slice(0, 16).replace("T", " ").replaceAll("-", ":").slice(0, 16),
						});
					}
				} catch {}
			}

			if (hits.length === 0) {
				ctx.ui.notify(`Нічого не знайдено по запиту: ${query}`, "info");
				return;
			}

			const items = hits.map((h) => `${h.cwd} · ${h.count}× · ${h.snippet.slice(0, 80)}`);
			const selected = await ctx.ui.select(`Знайдено в ${hits.length} сесіях`, items);
			if (!selected) return;
			const hit = hits[items.indexOf(selected)];
			if (!hit) return;
			ctx.ui.notify(
				[
					`Cwd: ${hit.cwd}`,
					`Збігів: ${hit.count}`,
					`Файл: ${hit.file}`,
					"",
					`Відкрити: /resume або pi --session ${hit.file}`,
				].join("\n"),
				"info",
			);
		},
	});

	// --- /doctor: діагностика ---
	pi.registerCommand("doctor", {
		description: "Діагностика конфігурації pi: /doctor",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const checks: string[] = [];
			const agentDir = path.join(os.homedir(), ".pi", "agent");

			// 1. Конфіг-файли
			for (const f of ["settings.json", "auth.json", "AGENTS.md", "models.json"]) {
				const exists = await fileExists(path.join(agentDir, f));
				checks.push(`${exists ? "✅" : "⚠️"} ${f}${exists ? "" : " (відсутній)"}`);
			}

			// 2. Розширення
			const extDir = path.join(agentDir, "extensions");
			const exts = await fs.readdir(extDir).catch(() => [] as string[]);
			checks.push(`✅ Розширень: ${exts.length} (${exts.join(", ")})`);

			// 3. Команди (чи всі завантажились)
			const cmds = pi.getCommands();
			const mine = cmds.filter((c) => c.source === "extension").length;
			checks.push(`✅ Завантажено команд: ${cmds.length} (з них extension: ${mine})`);

			// 4. Модель
			checks.push(ctx.model ? `✅ Модель: ${ctx.model.provider}/${ctx.model.id}` : "⚠️ Модель не вибрано");

			// 5. Сесії
			const sessionDir = ctx.sessionManager.getSessionDir() || path.join(agentDir, "sessions");
			const sessionsOk = await fileExists(sessionDir);
			checks.push(`${sessionsOk ? "✅" : "⚠️"} Session dir: ${sessionDir}`);

			// 6. Зовнішні інструменти
			for (const tool of ["git", "du", "node"]) {
				const res = await pi.exec("bash", ["-c", `command -v ${tool}`], { timeout: 5_000 }).catch(() => null);
				checks.push(`${res && res.code === 0 ? "✅" : "⚠️"} ${tool}: ${res && res.code === 0 ? res.stdout.trim() : "не знайдено"}`);
			}

			// 7. Диск
			const df = await pi.exec("df", ["-h", agentDir], { timeout: 5_000 }).catch(() => null);
			const dfLine = df?.stdout.trim().split("\n")[1];
			if (dfLine) {
				const cols = dfLine.split(/\s+/);
				checks.push(`✅ Диск: ${cols[4]} used з ${cols[1]} (${cols[4]})`);
			}

			ctx.ui.notify(`🩺/Діагностика pi\n\n${checks.join("\n")}`, "info");
		},
	});

	// --- /snapshot: бекап сесії у git ---
	pi.registerCommand("snapshot", {
		description: "Бекап поточної сесії у git-репо ~/gits/pi-snapshots: /snapshot [msg]",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const sessionFile = ctx.sessionManager.getSessionFile();
			if (!sessionFile) {
				ctx.ui.notify("Поточна сесія не зберігається (ephemeral)", "warning");
				return;
			}
			const repoDir = path.join(os.homedir(), "gits", "pi-snapshots");
			try {
				// Ініціалізація репо, якщо немає
				const isRepo = await pi.exec("git", ["rev-parse", "--git-dir"], { cwd: repoDir }).catch(() => null);
				if (!isRepo || isRepo.code !== 0) {
					await fs.mkdir(repoDir, { recursive: true });
					const init = await pi.exec("git", ["init", "-q"], { cwd: repoDir });
					if (init.code !== 0) throw new Error("git init failed");
					// .gitignore не потрібен; додамо README
					await fs.writeFile(path.join(repoDir, "README.md"), "# Pi session snapshots\n\nAuto-backups via /snapshot.\n", "utf8").catch(() => {});
				}

				// Архівуємо сесію у .tar.gz (вирішення користувача 2026-12-21)
				const name = path.basename(sessionFile);
				const archiveName = `${name}.tar.gz`;
				const tar = await pi.exec("tar", ["-czf", path.join(repoDir, archiveName), "-C", path.dirname(sessionFile), name], { timeout: 60_000 });
				if (tar.code !== 0) throw new Error(tar.stderr || "tar failed");

				// Коміт
				const msg = args.trim() || `snapshot ${name}`;
				const add = await pi.exec("git", ["add", "-A"], { cwd: repoDir });
				if (add.code !== 0) throw new Error("git add failed");
				const commit = await pi.exec("git", ["-c", "user.name=pi-snapshot", "-c", "user.email=pi@localhost", "commit", "-q", "-m", msg], { cwd: repoDir });
				if (commit.code !== 0) throw new Error(commit.stderr || "нічого комити (без змін?)");

				const size = (await fs.stat(path.join(repoDir, archiveName))).size;
				const kb = (size / 1024).toFixed(1);
				ctx.ui.notify(`✅ Сесію заархівовано: ${repoDir}/${archiveName} (${kb} KB)\nКоміт: ${msg}`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /preset: швидкі комбінації модель+thinking ---
	const presetsFile = () => path.join(os.homedir(), ".pi", "agent", "presets.json");

	const loadPresets = async (): Promise<Record<string, { provider: string; model: string; thinking?: string }>> => {
		try {
			return JSON.parse(await fs.readFile(presetsFile(), "utf8"));
		} catch {
			return {};
		}
	};

	pi.registerCommand("preset", {
		description: "Пресети модель+thinking: /preset [save <ім'я> | apply <ім'я> | del <ім'я>] (без аргументів — список)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim();
			const presets = await loadPresets();

			// Список
			if (!arg || arg === "list" || arg === "ls") {
				const names = Object.keys(presets);
				if (names.length === 0) {
					ctx.ui.notify("Пресетів немає. Збережи поточну комбінацію: /preset save <ім'я>", "info");
					return;
				}
				const lines = names.map((n) => {
					const p = presets[n];
					return `${n}: ${p.provider}/${p.model}${p.thinking ? ` (${p.thinking})` : ""}`;
				});
				ctx.ui.notify(`Пресети:\n\n${lines.join("\n")}`, "info");
				return;
			}

			const parts = arg.split(/\s+/);
			const action = parts[0].toLowerCase();
			const name = parts.slice(1).join(" ");

			// Save
			if (action === "save") {
				if (!name) {
					ctx.ui.notify("Використання: /preset save <ім'я>", "warning");
					return;
				}
				if (!ctx.model) {
					ctx.ui.notify("Модель не вибрано", "warning");
					return;
				}
				presets[name] = {
					provider: ctx.model.provider,
					model: ctx.model.id,
					thinking: ctx.thinkingLevel,
				};
				await fs.mkdir(path.dirname(presetsFile()), { recursive: true });
				await fs.writeFile(presetsFile(), JSON.stringify(presets, null, 2), "utf8");
				ctx.ui.notify(`💾 Пресет '${name}' збережено: ${ctx.model.provider}/${ctx.model.id} (${ctx.thinkingLevel ?? "-"})`, "info");
				return;
			}

			// Apply
			if (action === "apply" || action === "use") {
				const preset = presets[name];
				if (!preset) {
					ctx.ui.notify(`Пресету '${name}' немає`, "warning");
					return;
				}
				const model = ctx.modelRegistry.find(preset.provider, preset.model);
				if (!model) {
					ctx.ui.notify(`Модель ${preset.provider}/${preset.model} не знайдена`, "error");
					return;
				}
				const ok = await pi.setModel(model);
				if (!ok) {
					ctx.ui.notify(`Не вдалося перемкнути на ${preset.provider}/${preset.model}`, "error");
					return;
				}
				if (preset.thinking) pi.setThinkingLevel(preset.thinking as any);
				ctx.ui.notify(`✅ Пресет '${name}': ${preset.provider}/${preset.model} (${preset.thinking ?? "-"})`, "info");
				return;
			}

			// Delete
			if (action === "del" || action === "rm") {
				if (!presets[name]) {
					ctx.ui.notify(`Пресету '${name}' немає`, "warning");
					return;
				}
				delete presets[name];
				await fs.writeFile(presetsFile(), JSON.stringify(presets, null, 2), "utf8");
				ctx.ui.notify(`🗑️ Пресет '${name}' видалено`, "info");
				return;
			}

			ctx.ui.notify("Використання: /preset [save <ім'я> | apply <ім'я> | del <ім'я>]", "warning");
		},
	});

	// --- /report: звіт по сесіях ---
	pi.registerCommand("report", {
		description: "Звіт по всіх сесіях: /report [днів] (default: 7)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const days = Math.min(Math.max(parseInt(args.trim()) || 7, 1), 90);
			const cutoff = Date.now() - days * 86_400_000;
			const sessionDir = ctx.sessionManager.getSessionDir() || path.join(os.homedir(), ".pi", "agent", "sessions");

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

			let totalSessions = 0;
			let totalMessages = 0;
			let activeDays = 0;
			const daySet = new Set<string>();
			const byCwd = new Map<string, { sessions: number; messages: number }>();

			for (const file of files) {
				try {
					const st = await fs.stat(file);
					if (st.mtimeMs < cutoff) continue;
					const raw = await fs.readFile(file, "utf8");
					const header = JSON.parse(raw.split("\n")[0]) as { cwd?: string };
					const messages = raw.split("\n").filter((l) => l.startsWith('{"type":"message"')).length;
					totalSessions++;
					totalMessages += messages;
					daySet.add(new Date(st.mtimeMs).toISOString().slice(0, 10));
					const cwd = header.cwd ?? "?";
					const agg = byCwd.get(cwd) ?? { sessions: 0, messages: 0 };
					agg.sessions++;
					agg.messages += messages;
					byCwd.set(cwd, agg);
				} catch {}
			}

			if (totalSessions === 0) {
				ctx.ui.notify(`Немає сесій за останні ${days} дн.`, "info");
				return;
			}

			const lines = [
				`📊 Звіт за ${days} дн.:`,
				`   Сесій: ${totalSessions}`,
				`   Повідомлень: ${totalMessages}`,
				`   Активних днів: ${daySet.size}`,
				`   Середньо повідомлень/сесію: ${Math.round(totalMessages / totalSessions)}`,
				"",
				"   За проєктами:",
			];
			for (const [cwd, agg] of [...byCwd.entries()].sort((a, b) => b[1].messages - a[1].messages).slice(0, 8)) {
				lines.push(`   • ${cwd}: ${agg.sessions} сесій, ${agg.messages} повід.`);
			}
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});

	// --- /worktree: паралельна робота через git worktree ---
	pi.registerCommand("worktree", {
		description: "Git worktree: /worktree [нова-гілка] — ізольована копія репо для паралельної роботи",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const branch = args.trim();
			try {
				// Перевірка: чи ми в git-репо
				const inRepo = await pi.exec("git", ["rev-parse", "--git-dir"], { cwd: ctx.cwd });
				if (inRepo.code !== 0) {
					ctx.ui.notify("Поточна папка не є git-репозиторієм", "warning");
					return;
				}

				const repoRoot = (await pi.exec("git", ["rev-parse", "--show-toplevel"], { cwd: ctx.cwd })).stdout.trim();
				const wtName = branch || `wt-${Date.now()}`;
				const wtPath = path.join(path.dirname(repoRoot), `${path.basename(repoRoot)}-${wtName}`);

				// Створити worktree (нову гілку або існуючу)
				const exists = await pi.exec("git", ["show-ref", "--verify", "--quiet", `refs/heads/${wtName}`], { cwd: repoRoot });
				const cmd = exists.code === 0
					? ["worktree", "add", wtPath, wtName]
					: ["worktree", "add", "-b", wtName, wtPath];
				const res = await pi.exec("git", cmd, { cwd: repoRoot, timeout: 30_000 });
				if (res.code !== 0) throw new Error(res.stderr || "git worktree add failed");

				ctx.ui.notify(
					[
						`✅ Worktree створено: ${wtPath}`,
						`Гілка: ${wtName}`,
						"",
						`Перейти: cd ${wtPath}`,
						`Або відкрити pi там: (cd ${wtPath} && pi)`,
						"",
						`Видалити: git worktree remove ${wtPath}`,
					].join("\n"),
					"info",
				);
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /ship: commit + push ---
	pi.registerCommand("ship", {
		description: "Commit + push однією командою: /ship [message] (без message — auto з diff)",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const msg = args.trim();
			try {
				const inRepo = await pi.exec("git", ["rev-parse", "--git-dir"], { cwd: ctx.cwd });
				if (inRepo.code !== 0) {
					ctx.ui.notify("Поточна папка не є git-репозиторієм", "warning");
					return;
				}
				const branch = (await pi.exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ctx.cwd })).stdout.trim();
				const status = (await pi.exec("git", ["status", "--porcelain"], { cwd: ctx.cwd })).stdout.trim();
				if (!status) {
					ctx.ui.notify("Немає змін для коміту", "info");
					return;
				}

				// Авто-message якщо не задано: перший рядок status
				let message = msg;
				if (!message) {
					const files = status.split("\n").slice(0, 3).map((l) => l.slice(3)).join(", ");
					message = `chore: update ${files}${status.split("\n").length > 3 ? ` +${status.split("\n").length - 3} more` : ""}`;
				}

				const ok = await ctx.ui.confirm("Ship?", `Гілка: ${branch}\nЗмін: ${status.split("\n").length} файлів\n\nCommit: ${message}\n\nЗаcommitити і запушити?`);
				if (!ok) {
					ctx.ui.notify("Скасовано", "info");
					return;
				}

				const add = await pi.exec("git", ["add", "-A"], { cwd: ctx.cwd });
				if (add.code !== 0) throw new Error(add.stderr || "git add failed");
				const commit = await pi.exec("git", ["commit", "-m", message], { cwd: ctx.cwd });
				if (commit.code !== 0) throw new Error(commit.stderr || "git commit failed");
				const push = await pi.exec("git", ["push", "-u", "origin", branch], { cwd: ctx.cwd, timeout: 60_000 });
				if (push.code !== 0) throw new Error(push.stderr || "git push failed");
				ctx.ui.notify(`🚢 Ship: ${message} → ${branch}`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- /branches: список / чистка merged ---
	pi.registerCommand("branches", {
		description: "Гілки: /branches [clean] — список або видалення merged гілок",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim().toLowerCase();
			try {
				const inRepo = await pi.exec("git", ["rev-parse", "--git-dir"], { cwd: ctx.cwd });
				if (inRepo.code !== 0) {
					ctx.ui.notify("Поточна папка не є git-репозиторієм", "warning");
					return;
				}

				if (arg === "clean") {
					const current = (await pi.exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ctx.cwd })).stdout.trim();
					const merged = (await pi.exec("git", ["branch", "--merged", current], { cwd: ctx.cwd })).stdout
						.split("\n")
						.map((l) => l.trim())
						.filter((l) => l && l !== current && !l.startsWith("*"));
					if (merged.length === 0) {
						ctx.ui.notify("Немає merged гілок для видалення", "info");
						return;
					}
					const ok = await ctx.ui.confirm("Видалити merged гілки?", merged.join("\n"));
					if (!ok) {
						ctx.ui.notify("Скасовано", "info");
						return;
					}
					let deleted = 0;
					const errors: string[] = [];
					for (const b of merged) {
						const res = await pi.exec("git", ["branch", "-d", b], { cwd: ctx.cwd });
						if (res.code === 0) deleted++;
						else errors.push(b);
					}
					ctx.ui.notify(`🗑️ Видалено ${deleted} гілок${errors.length ? ` (залишено: ${errors.join(", ")})` : ""}`, "info");
					return;
				}

				// Список: локальні + remote з позначкою merged
				const current = (await pi.exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ctx.cwd })).stdout.trim();
				const local = (await pi.exec("git", ["branch", "-v"], { cwd: ctx.cwd })).stdout.trim();
				const mergedSet = new Set(
					(await pi.exec("git", ["branch", "--merged", current], { cwd: ctx.cwd })).stdout
						.split("\n")
						.map((l) => l.trim())
						.filter(Boolean),
				);
				const lines = local.split("\n").filter(Boolean).map((l) => {
					const name = l.trim().split(/\s+/)[0];
					const cur = name === current ? " ←" : "";
					const merged = mergedSet.has(name) ? " (merged)" : "";
					return `  ${name}${cur}${merged}`;
				});
				ctx.ui.notify(`Гілки (clean: /branches clean):\n\n${lines.join("\n")}`, "info");
			} catch (err) {
				ctx.ui.notify(`❌ ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		},
	});

	// --- Шорткати: alt+1..4 ---
	const shortcuts: Array<[string, string]> = [
		["alt+1", "/status"],
		["alt+2", "/context"],
		["alt+3", "/git"],
		["alt+4", "/todos"],
	];
	for (const [key, cmd] of shortcuts) {
		try {
			pi.registerShortcut(key as any, {
				description: `Виконати ${cmd}`,
				handler: async () => {
					// sendUserMessage з expandPromptTemplates диспатчить slash-команди
					pi.sendUserMessage(cmd, { expandPromptTemplates: true });
				},
			});
		} catch {
			// Якщо клавію зайнято — просто пропускаємо
		}
	}

	// --- /context: візуальне використання контексту ---
	pi.registerCommand("context", {
		description: "Показати використання контексту у вигляді бару: /context",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const usage = ctx.getContextUsage();
			if (!usage || usage.tokens === null) {
				ctx.ui.notify("Контекст ще не відомий (зробіть перший запит?)", "info");
				return;
			}
			const pct = Math.round(usage.percent ?? (usage.tokens / usage.contextWindow) * 100);
			const filled = Math.round((pct / 100) * 20);
			const bar = "█".repeat(filled) + "░".repeat(20 - filled);
			const color = pct > 85 ? "❗" : pct > 60 ? "⚠️" : "✅";
			const fmt = (n: number) => (n < 1000 ? `${n}` : `${(n / 1000).toFixed(1)}k`);
			ctx.ui.notify(
				`${color} Контекст: ${bar} ${pct}%\n${fmt(usage.tokens)} / ${fmt(usage.contextWindow)} токенів${pct > 85 ? "\n\n⚠️ Наближається до ліміту — розглянь /compact" : ""}`,
				"info",
			);
		},
	});
}

// --- хелпери ---

async function fileExists(p: string): Promise<boolean> {
	try {
		await fs.stat(p);
		return true;
	} catch {
		return false;
	}
}

function lastAssistantText(entries: any[]): string | null {
	const last = [...entries].reverse().find((e) => e.type === "message" && e.message?.role === "assistant");
	const msg = last?.message;
	if (!msg) return null;
	const parts = Array.isArray(msg.content) ? msg.content : [msg.content];
	const text = parts
		.map((p: any) => (typeof p === "string" ? p : p?.type === "text" ? p.text : ""))
		.filter(Boolean)
		.join("\n");
	return text.trim() || null;
}