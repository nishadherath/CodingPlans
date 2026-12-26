// The log folder of `hd` (finding F8): a per-user folder, and a narrow cleanup
// of old logs. Every test works in a temporary root with fake file times. No
// test touches the real temporary log folder or the real home folder.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, lutimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";

import { dispatch } from "../../src/dispatch/index.mjs";
import { LOG_DAYS_DEFAULT, cleanupLogFolders, cleanupLogs, defaultUserKey, ensureLogFolder, logDays, logFolderName, logNamePattern } from "../../src/dispatch/logs.mjs";
import { fixture, makeRequest, makeResult } from "./helpers.mjs";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const pattern = logNamePattern(["claude", "codex", "antigravity"]);
const isWindows = process.platform === "win32";

function tempRoot() {
	const dir = mkdtempSync(join(tmpdir(), "hd-logs-test-"));
	return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Make a file and set its time to `ageDays` before NOW. */
function file(path, ageDays, text = "log") {
	writeFileSync(path, text);
	const time = new Date(NOW - ageDays * DAY);
	utimesSync(path, time, time);
	return path;
}

/** A link, or null when the system does not let this user make one (Windows without a right). */
function link(target, path, type) {
	try {
		symlinkSync(target, path, type);
		return path;
	} catch {
		return null;
	}
}

const NO_LINK = "the system refused to make a link (Windows needs a right for it)";

test("the age limit: default 7 days; 0 is off; a positive integer is the days; junk is the default", () => {
	assert.equal(LOG_DAYS_DEFAULT, 7);
	assert.equal(logDays({}), 7);
	assert.equal(logDays({ HARNESS_DISPATCH_LOG_DAYS: "0" }), 0);
	assert.equal(logDays({ HARNESS_DISPATCH_LOG_DAYS: "30" }), 30);
	assert.equal(logDays({ HARNESS_DISPATCH_LOG_DAYS: " 2 " }), 2);
	for (const junk of ["-1", "1.5", "abc", "", "1e3", "0x10"]) assert.equal(logDays({ HARNESS_DISPATCH_LOG_DAYS: junk }), 7, junk);
});

/** The first 12 hex digits of sha256, as `logFolderName` must add them. */
const digest = (key) => createHash("sha256").update(key).digest("hex").slice(0, 12);

test("a usual user key keeps the folder name of the earlier versions", () => {
	for (const key of ["Bob", "bob", "1000", "0", "ann.lee", "a".repeat(64)]) {
		assert.equal(logFolderName(key), `harness-dispatch-${key}`, key);
	}
});

test("each other key gets a hash of the full key, so two users do not share a folder", { todo: true }, () => {
	// `a-b` and `a_b` gave the same folder before. The two non-Latin names clean to the same text.
	const keys = ["a-b", "a_b", "a b", "Ann Lee", "Юрий", "Анна", "a".repeat(65), "a".repeat(66), "..\\..\\x/y", ""];
	for (const key of keys) {
		const name = logFolderName(key);
		assert.match(name, /^harness-dispatch-[A-Za-z0-9._]*_[0-9a-f]{12}$/, JSON.stringify(key));
		assert.ok(name.endsWith(`_${digest(key)}`), JSON.stringify(key));
		assert.ok(name.length <= "harness-dispatch-".length + 64, JSON.stringify(key));
		assert.equal(logFolderName(key), name, "the name is stable");
	}
	assert.equal(new Set(keys.map(logFolderName)).size, keys.length);
	// Literal values: a change of the algorithm would strand the folders of these users.
	assert.equal(logFolderName("a-b"), "harness-dispatch-a_b_d44362d67d92");
	assert.equal(logFolderName("a_b"), "harness-dispatch-a_b_648fa9b31bc7");
	assert.equal(logFolderName(""), "harness-dispatch-_e3b0c44298fc");
	assert.equal(logFolderName(undefined), logFolderName(""));
});

test("ensureLogFolder makes the folder (mode 0700 on POSIX) and uses it again", () => {
	const root = tempRoot();
	try {
		const tmp = join(root.dir, "not-yet", "tmp");
		const first = ensureLogFolder(tmp, "u1");
		assert.equal(first, join(tmp, "harness-dispatch-u1"));
		assert.equal(statSync(first).isDirectory(), true);
		if (!isWindows) assert.equal(statSync(first).mode & 0o777, 0o700);
		assert.equal(ensureLogFolder(tmp, "u1"), first);
		assert.equal(ensureLogFolder(tmp, "u2"), join(tmp, "harness-dispatch-u2"), "another user, another folder");
	} finally {
		root.cleanup();
	}
});

test("ensureLogFolder closes a folder that an older run made with a loose mode (POSIX)", { skip: isWindows }, () => {
	const root = tempRoot();
	try {
		const folder = join(root.dir, "harness-dispatch-u1");
		mkdirSync(folder, { mode: 0o755 });
		assert.equal(ensureLogFolder(root.dir, "u1"), folder);
		assert.equal(statSync(folder).mode & 0o777, 0o700);
	} finally {
		root.cleanup();
	}
});

test("ensureLogFolder does not use a file or a link with the folder name: it makes a random folder", () => {
	const root = tempRoot();
	try {
		const plain = join(root.dir, "a");
		mkdirSync(plain);
		writeFileSync(join(plain, "harness-dispatch-u1"), "a file in the way");
		const chosen = ensureLogFolder(plain, "u1");
		assert.notEqual(chosen, join(plain, "harness-dispatch-u1"));
		assert.match(basename(chosen), /^harness-dispatch-u1-[A-Za-z0-9]{6}$/);
		assert.equal(statSync(chosen).isDirectory(), true);

		const victim = join(root.dir, "victim");
		mkdirSync(victim);
		const tmp = join(root.dir, "b");
		mkdirSync(tmp);
		if (link(victim, join(tmp, "harness-dispatch-u1"), "junction")) {
			const other = ensureLogFolder(tmp, "u1");
			assert.notEqual(other, join(tmp, "harness-dispatch-u1"), "a link is not used");
			assert.deepEqual(readdirSync(victim), [], "nothing was made in the target of the link");
		}
	} finally {
		root.cleanup();
	}
});

test("the name pattern is exact", () => {
	for (const name of ["claude-mj3k2x9a-a1b2c3.log", "codex-0-z.log", "antigravity-abc-def123.log"]) assert.match(name, pattern, name);
	for (const name of ["claude-abc.log", "claude-a-b.log.bak", "claude-a-b.txt", "other-a-b.log", "xclaude-a-b.log", "claude-A-b.log", "claude--b.log", "run-mj3k2x9a-a1b2c3", ".claude-a-b.log", "claude-a-b.log\n"]) {
		assert.doesNotMatch(name, pattern, name);
	}
});

test("cleanup deletes only old files with the exact log name, in the log folder only", () => {
	const root = tempRoot();
	try {
		const folder = join(root.dir, "harness-dispatch-u1");
		mkdirSync(folder);
		const oldLog = file(join(folder, "claude-aaa-111111.log"), 8);
		const oldCodex = file(join(folder, "codex-bbb-222222.log"), 400);
		const young = file(join(folder, "claude-ccc-333333.log"), 6);
		const edge = file(join(folder, "claude-ddd-444444.log"), 6.9);
		// Old, but not a log of `hd`:
		const foreign = [
			file(join(folder, "notes.txt"), 100),
			file(join(folder, "claude-eee.log"), 100),
			file(join(folder, "other-aaa-111111.log"), 100),
			file(join(folder, "claude-fff-555555.log.bak"), 100),
		];
		// A folder with the name of a log, with an old file in it.
		const lookalike = join(folder, "claude-ggg-666666.log");
		mkdirSync(lookalike);
		const inside = file(join(lookalike, "claude-hhh-777777.log"), 100);
		const old = new Date(NOW - 100 * DAY);
		utimesSync(lookalike, old, old);
		// A log name outside the log folder, with an old time.
		const outside = file(join(root.dir, "claude-iii-888888.log"), 100);

		const deleted = cleanupLogs(folder, { pattern, days: 7, nowMs: NOW });

		assert.equal(deleted, 2);
		assert.equal(existsSync(oldLog), false);
		assert.equal(existsSync(oldCodex), false);
		for (const path of [young, edge, ...foreign, lookalike, inside, outside]) assert.equal(existsSync(path), true, path);
	} finally {
		root.cleanup();
	}
});

test("cleanup does not follow or delete a link, and does not delete its target", (t) => {
	const root = tempRoot();
	try {
		const folder = join(root.dir, "harness-dispatch-u1");
		mkdirSync(folder);
		const outside = join(root.dir, "outside");
		mkdirSync(outside);
		const secret = file(join(outside, "claude-jjj-999999.log"), 100);
		const targetFile = file(join(root.dir, "target.txt"), 100);

		const fileLink = link(targetFile, join(folder, "claude-kkk-111111.log"), "file");
		const dirLink = link(outside, join(folder, "claude-lll-222222.log"), "junction");
		if (!fileLink && !dirLink) return t.skip(NO_LINK);
		const old = new Date(NOW - 100 * DAY);
		for (const path of [fileLink, dirLink]) if (path) lutimesSync(path, old, old);

		assert.equal(cleanupLogs(folder, { pattern, days: 7, nowMs: NOW }), 0);
		for (const path of [fileLink, dirLink].filter(Boolean)) assert.equal(lstatSync(path).isSymbolicLink(), true, path);
		assert.equal(existsSync(targetFile), true);
		assert.equal(existsSync(secret), true);
	} finally {
		root.cleanup();
	}
});

test("cleanup does not enter a log folder that is a link", (t) => {
	const root = tempRoot();
	try {
		const real = join(root.dir, "real");
		mkdirSync(real);
		const victim = file(join(real, "claude-mmm-333333.log"), 100);
		const folder = link(real, join(root.dir, "harness-dispatch-u1"), "junction");
		if (!folder) return t.skip(NO_LINK);
		assert.equal(cleanupLogs(folder, { pattern, days: 7, nowMs: NOW }), 0);
		assert.equal(existsSync(victim), true);
	} finally {
		root.cleanup();
	}
});

test("cleanup with days 0 does nothing, and a missing folder is not an error", () => {
	const root = tempRoot();
	try {
		const folder = join(root.dir, "harness-dispatch-u1");
		mkdirSync(folder);
		const oldLog = file(join(folder, "claude-aaa-111111.log"), 400);
		assert.equal(cleanupLogs(folder, { pattern, days: 0, nowMs: NOW }), 0);
		assert.equal(existsSync(oldLog), true);
		assert.equal(cleanupLogs(join(root.dir, "missing"), { pattern, days: 7, nowMs: NOW }), 0);
		assert.equal(cleanupLogs(oldLog, { pattern, days: 7, nowMs: NOW }), 0, "a file is not a folder");
	} finally {
		root.cleanup();
	}
});

// ----------------------------------------------------------- through dispatch

/** A temporary root with a stand-in `claude` program, as in dispatch.test.mjs. */
function sandbox() {
	const root = tempRoot();
	const exe = join(root.dir, isWindows ? "claude.exe" : "claude");
	writeFileSync(exe, "stand-in", { mode: 0o755 });
	return { ...root, tmpRoot: join(root.dir, "tmp"), env: { PATH: root.dir, HOME: root.dir, USERPROFILE: root.dir, HARNESS_DISPATCH_USAGE: "off" } };
}

const okExec = async () => makeResult({ stdout: fixture("claude", "synthetic-success.json") });

test("dispatch writes the log into the per-user folder and removes old logs at each run", async () => {
	const box = sandbox();
	try {
		const folder = join(box.tmpRoot, "harness-dispatch-tester");
		mkdirSync(folder, { recursive: true });
		const oldLog = file(join(folder, "claude-old-aaaaaa.log"), 8);
		const youngLog = file(join(folder, "claude-new-bbbbbb.log"), 1);
		const foreign = file(join(folder, "keep.txt"), 50);
		const outside = file(join(box.tmpRoot, "claude-old-cccccc.log"), 50);
		const oldFolder = join(folder, "codex-old-dddddd.log");
		mkdirSync(oldFolder);

		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec: okExec, tmpRoot: box.tmpRoot, userKey: "tester", now: () => NOW });

		assert.equal(envelope.ok, true);
		assert.equal(dirname(envelope.log_file), folder);
		assert.equal(existsSync(envelope.log_file), true);
		assert.equal(existsSync(oldLog), false, "old log deleted");
		for (const path of [youngLog, foreign, outside, oldFolder]) assert.equal(existsSync(path), true, path);
		// The log of this run has a name that the pattern accepts, so a later run can clean it.
		assert.match(basename(envelope.log_file), pattern);
		assert.deepEqual(readdirSync(folder).filter((name) => name.startsWith("run-")), []);
	} finally {
		box.cleanup();
	}
});

