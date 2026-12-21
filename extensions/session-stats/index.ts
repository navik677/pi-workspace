/**
 * Session Stats — статус-лінія в footer з токен-статистикою та вартістю
 *
 * Показує: кількість turns, вхідні/вихідні токени, вартість, git-гілку.
 * Оновлюється на кожному turn_end.
 */

import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import fs from "node:fs/promises";
import path from "node:path";

const fmt = (n: number) => (n < 1000 ? `${n}` : `${(n / 1000).toFixed(1)}k`);

// Лічильник задач з .pi-todos.json (команда /todo)
async function todoCount(cwd: string): Promise<string> {
	try {
		const raw = await fs.readFile(path.join(cwd, ".pi-todos.json"), "utf8");
		const todos = JSON.parse(raw) as Array<{ done: boolean }>;
		const open = todos.filter((t) => !t.done).length;
		if (open === 0) return "";
		return ` 📋${open}`;
	} catch {
		return "";
	}
}

export default function (pi: ExtensionAPI) {
	let turns = 0;

	pi.on("session_start", async (_event, ctx) => {
		turns = 0;
		update(ctx);
	});

		pi.on("turn_end", async (_event, ctx) => {
			turns++;
			update(ctx);
		});

	async function update(ctx: any) {
		// У не-UI режимах (pi -p, RPC без UI) ctx.ui неактивний — мовчка пропускаємо
		if (!ctx.hasUI) return;
		let input = 0;
		let output = 0;
		let cost = 0;
		for (const e of ctx.sessionManager.getBranch()) {
			if (e.type === "message" && e.message?.role === "assistant") {
				const m = e.message as AssistantMessage;
				input += m.usage?.input ?? 0;
				output += m.usage?.output ?? 0;
				cost += m.usage?.cost?.total ?? 0;
			}
		}
		const theme = ctx.ui.theme;
		const dot = theme.fg("accent", "●");
		const todos = await todoCount(ctx.cwd);
		const stats = theme.fg("dim", ` ${turns}t ↑${fmt(input)} ↓${fmt(output)} $${cost.toFixed(3)}${todos}`);
		ctx.ui.setStatus("session-stats", dot + stats);
	}
}