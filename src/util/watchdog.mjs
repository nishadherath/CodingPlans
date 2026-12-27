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
import { basename, dirname } from "node:path";

import { nativeChildren, snapshotStop } from "./windows-tree.mjs";

/** The longest work of the stop program. No caller waits for it, so it can be longer than the limit of `killTree`. */
const STOP_LIMIT_MS = 120_000;

/**
 * The time from the start of a Node target to the list of its native children. The npm
 * launcher of Codex starts its program within 1 to 2 seconds. PowerShell needs about one
 * more second before it looks, and the program looks again when no child is there.
 */
const LIST_AFTER_MS = 2000;

/** The time between two looks at the listed children. */
const LOOK_MS = 1000;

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
function watch(load, { group, stop, list, lifeMs, stopMs, listAfterMs, lookMs }) {
	const { spawn } = load("node:child_process");
	let text = "";
	let closed = false;

	// The native children of a Node target, for the time when both are gone (windows-tree.mjs).
	const children = [];
	let lister;
	let listTimer;
	// A child can end during the run, and its id can get a new owner. So its latest possible
	// end is the last time at which it was seen. The check opens the process and costs nothing.
	const look = () => {
		for (const child of children) {
			if (child.gone) continue;
			const now = Date.now();
			try {
				process.kill(child.id, 0);
				child.seen = now;
			} catch (error) {
				if (error.code === "ESRCH") child.gone = true;
			}
		}
	};
	const makeList = () => {
		let lines = "";
		lister = spawn(list.command, list.args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: stopMs });
		lister.on("error", () => {});
		lister.stdout.setEncoding("utf8");
		lister.stdout.on("data", (part) => {
			lines += part;
			const complete = lines.split("\n");
			lines = complete.pop();
			for (const line of complete) {
				const [id, start] = line.split(" ");
				children.push({ id: Number(id), start });
			}
			look();
		});
		setInterval(look, lookMs);
	};
	if (list) listTimer = setTimeout(makeList, listAfterMs);

	// The pipe closes with `hd`. This limit is for a pipe that stays open in a way that
	// nobody foresaw. Then the state of the target is not known, so nothing is stopped.
	const life = setTimeout(() => process.exit(), lifeMs);

	const onClose = () => {
		if (closed) return;
		closed = true;
		clearTimeout(life);
		clearTimeout(listTimer);
		lister?.kill();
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
		// A child that lived at the last look ended with `hd`, or it still runs.
		const roots = children.filter(({ seen }) => seen).map(({ id, start, seen, gone }) => `${id}:${start}:${gone ? seen : now}`);
		const env = { ...process.env, HD_ROOT_END: String(ended ? Math.min(now, Number(ended[1])) : now), HD_ROOTS: roots.join(";") };
		const program = spawn(stop.command, stop.args, { env, stdio: "ignore", windowsHide: true, timeout: stopMs });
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

/** True for the program that `hd` uses for an npm launcher (`process.execPath`) and for each other `node`. */
function isNode(command) {
	return command === process.execPath || basename(command).toLowerCase().replace(/\.exe$/, "") === "node";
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
 * When the target is a Node program (an npm launcher, or a target in JavaScript), it also
 * lists the native children of the target one time, some seconds after the start.
 *
 * @param {import("node:child_process").ChildProcess} child  The target, just started.
 * @param {object} options
 * @param {string} options.command  The program of the target.
 * @param {{ from: number, to: number }} options.started  The time before and after its start.
 * @param {number} options.lifeMs  After this time the watchdog leaves and stops nothing.
 * @param {Function} [options.snapshot]  A test replaces the two programs of Windows.
 * @param {Function} [options.children]
 * @returns {{ ended: (at: number) => void, leave: () => void }}
 *   `ended` reports the end of the target while its helpers can still need a stop.
 *   `leave` sends the goodbye.
 */
export function startWatchdog(child, { command: target, started, lifeMs, snapshot = snapshotStop, children = nativeChildren, platform = process.platform }) {
	try {
		const task = { lifeMs: Math.min(lifeMs, MAX_TIMER_MS), stopMs: STOP_LIMIT_MS, listAfterMs: LIST_AFTER_MS, lookMs: LOOK_MS };
		let env = process.env;
		if (platform === "win32") {
			const way = snapshot(child.pid, started);
			env = way.env;
			task.stop = { command: way.command, args: way.args };
			if (isNode(target)) {
				const { command, args } = children(child.pid, started);
				task.list = { command, args };
			}
		} else task.group = child.pid;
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