test("HARNESS_DISPATCH_LOG_DAYS: 0 keeps every log, a number sets the age", async () => {
	const box = sandbox();
	try {
		const folder = join(box.tmpRoot, "harness-dispatch-tester");
		mkdirSync(folder, { recursive: true });
		const threeDays = file(join(folder, "claude-old-aaaaaa.log"), 3);
		const hundred = file(join(folder, "claude-old-bbbbbb.log"), 100);
		const run = (extra) => dispatch(makeRequest({ cwd: box.dir }), { env: { ...box.env, ...extra }, exec: okExec, tmpRoot: box.tmpRoot, userKey: "tester", now: () => NOW });

		await run({ HARNESS_DISPATCH_LOG_DAYS: "0" });
		assert.equal(existsSync(threeDays) && existsSync(hundred), true, "0 turns the cleanup off");
		await run({ HARNESS_DISPATCH_LOG_DAYS: "2" });
		assert.equal(existsSync(threeDays), false);
		assert.equal(existsSync(hundred), false);
	} finally {
		box.cleanup();
	}
});

test("a cleanup that cannot delete does not fail the run", async () => {
	const box = sandbox();
	try {
		const folder = join(box.tmpRoot, "harness-dispatch-tester");
		mkdirSync(folder, { recursive: true });
		// A read-only attribute or a lock makes a delete fail on some systems. This
		// folder has a log name: it is skipped. Whatever the reason, the run goes on.
		mkdirSync(join(folder, "claude-old-aaaaaa.log"));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec: okExec, tmpRoot: box.tmpRoot, userKey: "tester", now: () => NOW });
		assert.equal(envelope.ok, true);
		assert.equal(envelope.error, null);
	} finally {
		box.cleanup();
	}
});

