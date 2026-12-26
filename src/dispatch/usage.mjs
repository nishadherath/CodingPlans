// The use record: one JSON line for each run that started a target program.
//
// Why: the caller sees the usage of one run only. The record shows what
// dispatch costs over time, by target and model (`hd usage`).
//
// Privacy: the record holds counts and settings only. It holds no prompt or
// answer text, no file path, no session id and no account name. `entryFor` copies
// named fields, so a new envelope field cannot reach the file by accident. The
// one free-text field is `model`, which comes from `--model`: `modelName` limits it.

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { SCHEMA } from "./envelope.mjs";
import { parseJsonLines, redact } from "./parse.mjs";

const TOKEN_FIELDS = ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens", "total_tokens"];

/**
 * The path of the record file, or null when there is none.
 *
 * The home folder comes from the given environment only, with no fallback to
 * the account of this process. So a caller with a synthetic environment (a
 * test) can never write to the real home folder.
 */
export function usageFile(env) {
	if (env.HARNESS_DISPATCH_USAGE_FILE) return resolve(env.HARNESS_DISPATCH_USAGE_FILE);
	const home = env.USERPROFILE || env.HOME;
	return home ? join(home, ".harness-dispatch", "usage.jsonl") : null;
}

// Each usual way to say "no" turns the record off: a user who sets `0` means it.
const isOff = (env) => ["off", "0", "false", "no"].includes(String(env.HARNESS_DISPATCH_USAGE ?? "").trim().toLowerCase());

// A model id is a short token. Anything else (a path, a sentence, an id of a
// session) came from a wrong `--model` value and must not reach the file.
const MODEL_ID = /^[A-Za-z0-9][\w.:[\]-]{0,63}$/;
const modelName = (model) => (model === null || model === undefined ? null : MODEL_ID.test(model) ? redact(model) : "[other]");

/** The record line of one result envelope. */
function entryFor(envelope, nowMs) {
	return {
		ts: new Date(nowMs).toISOString(),
		target: envelope.harness,
		model: modelName(envelope.model),
		effort: envelope.effort,
		access: envelope.access,
		ok: envelope.ok,
		error: envelope.error?.code ?? null,
		exit_code: envelope.exit_code,
		duration_ms: envelope.duration_ms,
		usage: envelope.usage,
		cost_usd: envelope.cost_usd,
	};
}

/**
 * Append one line. It never throws: the record is a side product, and a full
 * disk must not turn a finished task into a failed one.
 */
export function recordUse(env, envelope, nowMs) {
	try {
		const file = isOff(env) ? null : usageFile(env);
		if (!file) return;
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		appendFileSync(file, `${JSON.stringify(entryFor(envelope, nowMs))}\n`, { mode: 0o600 });
	} catch {
		// See the comment above.
	}
}

/** Add a number to a sum. The sum stays null until one run reports a value. */
const add = (sum, value) => (typeof value === "number" && Number.isFinite(value) ? (sum ?? 0) + value : sum);

/** `usage`: totals by target and model. */
export function summarizeUsage(env) {
	const file = usageFile(env);
	const report = (fields) => ({ schema: SCHEMA, ok: true, command: "usage", exit_code: 0, file, recording: !isOff(env) && file !== null, skipped_lines: 0, totals: [], ...fields });

	let text = "";
	try {
		if (file) text = readFileSync(file, "utf8");
	} catch (error) {
		// No file means no runs yet.
		if (error.code !== "ENOENT") {
			return report({ ok: false, exit_code: 2, error: { code: "usage", message: `Cannot read the use record: ${error.code ?? "read error"}` } });
		}
	}

	const entries = parseJsonLines(text).filter((entry) => typeof entry.target === "string");
	const groups = new Map();
	for (const entry of entries) {
		const model = typeof entry.model === "string" ? entry.model : null;
		const key = JSON.stringify([entry.target, model]);
		if (!groups.has(key)) {
			groups.set(key, { target: entry.target, model, runs: 0, failed: 0, duration_ms: 0, ...Object.fromEntries(TOKEN_FIELDS.map((name) => [name, null])), cost_usd: null, runs_with_cost: 0 });
		}
		const total = groups.get(key);
		total.runs += 1;
		if (entry.ok !== true) total.failed += 1;
		total.duration_ms = add(total.duration_ms, entry.duration_ms);
		for (const name of TOKEN_FIELDS) total[name] = add(total[name], entry.usage?.[name]);
		total.cost_usd = add(total.cost_usd, entry.cost_usd);
		if (typeof entry.cost_usd === "number") total.runs_with_cost += 1;
	}

	const totals = [...groups.values()];
	// Round the money sums: binary fractions print as 0.30000000000000004.
	for (const total of totals) if (total.cost_usd !== null) total.cost_usd = Math.round(total.cost_usd * 1e6) / 1e6;
	const lineCount = text.split("\n").filter((line) => line.trim()).length;
	return report({ skipped_lines: lineCount - entries.length, totals });
}
