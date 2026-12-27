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
//     The same rule applies when a signal stops the caller: `withStopSignals`,
//     and when a hard kill stops it: watchdog.mjs.

import { spawn } from "node:child_process";
import { join } from "node:path";

import { startWatchdog } from "./watchdog.mjs";
import { FOREIGN_ID, STILL_THERE, snapshotStop } from "./windows-tree.mjs";

/**
 * The longest wait for the stop of a tree on Windows. It takes about 2 seconds,
 * and was seen to take more than 30 on a very loaded machine. A longer wait
 * could pass the margin between `--timeout` and the time limit of the caller
 * (docs/usage.md).
 */
const KILL_LIMIT_MS = 45_000;

/**
 * When the snapshot way needs longer than this, taskkill starts beside it. The
 * snapshot way needed 1.8 to 2.7 seconds with all processors busy (2026-12-27),
 * so a usual stop does not start taskkill. A slow one still leaves taskkill 40
 * seconds, and WMI cancels it after about 30.
 */
const SNAPSHOT_ALONE_MS = 5000;

/**
 * After the end of the target: the longest silence of an output pipe that a
 * helper still holds. The rest of the output is in the pipe already and needs
 * milliseconds. The time is for a machine that is so busy that this process does
 * not run for some seconds, and for a helper that prints its last lines.
 */
const OUTPUT_WAIT_MS = 5000;

/**
 * The longest wait for output that still flows after the end of the target. A
 * server can write for ever. It is shorter than KILL_LIMIT_MS, so the caller
 * needs no other margin.
 */
const OUTPUT_LIMIT_MS = 30_000;

/**
 * A probe (`--version`, a list call) has a limit of 60 seconds or less, and it usually
 * ends in less than a second. Such a call gets its watchdog after this time, so most
 * probes need none. A call with a longer limit is a run and gets it at once: a target
 * can start helpers in its first second.
 */
const PROBE_LIMIT_MS = 60_000;
const PROBE_ALONE_MS = 1000;

/** The watchdog leaves this long after the last moment at which `execute` can need it. */
const WATCHDOG_MARGIN_MS = 60_000;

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

/** The way of taskkill to stop the tree of `root`. The same shape as `snapshotStop`. */
function taskkillStop(root, started, env) {
	// Detached: not in the job of this process, so a stop of `hd` does not stop it.
	return { command: taskkillPath(env), args: ["/PID", String(root), "/T", "/F"], env, detached: true, done: 0 };
}

/**
 * Stop a child and every process that it started.
 *
 * Windows: two programs can do it (see `stopWindowsTree`). POSIX: the child must
 * have been started with `detached: true` (its own process group). Then one
 * signal to the negative pid reaches the whole group.
 *
 * The caller must wait for the result before the process ends. On Windows the
 * direct child and the snapshot way are in a job that ends with this process.
 * The tree is found from the direct child. If that is gone too early, the rest
 * of the tree runs on.
 *
 * @param {import("node:child_process").ChildProcess} child
 * @param {object}  [options]
 * @param {boolean} [options.group]  The child leads its own POSIX process group.
 * @param {{ from: number, to: number }} [options.started]  The time before and
 *   after the start of the child. Without it, the snapshot way is not used.
 * @param {Function} [options.snapshot]  The two ways of Windows and their times.
 * @param {Function} [options.taskkill]  A test replaces them.
 * @param {number}   [options.aloneMs]
 * @param {number}   [options.limitMs]
 * @returns {Promise<boolean>}  Settles when the stop is done. True when the stop
 *   of each process that was found is confirmed. It never rejects. On POSIX the
 *   signal is sent before the function returns.
 */
export function killTree(child, options = {}) {
	const { group = false, platform = process.platform, env = process.env, started, snapshot = snapshotStop, taskkill = taskkillStop, aloneMs = SNAPSHOT_ALONE_MS, limitMs = KILL_LIMIT_MS } = options;
	if (!child.pid) return Promise.resolve(true);
	if (platform === "win32") {
		// The child has ended, but a helper can still hold its output pipe. The id of
		// the child is free then. The helper runs on: nothing leads to it safely.
		if (!holdsId(child)) return Promise.resolve(false);
		return stopWindowsTree(child, { env, started, snapshot, taskkill, aloneMs, limitMs });
	}
	if (!group) {
		killDirect(child);
		return Promise.resolve(false);
	}
	// The group can live longer than its leader, so an ended child is no reason to stop here.
	// While the group has a member, the system does not use its id again. An empty group whose
	// id has a new owner is possible, but only after all process ids were used one time.
	try {
		process.kill(-child.pid, "SIGKILL");
		return Promise.resolve(true);
	} catch (error) {
		killDirect(child);
		// ESRCH: the group is empty. After another error nobody knows.
		return Promise.resolve(error.code === "ESRCH");
	}
}

