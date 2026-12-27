// Depth guard: stop dispatch loops between harnesses.
//
// Why: an agent in harness A can dispatch to B, and B has this skill too. B
// could dispatch back to A, with no person at any prompt. Each `run` passes
// the depth plus 1 to its target. A `run` is refused when the depth reaches
// the maximum. The default maximum is 1, so a dispatched agent cannot dispatch.

export const DEPTH_VAR = "HARNESS_DISPATCH_DEPTH";
export const MAX_DEPTH_VAR = "HARNESS_DISPATCH_MAX_DEPTH";
const DEFAULT_MAX_DEPTH = 1;

/** A non-negative integer from text, or undefined when the text is not one. */
function parseCount(value) {
	if (value === undefined || value === "") return undefined;
	return /^\d{1,6}$/.test(String(value).trim()) ? Number(value) : undefined;
}

/**
 * Read the depth and the maximum from the environment.
 *
 * An unset depth is 0. A depth that is set but not a number is treated as
 * "at the maximum": a broken guard must stop work, not allow it.
 */
export function readDepth(env = process.env) {
	const max = parseCount(env[MAX_DEPTH_VAR]) ?? DEFAULT_MAX_DEPTH;
	const raw = env[DEPTH_VAR];
	if (raw === undefined || raw === "") return { depth: 0, max, valid: true };
	const depth = parseCount(raw);
	return depth === undefined ? { depth: max, max, valid: false } : { depth, max, valid: true };
}

/** `{ allowed, depth, max, message }`. */
export function checkDepth(env = process.env) {
	const { depth, max, valid } = readDepth(env);
	if (depth < max) return { allowed: true, depth, max, message: "" };
	const why = valid
		? `The dispatch depth is ${depth} and the maximum is ${max}.`
		: `${DEPTH_VAR} is not a number.`;
	return {
		allowed: false,
		depth,
		max,
		message: `${why} A dispatched agent cannot dispatch again. Do the task yourself, or ask the operator to raise ${MAX_DEPTH_VAR}.`,
	};
}

/** A copy of the environment with the depth plus 1. */
export function withDepth(env = process.env) {
	const { depth } = readDepth(env);
	return { ...env, [DEPTH_VAR]: String(depth + 1) };
}

// ------------------------------------------------ the limited environment (`--env`)
//
// Why: a target gets the environment of the caller. That holds the API keys of
// other vendors and the session variables of the calling harness (finding F7).
// `--env base` gives the target only the names below, and `--env base,NAME` adds
// names. It is a list of names to keep, not to remove: a list to remove misses each
// new key, as a list of denied tools misses each new tool.
//
// The base list holds what a program needs to start and to find its own sign-in:
// system folders, the user profile, locale, terminal and certificate paths. No
// name in it is a usual place for a secret. The proxy variables are not in it,
// because a proxy URL can hold a password: a machine behind a proxy must add them.
// A shell of the target can still read each file of the user, so this limits what
// a target gets by accident. It is not a sandbox.

const BASE_NAMES = [
	// Windows: without SystemRoot, sockets and PowerShell do not work.
	"SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "OS", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
	"USERPROFILE", "HOMEDRIVE", "HOMEPATH", "USERNAME", "USERDOMAIN", "COMPUTERNAME", "PUBLIC", "ALLUSERSPROFILE",
	"APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
	"CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "PSModulePath", "TEMP", "TMP",
	// POSIX. The bus address and the runtime folder lead to the key store of the desktop.
	"HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME",
	"XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
	// Both.
	"PATH", "TERM", "TZ", "LANG", "LANGUAGE", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS",
	// The folder that holds the settings and the sign-in of a target. Without it, a
	// user who moved the folder would run the target with a different account.
	"CLAUDE_CONFIG_DIR", "CODEX_HOME",
];
// The settings of hd itself (the depth guard needs them), and the locale names.
const BASE_PREFIXES = ["HARNESS_DISPATCH_", "LC_"];

/**
 * Read the value of `--env`.
 *
 * An error message never repeats a name: a caller can write `NAME=secret` here by
 * mistake, and the message goes into the envelope and the logs of the caller.
 *
 * @param {string} [value]  "all", or "base" with more names after commas.
 * @returns {{ keep: string[] | null } | { error: string }}  `keep` null: no limit.
 */
export function parseEnvLimit(value) {
	if (value === undefined || value.trim() === "all") return { keep: null };
	const [mode, ...names] = value.split(",").map((item) => item.trim());
	if (mode !== "base") return { error: '--env must be "all", or "base" with optional names after it, for example base,HTTPS_PROXY.' };
	const bad = names.findIndex((name) => !/^[A-Za-z_][\w.()-]*$/.test(name));
	if (bad >= 0) return { error: `--env: item ${bad + 2} of the list is not a variable name. Give names only, with no value.` };
	return { keep: names };
}

/**
 * The part of an environment that `--env base` keeps.
 * Windows names have no case: `Path` and `PATH` are one variable there.
 */
export function limitEnv(env, keep = [], platform = process.platform) {
	const fold = (name) => (platform === "win32" ? name.toUpperCase() : name);
	const names = new Set([...BASE_NAMES, ...keep].map(fold));
	return Object.fromEntries(Object.entries(env).filter(([name]) => names.has(fold(name)) || BASE_PREFIXES.some((prefix) => fold(name).startsWith(prefix))));
}
