// The log folder of `hd`: where it is, how it is made private, how old logs go.
//
// Why a per-user folder: a log holds the raw output of a target, and that can
// hold private code. The old shared folder `<tmpdir>/harness-dispatch` had the
// default mode, and a second user of the machine could read it or plant a
// link in it. A name with the user in it, made with mode 0700 and checked
// when it already exists, closes that gap on POSIX. On Windows the mode has no
// effect: the access rules of the temporary folder of the user protect it.
//
// Why a cleanup: nothing deleted the logs, so they grew without a limit. The
// cleanup is deliberately narrow, because a delete in a shared temporary
// folder is a risk. It looks only in the log folder, takes only a regular file
// (never a link, never a folder) whose name is exactly that of an `hd` log, and
// only when the file is older than the limit. Any error is ignored: the
// cleanup must never fail a run.

import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, unlinkSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

/** Logs older than this many days are deleted. */
export const LOG_DAYS_DEFAULT = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The age limit in days. The variable HARNESS_DISPATCH_LOG_DAYS overrides it:
 * `0` turns the cleanup off, a positive integer sets the days. Any other value
 * is a mistake of the user, and the default applies.
 */
export function logDays(env = {}) {
	const text = String(env.HARNESS_DISPATCH_LOG_DAYS ?? "").trim();
	return /^\d+$/.test(text) ? Number(text) : LOG_DAYS_DEFAULT;
}

/** The part of the folder name that names the user: the numeric id on POSIX, else the account name. */
export function defaultUserKey() {
	try {
		if (typeof process.getuid === "function") return String(process.getuid());
		return userInfo().username || "user";
	} catch {
		return "user";
	}
}

/** The folder name of a user. A character outside a safe set cannot change the path. */
export function logFolderName(userKey) {
	const safe = String(userKey ?? "").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64) || "user";
	return `harness-dispatch-${safe}`;
}

/**
 * Make the private log folder, or check the one that exists.
 *
 * A folder that is not ours is not used: a link, a file, or (POSIX) a folder of
 * another user. Then a new folder with a random name is made with `mkdtemp`.
 *
 * @returns {string} The folder path. It throws when no folder can be made.
 */
export function ensureLogFolder(tmpRoot, userKey = defaultUserKey()) {
	mkdirSync(tmpRoot, { recursive: true });
	const name = logFolderName(userKey);
	const folder = join(tmpRoot, name);
	try {
		mkdirSync(folder, { mode: 0o700 });
		return folder;
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
	}
	const info = lstatSync(folder);
	const mine = info.isDirectory() && !info.isSymbolicLink() && (typeof process.getuid !== "function" || info.uid === process.getuid());
	if (!mine) return mkdtempSync(join(tmpRoot, `${name}-`));
	// A folder that an older run made with a loose mode: close it.
	if (process.platform !== "win32" && (info.mode & 0o077) !== 0) chmodSync(folder, 0o700);
	return folder;
}

/**
 * The exact name of an `hd` log: `<target>-<time>-<random>.log`, with the
 * target ids that `hd` knows. A file of another program does not match.
 */
export function logNamePattern(targetIds) {
	const ids = targetIds.map((id) => id.replace(/[^a-z0-9]/gi, "")).filter(Boolean).join("|");
	return new RegExp(`^(?:${ids})-[0-9a-z]+-[0-9a-z]+\\.log$`);
}

/**
 * Delete the old logs of the folder. It never throws.
 *
 * @param {string} folder  The log folder. Nothing outside it is touched.
 * @param {object} options
 * @param {RegExp} options.pattern  See `logNamePattern`.
 * @param {number} options.days  Age limit. 0 does nothing.
 * @param {number} options.nowMs
 * @returns {number} How many files were deleted.
 */
export function cleanupLogs(folder, { pattern, days, nowMs }) {
	if (!(days > 0)) return 0;
	let deleted = 0;
	try {
		const limit = nowMs - days * DAY_MS;
		// The folder itself must not be a link: a read would follow it out of the folder.
		const root = lstatSync(folder);
		if (!root.isDirectory() || root.isSymbolicLink()) return 0;
		for (const entry of readdirSync(folder, { withFileTypes: true })) {
			// `Dirent` does not follow a link: a link is not a file here.
			if (!entry.isFile() || !pattern.test(entry.name)) continue;
			try {
				const path = join(folder, entry.name);
				// Check again at the moment of the delete: the entry can have changed.
				const info = lstatSync(path);
				if (!info.isFile() || info.isSymbolicLink() || info.mtimeMs >= limit) continue;
				unlinkSync(path);
				deleted += 1;
			} catch {
				// A file that cannot be deleted stays. The run goes on.
			}
		}
	} catch {
		// No folder, or no right to read it: nothing to do.
	}
	return deleted;
}