test("a delete that fails does not stop the cleanup", () => {
	const root = tempRoot();
	try {
		const folder = join(root.dir, "harness-dispatch-u1");
		mkdirSync(folder);
		const paths = [file(join(folder, "claude-aaa-111111.log"), 8), file(join(folder, "claude-bbb-222222.log"), 8)];
		let calls = 0;
		const unlink = (path) => {
			calls += 1;
			if (calls === 1) throw Object.assign(new Error("locked"), { code: "EBUSY" });
			rmSync(path);
		};
		assert.equal(cleanupLogs(folder, { pattern, days: 7, nowMs: NOW, unlink }), 1);
		assert.equal(calls, 2, "the second file is still tried");
		assert.equal(paths.filter((path) => existsSync(path)).length, 1);
	} finally {
		root.cleanup();
	}
});

test("owner check: a log folder of another user is not cleaned and not used", () => {
	const root = tempRoot();
	try {
		const plain = join(root.dir, "harness-dispatch-u1");
		const sibling = join(root.dir, "harness-dispatch-u1-Ab12Cd");
		for (const folder of [plain, sibling]) mkdirSync(folder);
		const logs = [plain, sibling].map((folder) => file(join(folder, "claude-aaa-111111.log"), 30));
		// The real owner on POSIX, and 0 on Windows. Another id is another user.
		const owner = lstatSync(plain).uid;
		const options = { pattern, days: 7, nowMs: NOW };

		assert.equal(cleanupLogFolders(root.dir, "u1", { ...options, uid: owner + 1 }), 0);
		for (const log of logs) assert.equal(existsSync(log), true, log);
		assert.notEqual(ensureLogFolder(root.dir, "u1", { uid: owner + 1 }), plain);
		assert.equal(ensureLogFolder(root.dir, "u1", { uid: owner }), plain);
		assert.equal(cleanupLogFolders(root.dir, "u1", { ...options, uid: owner }), 2);
	} finally {
		root.cleanup();
	}
});

