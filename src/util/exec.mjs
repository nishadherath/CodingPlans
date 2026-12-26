// Child-process helpers.
//
// Three rules learned the hard way while bringing these providers up on Windows:
//
//  1. Never spawn a bare command name. Bun-compiled hosts (Cline ships one)
//     spawn via libuv's uv_spawn, which does NOT apply Windows PATHEXT
//     resolution. `codex` on PATH usually resolves to an extensionless npm
//     shim plus `codex.cmd`, and *neither* is spawnable by name. Resolving an
//     absolute path ourselves is the only portable way.
//
//  2. Always bound the wait. A wedged child must surface as a timeout with the
//     tail of its stderr, not as a hang that looks like a slow model.
//
//  3. A timeout must stop the whole process tree. A coding agent CLI starts
//     helpers (npm launchers, shells, language servers). Killing only the
//     direct child leaves them running and they keep the output pipes open.
//     `killTree` and `execute` implement this rule for the dispatch engine.
//     The same rule applies when a signal stops the caller: `withStopSignals`.

import { spawn } from "node:child_process";
import { join } from "node:path";

import { snapshotStop } from "./windows-tree.mjs";

/**
 * The longest wait for the stop of a tree on Windows. It takes 1 second on an
 * idle machine and was seen to take more than 30 on a very loaded one. A longer
 * wait could pass the margin between `--timeout` and the time limit of the
 * caller (docs/usage.md).
 */
const KILL_LIMIT_MS = 45_000;

/** When taskkill needs longer than this, the second way starts beside it. */
const TASKKILL_ALONE_MS = 3000;

/**
 * The signals that a caller, a terminal or a service manager sends to end a
 * program, with their POSIX numbers. The numbers are not read from `node:os`:
 * the bundle has one scope for built-in modules, and `constants` of `node:fs`
 * is there already.
 */
const STOP_SIGNALS = { SIGTERM: 15, SIGINT: 2, SIGHUP: 1 };

/** After a stop signal: the longest wait for the output pipes, and for the whole end. */
const STOP_GRACE_MS = 1000;
const STOP_LIMIT_MS = 2000;

/** The stop function of each child that `execute` runs now. */
const running = new Set();

/** True after a stop signal. Then `execute` starts no new child. */
let stopping = false;

export class ExecError extends Error {
	constructor(message, { code, stdout = "", stderr = "", timedOut = false, command = "" } = {}) {
		super(message);
		this.name = "ExecError";
		this.code = code;
		this.stdout = stdout;
		this.stderr = stderr;
		this.timedOut = timedOut;
		this.command = command;
	}
}

/** Absolute path of taskkill.exe. The fallback needs "\\": "C:\W" is "C:W" in JS. */
export function taskkillPath(env = process.env) {
	return join(env.SystemRoot ?? env.windir ?? "C:\\Windows", "System32", "taskkill.exe");
}

/**
 * Stop a child and every process that it started.
 *
 * Windows: `taskkill /T /F` walks the tree. The absolute path is used so that
 * the call does not depend on PATH. POSIX: the child must have been started
 * with `detached: true` (its own process group). Then one signal to the
 * negative pid reaches the whole group.
 *
 * The caller must wait for the result before the process ends. On Windows the
 * direct child is in a job that ends with this process. taskkill finds the tree
 * from the direct child. If that is gone too early, the rest of the tree runs on.
 *
 * Known limit on Windows: taskkill makes its process list first and kills later.
 * It does not see a process that the tree starts in between.
 *
 * @param {import("node:child_process").ChildProcess} child
 * @param {object}  [options]
 * @param {boolean} [options.group]  The child leads its own POSIX process group.
 * @param {{ from: number, to: number }} [options.started]  The time before and
 *   after the start of the child. Without it, the second way on Windows is not used.
 * @param {string} [options.taskkill]  A test replaces it.
 * @returns {Promise<void>}  Settles when the stop is done. It never rejects. On
 *   POSIX the signal is sent before the function returns.
 */
