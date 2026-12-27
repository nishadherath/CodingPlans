#!/usr/bin/env node
// Install the harness-dispatch skill into the skill folders of coding agent
// harnesses.
//
// Two ways to run it: `node scripts/install-skill.mjs` in a clone, or the
// command `harness-dispatch-install` of the package (bin/).
//
// Safe by default:
//   - The default is a DRY RUN. A change needs --apply.
//   - A folder that this installer did not make is never replaced or removed.
//     The marker file `.harness-dispatch-install.json` proves who made it.
//   - Without --target, only harnesses whose home folder exists are used.
//   - --home <dir> replaces the home folder. The tests use it.
//   - --check only reads. It compares the installed files with the repository.
//
// Rule for agent sessions: do not run this script with --apply on the real
// home folder. The operator does that after acceptance.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL_NAME = "harness-dispatch";
export const MARKER = ".harness-dispatch-install.json";

/**
 * Skill folders. Each folder gets one install step.
 * `root` is the folder that shows the harness is present.
 * `serves` names the harnesses that read the folder. The plan prints it, so
 * the operator sees why the folder exists.
 *
 * Proof (stage H5, 2026-11-21): ZCode, OpenCode, Cline and DeepSeek Harness
 * each read the shared folder `~/.agents/skills`. So they have no folder of
 * their own here. A second copy in the own folder of ZCode or OpenCode only
 * made the harness find the skill two times. Antigravity does not read the
 * shared folder.
 */
export const TARGETS = [
	{ id: "claude", skills: [".claude", "skills"], root: [".claude"], serves: ["Claude Code"] },
	{ id: "codex", skills: [".codex", "skills"], root: [".codex"], serves: ["Codex"] },
	{ id: "antigravity", skills: [".gemini", "config", "skills"], root: [".gemini"], serves: ["Antigravity"] },
	{ id: "agents", skills: [".agents", "skills"], root: [".agents"], serves: ["ZCode", "OpenCode", "Cline", "DeepSeek Harness"] },
];

/**
 * Harness ids that resolve to the folder of another target. The operator can
 * name the harness, and the installer picks the folder that the harness reads.
 */
export const ALIASES = { zcode: "agents", opencode: "agents", cline: "agents", deepseek: "agents" };

/** Every id that `--target` accepts. */
const KNOWN_IDS = [...TARGETS.map((t) => t.id), ...Object.keys(ALIASES)];

/** The help text. `command` is the way this run was started. */
const help = (command) => `Install the harness-dispatch skill.

Usage:
  ${command} [--target <id>]... [--home <dir>] [--apply] [--uninstall]
  ${command} --check [--target <id>]... [--home <dir>]

  --target <id>   One of: ${KNOWN_IDS.join(", ")}. Can be repeated.
                  The ids zcode, opencode, cline and deepseek select the shared
                  folder of the target "agents". These harnesses read it.
                  Default: each folder whose harness home folder exists.
  --home <dir>    Use this home folder. Default: your home folder.
  --apply         Make the changes. Without it, the script only prints them.
  --uninstall     Remove folders that this installer made.
  --check         Compare every file of each installed copy with the copy that
                  comes with this installer (all but the marker file). An extra, a missing or a changed
                  file, or a link, gives "different". Print one line for each
                  folder: current, different, missing or not installed by the
                  installer. Write nothing.
                  Exit code 0: no installed copy is different. 1: one is
                  different. 2: usage error. Do not use it with --apply or --uninstall.
`;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Parse argv. Returns { options } or { error }. */
export function parseArgs(argv) {
	const options = { targets: [], home: undefined, apply: false, uninstall: false, check: false, help: false };
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token === "--apply") options.apply = true;
		else if (token === "--uninstall") options.uninstall = true;
		else if (token === "--check") options.check = true;
		else if (token === "--help" || token === "-h") options.help = true;
		else if (token === "--target" || token === "--home") {
			const value = argv[++i];
			if (value === undefined) return { error: `The flag ${token} needs a value.` };
			if (token === "--home") options.home = value;
			else if (KNOWN_IDS.includes(value)) options.targets.push(value);
			else return { error: `Unknown target "${value}". Known targets: ${KNOWN_IDS.join(", ")}.` };
		} else return { error: `Unknown argument "${token}".` };
	}
	if (options.check && (options.apply || options.uninstall)) {
		return { error: "The flag --check only reads. Do not use it with --apply or --uninstall." };
	}
	return { options };
}