/**
 * True while Node has not seen the end of the child. Until then Node has an open
 * handle, and Windows does not give the id to another program. After that, a stop
 * by the id can hit a program of the user.
 */
function holdsId(child) {
	return child.exitCode === null && child.signalCode === null;
}

/** Stop the direct child only. Node uses its handle on Windows, so a reused id is safe here. */
function killDirect(child) {
	try {
		child.kill("SIGKILL");
	} catch {
		// The child is already gone.
	}
}

/**
 * The Windows part of `killTree`.
 *
 * The snapshot way (windows-tree.mjs) goes first. It looks again after each round,
 * so it also finds a helper that starts while the stop works. taskkill makes one
 * process list and kills later, and such a helper stays. taskkill is the fallback:
 *   - at once, when the snapshot way fails (a policy can forbid it);
 *   - beside it after `aloneMs`, when it is slow. The target must not run on for
 *     the whole limit. After a success of taskkill, the snapshot way gets the same
 *     time again to find what taskkill did not see.
 * Only the snapshot way confirms the stop. taskkill reports success also when
 * helpers stay (25 to 31 of them in 4 runs, 2026-12-27).
 *
 * taskkill knows only the process id. So it starts only while Node holds the id
 * (`holdsId`), and not when the snapshot way says that the id is of another program.
 * One small gap stays: the child can end by itself after taskkill started and
 * before taskkill reads its process list.
 */
function stopWindowsTree(child, { env, started, snapshot, taskkill, aloneMs, limitMs }) {
	return new Promise((resolve) => {
		const programs = [];
		let snapshotRuns = false;
		/** The state of taskkill: null (not started), "running", "done" or "failed". */
		let fallback = null;
		let settled = false;
		let timer;

		const settle = (confirmed) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			clearTimeout(limit);
			// A program that works on could use an id that another program has by then.
			for (const program of programs) if (program.exitCode === null) program.kill();
			if (!confirmed) killDirect(child);
			resolve(confirmed);
		};

		/** Start one way. `onEnd` gets its exit code, or null when it did not start or was killed. */
		const begin = ({ command, args, env: own, detached, done }, onEnd) => {
			let ended = false;
			// Node reports a failed start two times, as `error` and as `close`.
			const end = (code) => {
				if (ended || settled) return;
				ended = true;
				onEnd(code === done, code);
			};
			try {
				const program = spawn(command, args, { env: own, stdio: "ignore", windowsHide: true, detached });
				programs.push(program);
				program.on("error", () => end(null));
				program.on("close", end);
			} catch {
				end(null);
			}
		};

		const beginTaskkill = () => {
			if (fallback || settled) return;
			if (!holdsId(child)) {
				fallback = "failed";
				if (!snapshotRuns) settle(false);
				return;
			}
			fallback = "running";
			begin(taskkill(child.pid, started, env), (done) => {
				fallback = done ? "done" : "failed";
				if (!snapshotRuns) settle(false);
				else if (done) timer = setTimeout(() => settle(false), aloneMs);
			});
		};

		// At the limit, stop both ways, and the direct child at least.
		const limit = setTimeout(() => settle(false), limitMs);
		if (!started) {
			beginTaskkill();
			return;
		}
		snapshotRuns = true;
		timer = setTimeout(beginTaskkill, aloneMs);
		begin(snapshot(child.pid, started, env), (done, code) => {
			snapshotRuns = false;
			clearTimeout(timer);
			if (done) settle(true);
			// FOREIGN_ID: taskkill knows only the id, and it is of another program.
			// STILL_THERE: taskkill has no more rights than the snapshot way.
			else if (code === FOREIGN_ID || code === STILL_THERE) settle(false);
			else if (fallback === "done" || fallback === "failed") settle(false);
			else beginTaskkill();
		});
	});
}

/**
 * Run a command, buffer its output and NEVER reject.
 *
 * The result always has the same shape. A failure to start is reported in
 * `spawnError`; a timeout is reported in `timedOut`. The dispatch engine
 * needs this because each outcome maps to a different error code.
 *
 * The result comes when the child has ended and its output is closed. A helper of
 * the child can hold the output for ever. So after the end of the child, the wait
 * has its own limits (`outputWaitMs`, `outputLimitMs`), and `timeoutMs` does not
 * count any more: the child is finished, and its result is real. Such a helper is
 * not stopped. It can be a server that the task had to start.
 *
 * `helperMayRun` is true when a process that the child started can still run, as
 * far as this function can see: something held the output at the end, or the stop
 * after a timeout was not confirmed. False is not a proof that none runs: a
 * process that left the tree and holds no output is not visible.
 *
 * With `killTree`, a small process watches this one (watchdog.mjs). When this process
 * is killed hard, it stops the tree of the child. It leaves when the child has ended:
 * a helper that runs on after a finished task is left alone, as above.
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
 * @param {number}   [options.outputWaitMs=5000]   After the end of the child, the
 *                                             longest silence of an open output.
 * @param {number}   [options.outputLimitMs=30000]  The longest wait in total then.
 * @returns {Promise<{code: number|null, signal: string|null, stdout: string,
 *   stderr: string, timedOut: boolean, spawnError: Error|null,
 *   helperMayRun: boolean, durationMs: number}>}
 */