test("the cleanup of one user never touches the folders of a user with a longer name", () => {
	const root = tempRoot();
	try {
		const make = (name) => {
			const folder = join(root.dir, name);
			mkdirSync(folder, { recursive: true });
			return file(join(folder, "claude-aaa-111111.log"), 30);
		};
		const others = ["bob-abcdef", "bob_abcdef"].flatMap((key) => {
			const name = logFolderName(key);
			assert.equal(name.includes("-", "harness-dispatch-".length), false, "no hyphen in the user part");
			return [make(name), make(`${name}-Ab12Cd`)];
		});
		// The name that the earlier versions gave to both users. Such a folder stays on disk.
		others.push(make("harness-dispatch-bob_abcdef"));
		make("harness-dispatch-bob");
		make("harness-dispatch-bob-Ab12Cd");

		assert.equal(cleanupLogFolders(root.dir, "bob", { pattern, days: 7, nowMs: NOW }), 2, "only the two folders of bob");
		for (const log of others) assert.equal(existsSync(log), true, log);
	} finally {
		root.cleanup();
	}
});

test("sibling folders: old logs go, and only an old empty folder is removed", (t) => {
	const root = tempRoot();
	try {
		const make = (name, ageDays, ...logs) => {
			const folder = join(root.dir, name);
			mkdirSync(folder);
			for (const [log, age] of logs) file(join(folder, log), age);
			const time = new Date(NOW - ageDays * DAY);
			utimesSync(folder, time, time);
			return folder;
		};
		const emptied = make("harness-dispatch-u1-aaaaaa", 30, ["claude-a-b.log", 30]);
		const oldEmpty = make("harness-dispatch-u1-bbbbbb", 30);
		const youngEmpty = make("harness-dispatch-u1-cccccc", 1);
		const thisRun = make("harness-dispatch-u1-dddddd", 30);
		const withForeign = make("harness-dispatch-u1-eeeeee", 30, ["keep.txt", 30], ["claude-a-b.log", 30]);
		// Not the name that `mkdtemp` gives.
		const others = ["harness-dispatch-u1-abc", "harness-dispatch-u1-abcdefg", "harness-dispatch-u1-abc.de", "harness-dispatch-u10-aaaaaa", "xharness-dispatch-u1-aaaaaa"].map((name) => make(name, 30, ["claude-a-b.log", 30]));
		const victim = make("victim", 30, ["claude-a-b.log", 30]);
		const linked = link(victim, join(root.dir, "harness-dispatch-u1-ffffff"), "junction");
		if (!linked) t.diagnostic(NO_LINK);

		const deleted = cleanupLogFolders(root.dir, "u1", { pattern, days: 7, nowMs: NOW, keep: thisRun });

		assert.equal(deleted, 2);
		for (const gone of [emptied, oldEmpty]) assert.equal(existsSync(gone), false, gone);
		for (const stays of [youngEmpty, thisRun, join(withForeign, "keep.txt"), join(victim, "claude-a-b.log"), ...others.map((folder) => join(folder, "claude-a-b.log"))]) assert.equal(existsSync(stays), true, stays);
		assert.equal(existsSync(join(withForeign, "claude-a-b.log")), false);

		// `0` turns off the whole cleanup, the siblings also.
		const off = make("harness-dispatch-u1-gggggg", 30, ["claude-a-b.log", 30]);
		assert.equal(cleanupLogFolders(root.dir, "u1", { pattern, days: 0, nowMs: NOW }), 0);
		assert.equal(existsSync(join(off, "claude-a-b.log")), true);
		assert.equal(cleanupLogFolders(join(root.dir, "missing"), "u1", { pattern, days: 7, nowMs: NOW }), 0);
	} finally {
		root.cleanup();
	}
});

