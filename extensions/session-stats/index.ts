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

// Відсоток зайнятого диска для cwd (df -P)
async function diskPct(cwd: string): Promise<number> {
	try {
		const res = await pi.exec("df", ["-P", cwd]);
		if (res.code !== 0) return 0;
		const line = res.stdout.trim().split("\n")[1] ?? "";
		const pct = parseInt(line.split(/\s+/)[4]?.replace("%", "") ?? "");
		return Number.isFinite(pct) ? pct : 0;
	} catch {
		return 0;
	}
}

const DISK_WARN_THRESHOLD = 90;

export default function (pi: ExtensionAPI) {
	let turns = 0;
	let diskWarned = false;

	pi.on("session_start", async (_event, ctx) => {
		turns = 0;
		diskWarned = false;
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
		const pct = await diskPct(ctx.cwd);
		const disk = pct >= DISK_WARN_THRESHOLD ? theme.fg("error", ` ⚠️${pct}%`) : "";
		const stats = theme.fg("dim", ` ${turns}t ↑${fmt(input)} ↓${fmt(output)} $${cost.toFixed(3)}${todos}${disk}`);
		ctx.ui.setStatus("session-stats", dot + stats);
		if (pct >= DISK_WARN_THRESHOLD && !diskWarned) {
			diskWarned = true;
			ctx.ui.notify(`⚠️ Диск зайнятий на ${pct}% — переглянь /disk і /clean`, "warning");
		}
	}
}