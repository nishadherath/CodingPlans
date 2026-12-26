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
// folder is a risk. It looks only in the log folders of this user, takes only a regular file
// (never a link, never a folder) whose name is exactly that of an `hd` log, and
// only when the file is older than the limit. Any error is ignored: the
// cleanup must never fail a run.
//
// Why the cleanup also looks at sibling folders: when the plain folder name is
// taken (a file, a link, a folder of another user), each run makes a new folder
// `<name>-XXXXXX`. Without this, the logs in those folders would stay for ever.

import { createHash } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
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

/**
 * The folder name of a user. A character outside a safe set cannot change the path.
 *
 * A usual key (only A-Z, a-z, 0-9 and dot, at most 64 characters) is the name
 * itself, so most users keep the folder of the earlier versions. Each other key
 * must be cleaned or cut, and then two users can get the same text (`a-b` and
 * `a_b`). So such a name also gets `_` and 12 hex digits of the sha256 of the
 * full key. It always holds a `_`, which a usual name never does.
 *
 * No name holds a hyphen after the prefix. The hyphen separates the name from
 * the random part of a sibling folder. So the folder of the user `bob-abcdef`
 * can never look like a sibling folder of the user `bob`. This protects
 * Windows, where no owner check exists.
 *
 * Case: the key is used as it is. Windows treats two account names that differ
 * only in case as one user. For a usual key the two spellings give one folder,
 * because the file system ignores case too. For another key they give two
 * folders of the same user: each run cleans only the folders of its spelling.
 * No other account can have either spelling.
 */
export function logFolderName(userKey) {
	const key = String(userKey ?? "");
	if (/^[A-Za-z0-9.]{1,64}$/.test(key)) return `harness-dispatch-${key}`;
	const digest = createHash("sha256").update(key).digest("hex").slice(0, 12);
	// 51 + `_` + 12: the part after the prefix stays within 64 characters.
	const cleaned = key.replace(/[^A-Za-z0-9._]/g, "_").slice(0, 51);
	return `harness-dispatch-${cleaned}_${digest}`;
}

/** The numeric id of this user. Windows has none: then no owner check applies. */
const currentUid = () => process.getuid?.();

/**
 * True for a real folder (not a link) that belongs to the user `uid`.
 * `uid` is a parameter so that a test can run the owner check on each system.
 */
function isOwnFolder(info, uid) {
	return info.isDirectory() && !info.isSymbolicLink() && (uid === undefined || info.uid === uid);
}

/**
 * Make the private log folder, or check the one that exists.
 *
 * A folder that is not ours is not used: a link, a file, or (POSIX) a folder of
 * another user. Then a new folder with a random name is made with `mkdtemp`.
 *
 * @returns {string} The folder path. It throws when no folder can be made.
 */
export function ensureLogFolder(tmpRoot, userKey = defaultUserKey(), { uid = currentUid() } = {}) {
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
	if (!isOwnFolder(info, uid)) return mkdtempSync(join(tmpRoot, `${name}-`));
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
 * @param {number} [options.uid]  A folder of another user is left alone (POSIX).
 * @param {Function} [options.unlink]  `unlinkSync`. A test replaces it, because
 *   no portable way makes a real delete fail.
 * @returns {number} How many files were deleted.
 */
export function cleanupLogs(folder, { pattern, days, nowMs, uid = currentUid(), unlink = unlinkSync }) {
	if (!(days > 0)) return 0;
	let deleted = 0;
	try {
		const limit = nowMs - days * DAY_MS;
		// The folder itself must not be a link: a read would follow it out of the folder.
		if (!isOwnFolder(lstatSync(folder), uid)) return 0;
		for (const entry of readdirSync(folder, { withFileTypes: true })) {
			// `Dirent` does not follow a link: a link is not a file here.
			if (!entry.isFile() || !pattern.test(entry.name)) continue;
			try {
				const path = join(folder, entry.name);
				// Check again at the moment of the delete: the entry can have changed.
				const info = lstatSync(path);
				if (!info.isFile() || info.isSymbolicLink() || info.mtimeMs >= limit) continue;
				unlink(path);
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

/**
 * Clean the plain log folder of the user and each sibling folder
 * `<name>-XXXXXX` that `ensureLogFolder` made. It never throws.
 *
 * A sibling folder is removed only when it is empty and old. A young folder
 * can belong to a run that still works.
 *
 * @param {string} tmpRoot  The temporary folder of the system.
 * @param {string} userKey  See `logFolderName`.
 * @param {object} options  The options of `cleanupLogs`, and `keep`: the folder
 *   of this run, which is never removed.
 * @returns {number} How many files were deleted.
 */
export function cleanupLogFolders(tmpRoot, userKey, { keep, ...options }) {
	const { days, nowMs, uid = currentUid() } = options;
	if (!(days > 0)) return 0;
	const name = logFolderName(userKey);
	let deleted = cleanupLogs(join(tmpRoot, name), options);
	try {
		const prefix = `${name}-`;
		for (const entry of readdirSync(tmpRoot, { withFileTypes: true })) {
			// The six characters that `mkdtemp` adds.
			if (!entry.isDirectory() || !entry.name.startsWith(prefix) || !/^[A-Za-z0-9]{6}$/.test(entry.name.slice(prefix.length))) continue;
			try {
				const folder = join(tmpRoot, entry.name);
				// Read the age first: a delete in the folder makes its time new.
				const info = lstatSync(folder);
				if (!isOwnFolder(info, uid)) continue;
				deleted += cleanupLogs(folder, options);
				// `rmdirSync` fails for a folder that is not empty. That is the test for empty.
				if (folder !== keep && info.mtimeMs < nowMs - days * DAY_MS) rmdirSync(folder);
			} catch {
				// The folder stays. The next one is still cleaned.
			}
		}
	} catch {
		// The temporary folder cannot be read: nothing to do.
	}
	return deleted;
}
