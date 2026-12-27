// Dispatch orchestration: run one task on one target and build the envelope.
//
// The flow of `dispatch`:
//   depth guard -> request checks -> resolve target -> buildInvocation
//   -> spawn (no shell, time limit, tree kill) -> write log -> parseOutput
//   -> envelope -> use record (only when the target program started).
// Every outside effect goes through `deps`, so a test can inject a fake spawn
// function and a temporary folder. No test needs a real target.

import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute } from "../util/exec.mjs";
import { SCHEMA, buildEnvelope, errorEnvelope, DispatchError, truncateText } from "./envelope.mjs";
import { checkDepth, limitEnv, withDepth } from "./guard.mjs";
import { HARNESSES, getHarness } from "./harnesses/index.mjs";
import { cleanupLogFolders, defaultUserKey, ensureLogFolder, logDays, logNamePattern } from "./logs.mjs";
import { proofFor } from "./proved.mjs";
import { PROBE_TIMEOUT_MS, PROCESS_VERSION_CACHE, diagnose, readVersion } from "./resolve.mjs";
import { recordUse } from "./usage.mjs";

/** The real effects. A test replaces any of them. */
export function defaultDeps() {
	return {
		env: process.env,
		exec: execute,
		versionCache: PROCESS_VERSION_CACHE,
		now: () => Date.now(),
		tmpRoot: tmpdir(),
		// The cleanup and the log writer both read it. Without it they used two folders.
		userKey: defaultUserKey(),
		// For the owner check of the log folders. Windows has no user id.
		uid: process.getuid?.(),
		randomId: () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
		isDirectory: (path) => {
			try {
				return statSync(path).isDirectory();
			} catch {
				return false;
			}
		},
	};
}

/**
 * An exec that starts each program with the limited environment of `--env`.
 * A version probe and a server list start the program of the target too, so a
 * limit on the run alone would still hand every variable to it.
 */
function limitedExec(exec, env, keep) {
	if (!keep) return exec;
	const limited = limitEnv(env, keep);
	return (command, args, options) => exec(command, args, { env: limited, ...options });
}

/** Read each temp file. A file that does not exist reads as null. */
function readTempFiles(paths) {
	const contents = {};
	for (const path of paths) {
		try {
			contents[path] = readFileSync(path, "utf8");
		} catch {
			contents[path] = null;
		}
	}
	return contents;
}

/**
 * Write the raw output of the target to the log file in the private folder.
 * The file mode is 0600: the output can hold private code.
 * @returns {string|null} The path, or null when the write failed.
 */
function writeLog(deps, folder, request, result) {
	try {
		// The mode matters only when a cleaner removed the folder during the run.
		mkdirSync(folder, { recursive: true, mode: 0o700 });
		const file = join(folder, `${request.to}-${deps.randomId()}.log`);
		// The envelope `exit_code` is the code of hd. The raw code of the target is kept here.
		const status = `=== exit code: ${result.code ?? "none"}, signal: ${result.signal ?? "none"}, timed out: ${result.timedOut === true} ===`;
		writeFileSync(file, `${status}\n=== stdout ===\n${result.stdout}\n=== stderr ===\n${result.stderr}\n`, { mode: 0o600 });
		return file;
	} catch {
		return null;
	}
}

/**
 * Run one task on one target.
 *
 * @param {object} request  A validated request (see request.mjs).
 * @param {object} [overrides]  Replacement effects (see defaultDeps).
 * @returns {Promise<object>} The result envelope. Never rejects.
 */
export async function dispatch(request, overrides = {}) {
	const deps = { ...defaultDeps(), ...overrides };
	// One place writes the record, so each way out of a started run is counted.
	const run = { started: false, logFolder: undefined };
	const envelope = await runTask(request, deps, run);
	if (run.started) recordUse(deps.env, envelope, deps.now());
	// At the end, so that the cleanup does not delay the start of the target.
	// It never throws. It looks only in the private log folders of this user.
	cleanupLogFolders(deps.tmpRoot, deps.userKey, {
		keep: run.logFolder,
		uid: deps.uid,
		pattern: logNamePattern(HARNESSES.map((adapter) => adapter.id)),
		days: logDays(deps.env),
		nowMs: deps.now(),
	});
	return envelope;
}