const exists = (path) => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};

/**
 * The command that installs the folder of one target.
 * A `--home` of this run is part of it: without it, the command would write to
 * the real home folder. The path of this script is for the folder of the caller.
 */
export function installCommand(id, home) {
	const path = relative(process.cwd(), fileURLToPath(import.meta.url)).replaceAll("\\", "/");
	return `node ${path.includes(" ") ? `"${path}"` : path} --target ${id} --apply${home === undefined ? "" : ` --home "${resolve(home)}"`}`;
}

/**
 * Decide what to do for each target. This function reads the file system and
 * changes nothing.
 *
 * One folder gets one step. Two ids that resolve to the same folder (for
 * example `zcode` and `cline`) give one step.
 *
 * @returns {Array<{ id: string, action: string, dest: string, serves: string[], note: string }>}
 *   action: copy | replace | remove | skip | none
 *   absent: true when the step is a skip because the harness folder does not exist.
 */
export function plan({ home, targets, uninstall }) {
	const explicit = targets.length > 0;
	const wanted = new Set(targets.map((id) => ALIASES[id] ?? id));
	const selected = explicit ? TARGETS.filter((t) => wanted.has(t.id)) : TARGETS;
	return selected.map((target) => {
		const dest = join(home, ...target.skills, SKILL_NAME);
		const step = (action, note) => ({ id: target.id, action, dest, serves: target.serves, note });
		// `absent` marks the one skip that `--target` overrides.
		if (!explicit && !exists(join(home, ...target.root))) return { ...step("skip", "harness folder not found"), absent: true };
		const present = existsSync(dest);
		const ours = present && existsSync(join(dest, MARKER));
		if (uninstall) {
			if (!present) return step("none", "nothing to remove");
			if (!ours) return step("skip", "exists, and this installer did not make it: left alone");
			return step("remove", "remove");
		}
		if (!present) return step("copy", "copy");
		if (!ours) return step("skip", "exists, and this installer did not make it: left alone");
		return step("replace", "replace the earlier install");
	});
}

/**
 * The files of the skill. A fixed list, because the source folder can hold a file
 * that Git ignores (`.DS_Store`, a log). Such a file must not go to a harness,
 * and must not make --check say "different".
 */
export const SHIPPED_FILES = ["SKILL.md", join("scripts", "hd.mjs")];

/**
 * The relative paths of all files below `root`, sorted, without the marker.
 * Null when the tree holds a link or another special entry: --check does not
 * follow a link, because the files behind it are not the installed copy.
 */
function fileList(root, folder = "") {
	const files = [];
	for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) {
			const inner = fileList(root, path);
			if (!inner) return null;
			files.push(...inner);
		} else if (!entry.isFile()) return null;
		else if (path !== MARKER) files.push(path);
	}
	return files.sort();
}

/** True when `dest` holds the shipped files with the same bytes, and no other file. */
function sameFiles(source, dest) {
	try {
		const found = fileList(dest);
		if (!found || SHIPPED_FILES.join("\0") !== found.join("\0")) return false;
		return SHIPPED_FILES.every((file) => readFileSync(join(source, file)).equals(readFileSync(join(dest, file))));
	} catch {
		return false; // A folder or a file that cannot be read counts as different.
	}
}

/**
 * Compare each installed copy with the repository copy. Reads only.
 *
 * `plan` is not used here: it skips a harness whose home folder is absent, and
 * --check must say `missing` for each folder it was asked about.
 *
 * @returns {Array<{ id: string, dest: string, status: "current"|"different"|"missing"|"foreign" }>}
 */
export function check({ home, targets, source }) {
	const wanted = new Set(targets.map((id) => ALIASES[id] ?? id));
	const selected = wanted.size > 0 ? TARGETS.filter((t) => wanted.has(t.id)) : TARGETS;
	return selected.map((target) => {
		const dest = join(home, ...target.skills, SKILL_NAME);
		const row = (status) => ({ id: target.id, dest, status });
		if (!existsSync(dest)) return row("missing");
		// Without the marker this installer did not make the folder: report it, never judge it.
		if (!existsSync(join(dest, MARKER))) return row("foreign");
		return row(sameFiles(source, dest) ? "current" : "different");
	});
}