test("dispatch cleans the sibling folders, also when the plain name is taken", async () => {
	const box = sandbox();
	try {
		mkdirSync(box.tmpRoot);
		writeFileSync(join(box.tmpRoot, "harness-dispatch-tester"), "a file in the way");
		const older = join(box.tmpRoot, "harness-dispatch-tester-aaaaaa");
		mkdirSync(older);
		file(join(older, "claude-old-aaaaaa.log"), 30);
		const time = new Date(NOW - 30 * DAY);
		utimesSync(older, time, time);

		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec: okExec, tmpRoot: box.tmpRoot, userKey: "tester", now: () => NOW });

		assert.equal(envelope.ok, true);
		assert.equal(existsSync(older), false);
		assert.equal(existsSync(envelope.log_file), true, "the folder of this run stays");
	} finally {
		box.cleanup();
	}
});

test("no safe log folder: an error before the target starts", async () => {
	const box = sandbox();
	try {
		// A file in the place of the temporary folder: no folder can be made in it.
		writeFileSync(box.tmpRoot, "not a folder");
		const exec = async () => assert.fail("the target must not start");
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot, userKey: "tester", now: () => NOW });
		assert.equal(envelope.error.code, "target-error");
		assert.match(envelope.error.message, /private log folder.*did not start/s);
		assert.equal(envelope.exit_code, 1);
		assert.equal(envelope.log_file, null);
	} finally {
		box.cleanup();
	}
});

test("the default user key: the cleanup looks in the folder that the log goes to", async () => {
	// Acceptance finding F1: defaultDeps() had no userKey, so the cleanup used another folder than the writer.
	const box = sandbox();
	try {
		const folder = join(box.tmpRoot, logFolderName(defaultUserKey()));
		mkdirSync(folder, { recursive: true });
		const oldLog = file(join(folder, "claude-old-aaaaaa.log"), 30);
		const youngLog = file(join(folder, "claude-new-bbbbbb.log"), 1);

		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec: okExec, tmpRoot: box.tmpRoot, now: () => NOW });

		assert.equal(dirname(envelope.log_file), folder, "the log goes to the folder of the real user key");
		assert.equal(existsSync(oldLog), false, "the old log is deleted from that same folder");
		assert.equal(existsSync(youngLog), true);
	} finally {
		box.cleanup();
	}
});