/** Why: with a limited environment, a missing key looks the same as a missing sign-in. */
const ENV_SIGN_IN_HINT = "This call used --env: a sign-in that comes from a variable needs its name in --env.";

/** The flow of `dispatch`. It notes in `run` whether the target ran, and its log folder. */
async function runTask(request, deps, run) {
	const startedAt = deps.now();
	const base = { harness: request.to, model: request.model, effort: request.effort, access: request.access };
	// A run can start the target more than once (a version probe, the server list of
	// Codex). A helper of any of them counts, so the note is made at the one place
	// that each start passes.
	let helperMayRun = false;
	const start = limitedExec(deps.exec, deps.env, request.envKeep);
	const exec = async (...call) => {
		const result = await start(...call);
		if (result?.helperMayRun) helperMayRun = true;
		return result;
	};
	const fail = (code, message, extra = {}) =>
		errorEnvelope(code, message, { ...base, helper_may_run: helperMayRun, ...extra, duration_ms: deps.now() - startedAt });

	// Rule 1 of section 8. This runs first, so a loop stops before any other work.
	const depth = checkDepth(deps.env);
	if (!depth.allowed) return fail("depth-exceeded", depth.message);

	const adapter = getHarness(request.to);
	if (!adapter) return fail("usage", `Unknown target "${request.to}".`, { harness: null });

	const caps = adapter.capabilities;
	if (request.resume && !caps.resume) return fail("usage", `${adapter.name} cannot resume a session.`);
	if (request.schema && !caps.schema) return fail("usage", `${adapter.name} cannot enforce a JSON Schema.`);
	// A cap that is silently ignored is worse than none.
	if (request.maxCostUsd && !caps.maxCost) return fail("usage", `${adapter.name} cannot enforce a cost cap. Remove --max-cost, or use --to claude.`);
	if (request.effort && !caps.efforts.includes(request.effort)) {
		return fail("usage", caps.efforts.length > 0 ? `${adapter.name} accepts these effort levels: ${caps.efforts.join(", ")}.` : `${adapter.name} has no option for the effort. Remove --effort.`);
	}
	if (!deps.isDirectory(request.cwd)) return fail("usage", `The working directory does not exist: ${request.cwd}`);

	const found = await diagnose(adapter, deps.env, { exec, versionCache: deps.versionCache });
	if (found.state !== "ok") return fail(found.state, found.message);

	// Temp files live in one folder for this run. The folder is deleted at the end.
	// The private folder (mode 0700 on POSIX) also holds the logs of this user.
	let privateFolder;
	try {
		privateFolder = ensureLogFolder(deps.tmpRoot, deps.userKey, { uid: deps.uid });
	} catch (error) {
		// A folder that the check refused is never used. Stop before the target
		// starts, so that the run uses no plan quota.
		return fail("target-error", `hd cannot make a private log folder in the temporary folder ${deps.tmpRoot} (${error.code ?? error.message}). The target did not start. Correct TEMP or TMPDIR, and run the command again.`);
	}
	run.logFolder = privateFolder;
	const runFolder = join(privateFolder, `run-${deps.randomId()}`);
	const ctx = {
		env: deps.env,
		request,
		tempFile(name) {
			mkdirSync(runFolder, { recursive: true });
			return join(runFolder, name);
		},
	};

	try {
		let invocation;
		try {
			// An adapter can need a no-model call first (Codex read: the MCP server list).
			// Its result goes into `ctx`, so that `buildInvocation` stays pure.
			if (adapter.prepare) {
				Object.assign(ctx, await adapter.prepare(request, { command: found.command, prefixArgs: found.prefixArgs, exec }));
			}
			invocation = adapter.buildInvocation(request, ctx);
		} catch (error) {
			if (error instanceof DispatchError) return fail(error.code, error.message);
			throw error;
		}

		const result = await exec(found.command, [...found.prefixArgs, ...invocation.args], {
			cwd: request.cwd,
			env: withDepth(request.envKeep ? limitEnv(deps.env, request.envKeep) : deps.env),
			timeoutMs: request.timeoutSec * 1000,
			input: invocation.stdin ?? undefined,
			killTree: true,
		});
		if (!result.spawnError) run.started = true;
		const logFile = writeLog(deps, privateFolder, request, result);
		const duration = deps.now() - startedAt;
		const after = { log_file: logFile, duration_ms: duration };

		// The OS refuses a command line that is too long (Windows: 32,767
		// characters after quote escaping). The target exists, so this is not
		// exit code 3. The caller must shorten the prompt or the schema.
		if (["ENAMETOOLONG", "E2BIG"].includes(result.spawnError?.code)) {
			return fail("prompt-too-long", `The command line for ${adapter.name} is too long for this operating system (${result.spawnError.code}). Write a shorter brief, or a smaller schema.`, after);
		}
		if (result.spawnError) {
			return fail("not-startable", `${adapter.name} could not be started (${result.spawnError.code ?? "spawn error"}).`, after);
		}
		if (result.timedOut) {
			return fail("timeout", `${adapter.name} did not finish within ${request.timeoutSec} seconds. hd stopped it.${result.code === 0 ? " It ended by itself during the stop, so its output in the log file can be complete." : ""}${helperMayRun ? " A helper process of the target can still run (helper_may_run). See docs/safety.md." : ""}`, after);
		}

		let parsed;
		try {
			parsed = adapter.parseOutput(result, {
				...ctx,
				invocation,
				tempContents: readTempFiles(invocation.tempFiles ?? []),
			});
		} catch (error) {
			return fail("bad-output", `The output of ${adapter.name} could not be read: ${error.message}`, after);
		}

		const failed = parsed.ok === true ? null : { code: parsed.error?.code ?? "target-error", message: parsed.error?.message ?? "The target failed." };
		if (failed?.code === "not-authenticated" && request.envKeep) failed.message += ` ${ENV_SIGN_IN_HINT}`;

		const cut = truncateText(parsed.text, request.maxChars);
		return buildEnvelope({
			...base,
			model: parsed.model ?? request.model,
			session_id: parsed.session_id,
			text: cut.text,
			structured: parsed.structured,
			truncated: cut.truncated,
			usage: parsed.usage ?? undefined,
			cost_usd: parsed.cost_usd,
			denied_actions: parsed.denied_actions,
			helper_may_run: helperMayRun,
			error: failed,
			...after,
		});
	} catch (error) {
		// A defect in this tool, or an exec double that broke its contract.
		return fail("target-error", `Internal error of hd: ${error?.message ?? error}`);
	} finally {
		try {
			rmSync(runFolder, { recursive: true, force: true });
		} catch {
			// A temp folder that cannot be deleted is not a failure of the task.
		}
	}
}