export function execute(command, args = [], options = {}) {
	const { cwd, env = process.env, timeoutMs = 120_000, input, killTree: tree = false, graceMs = 3000, outputWaitMs = OUTPUT_WAIT_MS, outputLimitMs = OUTPUT_LIMIT_MS } = options;
	// Without its own process group a POSIX child cannot be stopped as a tree.
	const group = tree && process.platform !== "win32";

	return new Promise((resolve) => {
		const startedAt = Date.now();
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		let settled = false;
		let helperMayRun = false;
		let timer;
		let grace;
		let silence;
		let outputLimit;
		let killed = null;
		let watchdog = null;
		let watchdogTimer;
		/** The end of the child itself: { code, signal }. Its output can still be open. */
		let ended = null;

		/** From here on, a hard end of this process needs no stop of the tree. */
		const dismissWatchdog = () => {
			clearTimeout(watchdogTimer);
			watchdog?.leave();
			watchdog = null;
		};

		const finish = (code, signal, spawnError = null) => {
			if (settled) return;
			settled = true;
			dismissWatchdog();
			clearTimeout(timer);
			clearTimeout(grace);
			clearTimeout(silence);
			clearTimeout(outputLimit);
			running.delete(stop);
			resolve({ code, signal, stdout, stderr, timedOut, spawnError, helperMayRun, durationMs: Date.now() - startedAt });
		};

		// Something still holds the output pipes. Close this side of them: an open pipe
		// keeps this process alive.
		const leaveOutput = () => {
			if (settled) return;
			helperMayRun = true;
			child.stdout?.destroy();
			child.stderr?.destroy();
			finish(ended?.code ?? null, ended ? ended.signal : "SIGKILL");
		};

		// Stop the child, then wait at most `waitMs` for its output pipes to close.
		const stop = (waitMs) => {
			if (killed) return;
			clearTimeout(silence);
			clearTimeout(outputLimit);
			clearTimeout(watchdogTimer);
			if (tree) killed = killTree(child, { group, started });
			else {
				child.kill("SIGKILL");
				killed = Promise.resolve(false);
			}
			killed.then((confirmed) => {
				dismissWatchdog();
				if (settled) return;
				helperMayRun = !confirmed;
				// A grandchild that survives can keep the pipes open. Do not wait for it.
				grace = setTimeout(leaveOutput, waitMs);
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
		if (tree && child.pid) {
			const watchTree = () => {
				watchdog = startWatchdog(child, { command, started, lifeMs: timeoutMs + KILL_LIMIT_MS + WATCHDOG_MARGIN_MS });
			};
			if (timeoutMs > PROBE_LIMIT_MS) watchTree();
			else watchdogTimer = setTimeout(watchTree, PROBE_ALONE_MS);
		}

		timer = setTimeout(() => {
			timedOut = true;
			stop(graceMs);
		}, timeoutMs);

		child.stdout?.setEncoding("utf8");
		child.stderr?.setEncoding("utf8");
		child.stdout?.on("data", (d) => {
			stdout += d;
			silence?.refresh();
		});
		child.stderr?.on("data", (d) => {
			stderr += d;
			silence?.refresh();
		});

		child.on("exit", (code, signal) => {
			ended = { code, signal };
			if (killed) {
				// The stop still works on the helpers. The id of the child is free from now on.
				watchdog?.ended(Date.now());
				return;
			}
			dismissWatchdog();
			// The task is finished. A late timeout would hide its result.
			clearTimeout(timer);
			outputLimit = setTimeout(leaveOutput, outputLimitMs);
			silence = setTimeout(leaveOutput, outputWaitMs);
		});
		child.on("error", (error) => {
			// ENOENT here is the exact failure this package exists to prevent.
			// An error after a successful start (a failed kill) is not fatal.
			if (child.pid === undefined) finish(null, null, error);
		});
		child.on("close", (code, signal) => {
			// The child can end before the stop reaches the rest of the tree. The
			// caller can end at once after this result, so wait for the stop.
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
 * SIGKILL cannot be handled: the watchdog of `execute` stops the trees then. Windows
 * needs no handler here: it has no such signals between processes. `nohup`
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
 * A finished command whose helper holds the output gives its real result (see
 * `execute`). Up to version 0.4.1 it was a timeout.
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
