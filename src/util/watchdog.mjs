// A small process that stops the tree of a target when `hd` is killed hard.
//
// Why: a hard kill (TerminateProcess, SIGKILL) runs no code in `hd`. On POSIX the
// target leads its own process group and runs on. On Windows the job of Node stops
// the direct child, but not the helpers of a native program. They use quota and
// write files, and nobody reads the result. A job object would need native code.
//
// How: the watchdog holds one end of a pipe, and only `hd` holds the other end. The
// system closes that end when `hd` ends, in every way that a process can end. A
// goodbye in the pipe before that says that there is nothing to stop.
//
// The watchdog never changes a result: when it cannot start, the run goes on
// without it.

import { spawn } from "node:child_process";
import { dirname } from "node:path";

import { snapshotStop } from "./windows-tree.mjs";

/** The longest work of the stop program. No caller waits for it, so it can be longer than the limit of `killTree`. */
const STOP_LIMIT_MS = 120_000;

/** `setTimeout` runs at once with a larger number. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * The program of the watchdog. It is sent as text to `node -e`, because the skill is
 * one file and has no second script. So it uses only its two parameters.
 *
 * The messages in the pipe, one for each line:
 *   ended <ms>  The target ended at this time. Its process id can be of another program now.
 *   bye         There is nothing to stop.
 */
function watch(load, { group, stop, lifeMs, stopMs }) {
	let text = "";
	let closed = false;
	// The pipe closes with `hd`. This limit is for a pipe that stays open in a way that
	// nobody foresaw. Then the state of the target is not known, so nothing is stopped.
	const life = setTimeout(() => process.exit(), lifeMs);

	const onClose = () => {
		if (closed) return;
		closed = true;
		clearTimeout(life);
		const now = Date.now();
		if (group) {
			try {
				process.kill(-group, "SIGKILL");
			} catch {
				// The group is empty.
			}
			process.exit();
		}
		const ended = /^ended (\d+)$/m.exec(text);
		const env = { ...process.env, HD_ROOT_END: String(ended ? Math.min(now, Number(ended[1])) : now) };
		const program = load("node:child_process").spawn(stop.command, stop.args, { env, stdio: "ignore", windowsHide: true, timeout: stopMs });
		program.on("error", () => process.exit());
		program.on("close", () => process.exit());
	};

	process.stdin.setEncoding("utf8");
	process.stdin.on("data", (part) => {
		text += part;
		if (/^bye$/m.test(text)) process.exit();
	});
	process.stdin.on("end", onClose);
	process.stdin.on("error", onClose);
}

/** The watchdog that could not start. */
const NONE = { ended() {}, leave() {} };

/**
 * Start the watchdog of one target.
 *
 * On POSIX it sends SIGKILL to the process group of the target. The system does not use
 * the id of a group again while the group has a member.
 * On Windows it runs the snapshot program (windows-tree.mjs) and never taskkill: `hd`
 * is gone, so nothing holds the process id of the target, and taskkill knows only the id.
 *
 * @param {import("node:child_process").ChildProcess} child  The target, just started.
 * @param {object} options
 * @param {{ from: number, to: number }} options.started  The time before and after its start.
 * @param {number} options.lifeMs  After this time the watchdog leaves and stops nothing.
 * @param {Function} [options.snapshot]  A test replaces the program of Windows.
 * @returns {{ ended: (at: number) => void, leave: () => void }}
 *   `ended` reports the end of the target while its helpers can still need a stop.
 *   `leave` sends the goodbye.
 */
export function startWatchdog(child, { started, lifeMs, snapshot = snapshotStop, platform = process.platform }) {
	try {
		const { command, args, env } = platform === "win32" ? snapshot(child.pid, started) : { env: process.env };
		const task = { ...(command ? { stop: { command, args } } : { group: child.pid }), lifeMs: Math.min(lifeMs, MAX_TIMER_MS), stopMs: STOP_LIMIT_MS };
		const watchdog = spawn(process.execPath, ["-e", `(${watch})(require, JSON.parse(process.argv[1]))`, JSON.stringify(task)], {
			// Detached: not in the job of `hd` (Windows), and not in its session and group (POSIX).
			detached: true,
			// No output: a caller waits until each holder of the output of `hd` has ended.
			stdio: ["pipe", "ignore", "ignore"],
			windowsHide: true,
			// Windows does not delete a folder that is the working directory of a process.
			cwd: dirname(process.execPath),
			// The options of the user are for the programs of the user, for example `--inspect-brk`.
			env: Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== "NODE_OPTIONS")),
		});
		const pipe = watchdog.stdin;
		watchdog.on("error", () => {});
		pipe.on("error", () => {});
		// Neither the watchdog nor the pipe keeps `hd` alive.
		watchdog.unref();
		pipe.unref();
		return {
			ended: (at) => pipe.write(`ended ${at}\n`),
			// The system keeps the text for the watchdog when `hd` ends at once after the write.
			leave: () => pipe.write("bye\n", () => pipe.destroy()),
		};
	} catch {
		return NONE;
	}
}