/** `list`: each target, its executable and its version. No model call. */
export async function listTargets(overrides = {}) {
	const deps = { ...defaultDeps(), ...overrides };
	// In parallel: a slow target must not add its probe time to the others.
	// `Promise.all` keeps the order of the adapters.
	const targets = await Promise.all(HARNESSES.map(async (adapter) => {
		const found = await diagnose(adapter, deps.env, { exec: deps.exec, versionCache: deps.versionCache });
		const entry = { id: adapter.id, name: adapter.name, cli: adapter.cli, installed: found.state !== "not-installed", startable: false, probe: null, executable: null, via: null, version: null };
		if (found.state === "ok") {
			const probe = await readVersion(found, deps.exec, adapter.versionArgs, deps.versionCache);
			// `probe: "slow"` means no answer in time, twice. `startable` is then null (unknown), not false.
			Object.assign(entry, { startable: probe.startable, probe: probe.probe, executable: found.command, via: found.via, version: probe.version });
		}
		return entry;
	}));
	return { schema: SCHEMA, ok: true, command: "list", targets };
}

/**
 * `doctor`: installed, startable, signed in. No model call.
 * `authenticated` is true, false, or null (unknown: the target has no check).
 * The exit code follows the worst target: 3 not available, 1 not signed in or
 * too slow to answer (`probe: "slow"`).
 * `proof` compares the version with the table of proved versions. It changes
 * neither `ok` nor the exit code: an unproved version is a risk to weigh, not a
 * fault, and a vendor update must not stop a caller that reads the exit code.
 * With `envKeep` the programs start with the limited environment of `--env`.
 */