export function killTree(child, { group = false, platform = process.platform, env = process.env, started, taskkill = taskkillPath(env) } = {}) {
	const pid = child.pid;
	if (!pid) return Promise.resolve();
	const fallback = () => {
		try {
			child.kill("SIGKILL");
		} catch {
			// The child is already gone.
		}
	};
	if (platform === "win32") {
		// The child has ended, but a helper can still hold its output pipe. Node has
		// closed its handle, so Windows can give the id to another program. taskkill
		// would then stop that program. The helper runs on: nothing leads to it safely.
		if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
		return stopWindowsTree(child, { env, started, taskkill, fallback });
	}
	try {
		if (group) process.kill(-pid, "SIGKILL");
		else child.kill("SIGKILL");
	} catch {
		fallback();
	}
	return Promise.resolve();
}

/**
 * The Windows part of `killTree`: taskkill first, because it is fast on a usual
 * machine. When it fails or is slow, the snapshot way starts (windows-tree.mjs).
 * The first that succeeds ends the wait and stops the other one.
 */
function stopWindowsTree(child, { env, started, taskkill, fallback }) {
	return new Promise((resolve) => {
		const helpers = [];
		let open = 0;
		let settled = false;
		let second = started ? () => begin(snapshotStop(child.pid, started, env)) : null;

		const settle = () => {
			settled = true;
			clearTimeout(alone);
			clearTimeout(limit);
			resolve();
		};
		const beginSecond = () => {
			const start = second;
			second = null;
			start?.();
		};
		const begin = ({ command, args, env: own = env, detached = true, done = 0 }) => {
			open += 1;
			let ended = false;
			// Node reports a failed start two times, as `error` and as `close`.
			const end = (stopped) => {
				if (ended || settled) return;
				ended = true;
				open -= 1;
				if (stopped) {
					// A slow taskkill must not use the process id later: it can be another program by then.
					for (const helper of helpers) if (helper.exitCode === null) helper.kill();
					settle();
					return;
				}
				beginSecond();
				if (open > 0 || settled) return;
				// No way worked. Stop the direct child at least.
				fallback();
				settle();
			};
			try {
				// taskkill is detached: not in the job of this process, so a stop of `hd` does
				// not stop it. PowerShell cannot be (see DONE in windows-tree.mjs).
				const helper = spawn(command, args, { env: own, stdio: "ignore", windowsHide: true, detached });
				helpers.push(helper);
				helper.on("error", () => end(false));
				helper.on("close", (code) => end(code === done));
			} catch {
				end(false);
			}
		};

		const alone = setTimeout(beginSecond, TASKKILL_ALONE_MS);
		// Rule 2 applies to the helpers also. At the limit, taskkill works on alone, and
		// PowerShell until `hd` ends. Do not stop the direct child here: both need it.
		const limit = setTimeout(() => {
			for (const helper of helpers) helper.unref();
			settle();
		}, KILL_LIMIT_MS);
		begin({ command: taskkill, args: ["/PID", String(child.pid), "/T", "/F"] });
	});
}

/**
 * Run a command, buffer its output and NEVER reject.
 *
 * The result always has the same shape. A failure to start is reported in
 * `spawnError`; a timeout is reported in `timedOut`. The dispatch engine
 * needs this because each outcome maps to a different error code.
 *
 * After a stop signal (see `withStopSignals`) no child starts: the result then
 * has a `spawnError` with the code ECANCELED.
 *
 * @param {string}   command      Absolute path of an executable.
 * @param {string[]} args
 * @param {object}   [options]
 * @param {string}   [options.cwd]
 * @param {object}   [options.env]       Replaces process.env when provided.
 * @param {number}   [options.timeoutMs=120000]
 * @param {string}   [options.input]     Written to stdin, then stdin closes.
 * @param {boolean}  [options.killTree=false]  On timeout, stop the whole tree.
 * @param {number}   [options.graceMs=3000]    After a tree kill, the longest wait
 *                                             for the output pipes to close.
 * @returns {Promise<{code: number|null, signal: string|null, stdout: string,
 *   stderr: string, timedOut: boolean, spawnError: Error|null, durationMs: number}>}
 */