/** Do the planned actions. Returns the list of results, with `error` on failure. */
export function apply(steps, source) {
	return steps.map((step) => {
		try {
			if (step.action === "remove") rmSync(step.dest, { recursive: true, force: true });
			else if (step.action === "copy" || step.action === "replace") {
				if (step.action === "replace") rmSync(step.dest, { recursive: true, force: true });
				mkdirSync(dirname(step.dest), { recursive: true });
				for (const file of SHIPPED_FILES) cpSync(join(source, file), join(step.dest, file));
				writeFileSync(
					join(step.dest, MARKER),
					`${JSON.stringify({ tool: "harness-dispatch-installer", skill: SKILL_NAME, installed_at: new Date().toISOString() }, null, 2)}\n`,
				);
			}
			return { ...step, done: true };
		} catch (error) {
			return { ...step, done: false, error: error.message };
		}
	});
}

/**
 * Run the installer. Returns the exit code: 0 done, 1 a step failed or was
 * refused (--check: a copy is different), 2 bad usage.
 *
 * `io.command` is the name of the package command, when the run came from it.
 * The person then has no script path to copy: `npx` keeps the files in its cache.
 */
export function main(argv, io = {}) {
	const out = io.stdout ?? ((text) => process.stdout.write(text));
	const err = io.stderr ?? ((text) => process.stderr.write(text));
	const parsed = parseArgs(argv);
	if (parsed.error) {
		err(`install-skill: ${parsed.error}\n`);
		return 2;
	}
	const { options } = parsed;
	if (options.help) {
		out(help(io.command ?? "node scripts/install-skill.mjs"));
		return 0;
	}

	const source = join(repoRoot, "skill", SKILL_NAME);
	if (options.check) {
		const label = { current: "current", different: "different", missing: "missing", foreign: "not installed by the installer" };
		const rows = check({ home: resolve(options.home ?? homedir()), targets: options.targets, source });
		for (const row of rows) out(`${row.id.padEnd(12)} ${label[row.status].padEnd(30)} ${row.dest}\n`);
		return rows.some((row) => row.status === "different") ? 1 : 0;
	}
	if (!options.uninstall && !(existsSync(join(source, "SKILL.md")) && existsSync(join(source, "scripts", "hd.mjs")))) {
		err("install-skill: the skill folder is incomplete. Run `npm run build:dist` first.\n");
		return 1;
	}

	const home = resolve(options.home ?? homedir());
	const steps = plan({ home, targets: options.targets, uninstall: options.uninstall });
	const verb = { copy: "copy", replace: "replace", remove: "remove" };
	const past = { copy: "copied", replace: "replaced", remove: "removed" };
	// The plan names the harnesses that read each folder, so the operator sees the reason for it.
	const readers = (step) => `  (read by ${step.serves.join(", ")})`;
	// A skipped folder is not a dead end: the line names the command that installs
	// there. The command ends the line, so that the operator can copy it.
	const howTo = (step) => {
		if (!step.absent || options.uninstall) return "";
		if (io.command) return `. To install there, run the same command again with: --target ${step.id} --apply`;
		return `. To install there: ${installCommand(step.id, options.home)}`;
	};

	if (!options.apply) {
		out(`Dry run. Home folder: ${home}\n`);
		for (const step of steps) {
			out(
				verb[step.action]
					? `  would ${verb[step.action]}  ${step.id}  ${step.dest}${readers(step)}\n`
					: `  ${step.action.padEnd(11)} ${step.id}  ${step.note}${readers(step)}${howTo(step)}\n`,
			);
		}
		out("No file was changed. Add --apply to make these changes.\n");
		// A dry run reports a conflict as exit code 0: nothing failed.
		return 0;
	}

	let code = 0;
	for (const result of apply(steps, source)) {
		if (result.error) {
			err(`  FAILED  ${result.id}  ${result.error}\n`);
			code = 1;
		} else if (past[result.action]) out(`  ${past[result.action].padEnd(8)} ${result.id}  ${result.dest}${readers(result)}\n`);
		else {
			out(`  ${result.action.padEnd(11)} ${result.id}  ${result.note}${readers(result)}${howTo(result)}\n`);
			if (result.action === "skip" && result.note.startsWith("exists")) code = 1;
		}
	}
	return code;
}

// Compare real paths: Node gives argv[1] as typed, and import.meta.url without
// links. Without this, a run through a linked folder does nothing and says nothing.
const isScript = () => {
	try {
		return realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url));
	} catch {
		return false;
	}
};

if (process.argv[1] && isScript()) process.exitCode = main(process.argv.slice(2));