export async function doctor(selection, overrides = {}, { envKeep = null } = {}) {
	const deps = { ...defaultDeps(), ...overrides };
	deps.exec = limitedExec(deps.exec, deps.env, envKeep);
	const adapters = selection ? [getHarness(selection)] : HARNESSES;
	// In parallel, for the same reason as in `listTargets`. Each target has its own `check`.
	const checks = await Promise.all(adapters.map(async (adapter) => {
		const found = await diagnose(adapter, deps.env, { exec: deps.exec, versionCache: deps.versionCache });
		const check = { id: adapter.id, installed: found.state !== "not-installed", startable: false, probe: null, authenticated: null, version: null, proof: proofFor(adapter.id, null), notes: [] };
		if (found.state !== "ok") {
			check.notes.push(found.message);
			return check;
		}
		const probe = await readVersion(found, deps.exec, adapter.versionArgs, deps.versionCache);
		check.startable = probe.startable;
		check.probe = probe.probe;
		check.version = probe.version;
		check.proof = proofFor(adapter.id, probe.version);
		if (check.proof.matches === false) {
			check.notes.push(
				check.proof.version === null
					? `Read access of ${adapter.name} has no recorded live proof. See docs/safety.md.`
					: `Read access was proved with ${adapter.name} ${check.proof.version} on ${check.proof.date}, not with the installed version ${probe.version}. An update can change what read access means. See docs/safety.md.`,
			);
		}
		if (found.slowCopies > 0) {
			check.notes.push(`${found.slowCopies} other ${found.slowCopies === 1 ? "copy" : "copies"} of ${adapter.name} did not answer --version in time. ${found.slowCopies === 1 ? "It was" : "They were"} left out of the version comparison.`);
		}
		if (probe.probe === "slow") {
			check.notes.push(`${adapter.name} did not answer --version within ${PROBE_TIMEOUT_MS / 1000} seconds, in two tries. A first start can be slow. Run \`hd doctor\` again.`);
		} else if (!probe.startable) check.notes.push(`${adapter.name} did not answer --version.`);
		else if (adapter.authCheck) {
			const result = await deps.exec(found.command, [...found.prefixArgs, ...adapter.authCheck.args], { timeoutMs: 20_000, killTree: true });
			check.authenticated = result.spawnError || result.timedOut ? null : adapter.authCheck.parse(result);
			if (check.authenticated === false) check.notes.push(`${adapter.name} is not signed in. Sign in to it in a terminal.${envKeep ? ` ${ENV_SIGN_IN_HINT}` : ""}`);
		} else {
			check.notes.push("This target has no sign-in status command. Authentication is unknown.");
		}
		return check;
	}));
	// A slow target is unknown, not broken: it is not "unavailable" (exit 3).
	// It is not "ok" either, so it gives exit code 1 until a later run answers.
	const unavailable = checks.some((check) => !check.installed || check.startable === false);
	const signedOut = checks.some((check) => check.authenticated === false);
	const slow = checks.some((check) => check.probe === "slow");
	return { schema: SCHEMA, ok: !unavailable && !signedOut && !slow, command: "doctor", exit_code: unavailable ? 3 : signedOut || slow ? 1 : 0, targets: checks };
}

/** `models`: the model ids of a target, where its CLI can list them. */
export async function listModels(id, overrides = {}) {
	const deps = { ...defaultDeps(), ...overrides };
	const adapter = getHarness(id);
	const done = (fields) => ({ schema: SCHEMA, command: "models", harness: id, models: [], supported: false, ...fields });
	if (!adapter?.listModels) {
		return done({ ok: true, exit_code: 0, note: "This target has no model list command. Pass a model id with --model." });
	}
	const found = await diagnose(adapter, deps.env, { exec: deps.exec, versionCache: deps.versionCache });
	if (found.state !== "ok") return done({ ok: false, exit_code: 3, error: { code: found.state, message: found.message } });
	const result = await deps.exec(found.command, [...found.prefixArgs, ...adapter.listModels.args], { timeoutMs: 30_000, killTree: true });
	if (result.spawnError || result.timedOut || result.code !== 0) {
		return done({ ok: false, exit_code: 1, supported: true, error: { code: "target-error", message: `${adapter.name} could not list models.` } });
	}
	return done({ ok: true, exit_code: 0, supported: true, models: adapter.listModels.parse(result) });
}
