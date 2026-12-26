// PostToolUse hook for Edit, Write and NotebookEdit: change CRLF to LF in the file that the tool wrote.
//
// Why: on the operator's Windows machine the edit tools leave CRLF in the file,
// and `.gitattributes` needs LF. This hook removes a manual step after each edit.
//
// Input: the hook JSON on stdin. The edited path is `tool_input.file_path`
// (Edit, Write) or `tool_input.notebook_path` (NotebookEdit).
// Rule: this script never fails the edit. It exits with 0 on each problem and
// writes the reason to stderr only. It has no dependencies.

import { readFileSync, writeFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 20 * 1024 * 1024;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Pull the edited path out of the hook JSON. Returns null when there is none. */
export function editedPath(json) {
	let data;
	try {
		data = JSON.parse(json);
	} catch {
		return null;
	}
	const input = data && typeof data === "object" ? data.tool_input : null;
	const path = input?.file_path ?? input?.notebook_path;
	return typeof path === "string" && path !== "" ? path : null;
}

/** True when `path` is inside `dir` and not inside a `.git` folder. */
export function isInside(dir, path) {
	const rel = relative(dir, path);
	const parts = rel.split(sep);
	if (rel === "" || parts[0] === ".." || isAbsolute(rel)) return false;
	// Windows folds case, so `.GIT` is the same folder as `.git`.
	return !parts.some((part) => part.toLowerCase() === ".git");
}

/**
 * Rewrite one file with LF. Returns "converted", "unchanged" or a skip reason.
 * `base` is the project folder (a parameter so that the tests can use a scratch folder).
 */
export function ensureLf(json, base = root) {
	const given = editedPath(json);
	if (!given) return "no path";
	const full = resolve(base, given);
	let real;
	try {
		real = realpathSync(full);
	} catch {
		return "missing file";
	}
	// realpath of the base too: a symlinked temp folder would otherwise look outside.
	if (!isInside(realpathSync(base), real)) return "outside project";
	// A file of this size is not an edit of a tool, and a slow write can pass the hook limit.
	if (statSync(real).size > MAX_BYTES) return "too large";
	const bytes = readFileSync(real);
	if (bytes.includes(0)) return "binary";
	if (!bytes.includes(13)) return "unchanged";
	// Only CRLF pairs change. A lone CR stays, because it can be data.
	const text = bytes.toString("latin1").replace(/\r\n/g, "\n");
	writeFileSync(real, Buffer.from(text, "latin1"));
	return "converted";
}

// Run only when started as a script, not when a test imports it.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		const result = ensureLf(readFileSync(0, "utf8"));
		if (result !== "converted" && result !== "unchanged") console.error(`ensure-lf: skipped (${result})`);
	} catch (error) {
		console.error(`ensure-lf: ${error?.message ?? error}`);
	}
	process.exit(0);
}
