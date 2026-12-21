/**
 * Memory — постійна пам'ять між сесіями
 *
 * Зберігає факти/предпочтения у ~/.pi/agent/memory/MEMORY.md і
 * інжектить їх у системний промпт кожного запиту (before_agent_start).
 *
 * Команди:
 *   /remember <текст>   — додати факт у пам'ять
 *   /memories           — список збережених фактів
 *   /forget <№>         — видалити факт
 *   /forget all         — очистити всю пам'ять
 */

import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

const MEMORY_FILE = path.join(os.homedir(), ".pi", "agent", "memory", "MEMORY.md");

interface MemoryEntry {
	id: number;
	text: string;
	created: string;
}

async function loadMemories(): Promise<MemoryEntry[]> {
	try {
		const raw = await fs.readFile(MEMORY_FILE, "utf8");
		const entries: MemoryEntry[] = [];
		let nextId = 1;
		for (const line of raw.split("\n")) {
			const m = line.match(/^- \[(\d+)\] (.+)$/);
			if (m) {
				entries.push({ id: parseInt(m[1]), text: m[2], created: "" });
				nextId = Math.max(nextId, parseInt(m[1]) + 1);
			}
		}
		return entries;
	} catch {
		return [];
	}
}

async function saveMemories(entries: MemoryEntry[]): Promise<void> {
	await fs.mkdir(path.dirname(MEMORY_FILE), { recursive: true });
	const header = "# Pi Memory\n\nФакти про користувача та проєкти, інжектуються в кожен запит.\n\n";
	const body = entries.map((e) => `- [${e.id}] ${e.text}`).join("\n");
	await fs.writeFile(MEMORY_FILE, header + body + "\n", "utf8");
}

export default function (pi: ExtensionAPI) {
	// Інжекція пам'яті в системний промпт кожного запиту
	pi.on("before_agent_start", async (event) => {
		const memories = await loadMemories();
		if (memories.length === 0) return;
		const block = `\n\n## ПОСТІЙНА ПАМ'ЯТЬ (збережено користувачем)\n\n${memories.map((m) => `- ${m.text}`).join("\n")}\n\nВикористовуй цю інформацію коли релевантно. Не згадуй її явно, якщо не питають.`;
		return { systemPrompt: event.systemPrompt + block };
	});

	// /remember <текст>
	pi.registerCommand("remember", {
		description: "Запам'ятати факт між сесіями: /remember <текст>",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const text = args.trim();
			if (!text) {
				ctx.ui.notify("Використання: /remember <текст>", "warning");
				return;
			}
			const memories = await loadMemories();
			const nextId = memories.reduce((m, e) => Math.max(m, e.id), 0) + 1;
			memories.push({ id: nextId, text, created: new Date().toISOString() });
			await saveMemories(memories);
			ctx.ui.notify(`🧠 Запам'ято #${nextId}: ${text}`, "info");
		},
	});

	// /memories
	pi.registerCommand("memories", {
		description: "Показати збережену пам'ять: /memories",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			const memories = await loadMemories();
			if (memories.length === 0) {
				ctx.ui.notify("Пам'ять порожня. Додай: /remember <текст>", "info");
				return;
			}
			const lines = memories.map((m) => `${m.id}. ${m.text}`);
			ctx.ui.notify(`🧠 Пам'ять (${memories.length}):\n\n${lines.join("\n")}`, "info");
		},
	});

	// /forget <№>|all
	pi.registerCommand("forget", {
		description: "Видалити факт з пам'яті: /forget <№> | /forget all",
		handler: async (args, ctx: ExtensionCommandContext) => {
			const arg = args.trim();
			if (!arg) {
				ctx.ui.notify("Використання: /forget <№> або /forget all", "warning");
				return;
			}
			let memories = await loadMemories();
			if (arg.toLowerCase() === "all") {
				await saveMemories([]);
				ctx.ui.notify("🧹 Пам'ять очищено", "info");
				return;
			}
			const id = parseInt(arg);
			if (isNaN(id)) {
				ctx.ui.notify("Використання: /forget <№> або /forget all", "warning");
				return;
			}
			const before = memories.length;
			memories = memories.filter((m) => m.id !== id);
			if (memories.length === before) {
				ctx.ui.notify(`Факту #${id} немає`, "warning");
				return;
			}
			await saveMemories(memories);
			ctx.ui.notify(`🗑️ Видалено факт #${id}`, "info");
		},
	});
}