export function execute(command, args = [], options = {}) {
	const { cwd, env = process.env, timeoutMs = 120_000, input, killTree: tree = false, graceMs = 3000 } = options;
	// Without its own process group a POSIX child cannot be stopped as a tree.
	const group = tree && process.platform !== "win32";

	return new Promise((resolve) => {
		const startedAt = Date.now();
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		let settled = false;
		let timer;
		let grace;
		let killed = null;

		const finish = (code, signal, spawnError = null) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			clearTimeout(grace);
			running.delete(stop);
			resolve({ code, signal, stdout, stderr, timedOut, spawnError, durationMs: Date.now() - startedAt });
		};

		// Stop the child, then wait at most `waitMs` for its output pipes to close.
		const stop = (waitMs) => {
			if (killed) return;
			if (tree) killed = killTree(child, { group, started });
			else {
				child.kill("SIGKILL");
				killed = Promise.resolve();
			}
			killed.then(() => {
				if (settled) return;
				// A grandchild that survives can keep the pipes open. Do not wait for it.
				grace = setTimeout(() => {
					child.stdout?.destroy();
					child.stderr?.destroy();
					finish(null, "SIGKILL");
				}, waitMs);
			});
		};

		if (stopping) {
			finish(null, null, Object.assign(new Error("A signal stopped the caller."), { code: "ECANCELED" }));
			return;
		}

		let child;
		const started = { from: startedAt, to: startedAt };
		try {
			child = spawn(command, args, {
				cwd,
				env,
				stdio: ["pipe", "pipe", "pipe"],
				windowsHide: true,
				detached: group,
			});
		} catch (error) {
			finish(null, null, error);
			return;
		}
		started.to = Date.now();
		running.add(stop);

		timer = setTimeout(() => {
			timedOut = true;
			stop(graceMs);
		}, timeoutMs);

		child.stdout?.setEncoding("utf8");
		child.stderr?.setEncoding("utf8");
		child.stdout?.on("data", (d) => {
			stdout += d;
		});
		child.stderr?.on("data", (d) => {
			stderr += d;
		});

		child.on("error", (error) => {
			// ENOENT here is the exact failure this package exists to prevent.
			// An error after a successful start (a failed kill) is not fatal.
			if (child.pid === undefined) finish(null, null, error);
		});
		child.on("close", (code, signal) => {
			// The child can end before taskkill reaches the rest of the tree. The
			// caller can end at once after this result, so wait for taskkill.
			if (killed) killed.then(() => finish(code, signal));
			else finish(code, signal);
		});

		// The child can exit before it reads stdin. EPIPE must not crash the process.
		child.stdin?.on("error", () => {});
		if (input !== undefined) child.stdin?.end(input);
		else child.stdin?.end();
	});
}

/**
 * Run `task`. On SIGTERM, SIGINT or SIGHUP, stop the tree of each running
 * child, then end this process with that signal.
 *
 * Why: on POSIX a target leads its own process group (see `execute`). A signal
 * to the caller does not reach it. Without this function the target runs on,
 * uses quota and can write files.
 *
 * Only the entry point of `hd` calls this function. An import must not change
 * the signals of a host program, and the handlers go away when `task` ends.
 * The legacy CLI does not call it: its children stay in its own group, so
 * Ctrl-C reaches them.
 *
 * The order on a signal:
 *   1. Send SIGKILL to each tree, at once. The sender can send SIGKILL to this
 *      process soon after.
 *   2. Let `task` end, for at most STOP_LIMIT_MS. So the log and the use record
 *      are written, and the temporary files of the run are deleted.
 *   3. Remove the handlers and raise the signal again. The parent sees the
 *      usual result: a shell shows 128 + the signal number.
 * With no child there is nothing to stop, and step 2 is left out: `task` can
 * wait for stdin for ever. A second signal changes nothing: the trees are
 * stopped, and the end has a time limit. (`timeout` sends its signal twice.)
 *
 * SIGKILL cannot be handled. Windows needs no handler here: it has no such
 * signals between processes, and a job object stops the direct child. `nohup`
 * does not protect `hd`: Node sets each ignored signal back at its start.
 *
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export async function withStopSignals(task) {
	if (process.platform === "win32") return task();
	let received = null;

	const removeHandlers = () => {
		for (const name of Object.keys(STOP_SIGNALS)) process.off(name, onSignal);
	};
	const end = () => {
		removeHandlers();
		process.kill(process.pid, received);
		// The kernel does not apply the default action to process 1 of a container.
		process.exit(128 + STOP_SIGNALS[received]);
	};
	function onSignal(name) {
		if (received) return;
		received = name;
		stopping = true;
		if (running.size === 0) end();
		for (const stop of running) stop(STOP_GRACE_MS);
		setTimeout(end, STOP_LIMIT_MS);
	}

	for (const name of Object.keys(STOP_SIGNALS)) process.on(name, onSignal);
	try {
		return await task();
	} finally {
		if (received) end();
		removeHandlers();
	}
}

/**
 * Run a command and buffer its output. Rejects on spawn failure, timeout and
 * (by default) a non-zero exit. The legacy `coding-plans` code uses this.
 *
 * @param {string}   command      Absolute path, or a bare name when you have
 *                                 already proven it spawns.
 * @param {string[]} args
 * @param {object}   [options]
 * @param {string}   [options.cwd]
 * @param {object}   [options.env]   Replaces process.env when provided.
 * @param {number}   [options.timeoutMs=120000]
 * @param {boolean}  [options.input]  Written to stdin then closed. Required by
 *                                    both CLIs, which read a prompt from stdin.
 * @param {boolean}  [options.rejectOnNonZero=true]
 * @param {boolean}  [options.killTree=false]  See `execute`.
 */
export async function run(command, args = [], options = {}) {
	const { rejectOnNonZero = true, ...rest } = options;
	const result = await execute(command, args, rest);
	const { stdout, stderr } = result;

	if (result.spawnError) {
		throw new ExecError(`Failed to spawn ${command}: ${result.spawnError.message}`, {
			code: result.spawnError.code,
			stderr,
			command,
		});
	}
	if (result.timedOut) {
		throw new ExecError(`Timed out after ${rest.timeoutMs ?? 120_000}ms: ${command}`, {
			stdout,
			stderr,
			timedOut: true,
			command,
		});
	}
	if (result.code !== 0 && rejectOnNonZero) {
		throw new ExecError(`Exited ${result.code}: ${command}${stderr ? `
${stderr.trim()}` : ""}`, {
			code: result.code,
			stdout,
			stderr,
			command,
		});
	}
	return { stdout, stderr, code: result.code };
}

/** Run and swallow failures, returning null instead. For probe-style calls. */
export async function tryRun(command, args = [], options = {}) {
	try {
		return await run(command, args, { ...options, rejectOnNonZero: false });
	} catch {
		return null;
	}
}

/**
 * Spawn a long-lived child, streaming stdout lines to a callback.
 * Used for CLIs whose output only materialises after tens of seconds.
 */
export function stream(command, args = [], { onLine, onExit, cwd, env = process.env, timeoutMs = 180_000 } = {}) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
		let buffer = "";
		let stderr = "";
		let timedOut = false;

		const timer = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, timeoutMs);

		child.stdout?.setEncoding("utf8");
		child.stderr?.setEncoding("utf8");
		child.stdout?.on("data", (chunk) => {
			buffer += chunk;
			let index;
			while ((index = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, index).trim();
				buffer = buffer.slice(index + 1);
				if (line) onLine?.(line);
			}
		});
		child.stderr?.on("data", (d) => {
			stderr += d;
		});
		child.on("error", (error) => {
			clearTimeout(timer);
			resolve({ code: -1, stdout: "", stderr: stderr || error.message, spawnError: error });
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			if (buffer.trim()) onLine?.(buffer.trim());
			resolve({ code: timedOut ? -2 : code, stdout: "", stderr, timedOut });
		});
		child.stdin?.end();
	});
}
