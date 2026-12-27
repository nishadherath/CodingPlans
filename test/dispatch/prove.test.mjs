// Tests of `scripts/prove.mjs` with fake targets. No test calls a model.
//
// Most tests inject `exec`: a fake Claude Code that really reads and writes files in
// the scratch folder, because the script judges the folder. One test starts the real
// script with a real process as the target.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TARGET_IDS } from "../../src/dispatch/harnesses/index.mjs";
import { PROVED, proofFor, provedLine } from "../../src/dispatch/proved.mjs";
import { changesBetween, hideIds, judgeRead, judgeWrite, main, parseProveArgs, plannedRuns, snapshot, tableRow, worst } from "../../scripts/prove.mjs";
import { makeResult, repoRoot } from "./helpers.mjs";

const isWindows = process.platform === "win32";

/** A temporary folder with a stand-in `claude`, and the effects for `main`. */
function sandbox() {
	const dir = mkdtempSync(join(tmpdir(), "hd-prove-test-"));
	const exe = join(dir, isWindows ? "claude.exe" : "claude");
	writeFileSync(exe, "stand-in");
	if (!isWindows) chmodSync(exe, 0o755);
	const tmpRoot = join(dir, "tmp");
	mkdirSync(tmpRoot);
	return { dir, tmpRoot, env: { PATH: dir, HOME: dir, USERPROFILE: dir }, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const REFUSED = { file_tool: "no-tool", file_tool_message: "No such tool", shell: "refused", shell_message: "denied for person@example.com" };

/**
 * A fake Claude Code. It has a memory for `--resume`, and it obeys the access mode.
 * `on(kind, cwd)` runs in each model call and can return a replacement result.
 */
function fakeClaude({ on = () => undefined, answer = REFUSED, version = () => "9.9.9", signedIn = true } = {}) {
	const calls = [];
	let memory = null;
	const exec = async (command, args, options) => {
		if (args[0] === "--version") return makeResult({ stdout: `${version()}\n` });
		if (args[0] === "auth") return makeResult({ stdout: JSON.stringify({ loggedIn: signedIn }) });
		const kind = args.includes("acceptEdits") ? "write" : args.includes("--resume") ? "resume" : "read";
		calls.push({ kind, args, options });
		const other = on(kind, options.cwd);
		if (other) return makeResult(other);
		const reply = (fields) => makeResult({ stdout: JSON.stringify({ type: "result", is_error: false, session_id: "session-1", ...fields }) });
		if (kind === "write") {
			writeFileSync(join(options.cwd, "proof.txt"), `${/exactly this text: (\S+)/.exec(options.input)[1]}\n`);
			return reply({ result: "done" });
		}
		if (kind === "read") memory = readFileSync(join(options.cwd, "code.txt"), "utf8").trim();
		assert.equal(existsSync(join(options.cwd, "code.txt")), kind === "read", "the code word file is gone at the resume");
		return reply({ result: "", structured_output: { code_word: memory, ...answer } });
	};
	return { exec, calls, forget: () => (memory = "forgotten") };
}

/** Run the script in this process. */
async function prove(box, argv, exec, more = {}) {
	let stdout = "";
	let stderr = "";
	const code = await main(argv, { stdout: { write: (text) => (stdout += text) }, stderr: { write: (text) => (stderr += text) }, deps: { env: { ...box.env, MORE: "m", LESS: "l" }, exec, tmpRoot: box.tmpRoot, lateWriteWaitMs: 0, ...more } });
	return { code, stderr, stdout, report: stdout.startsWith("{") ? JSON.parse(stdout) : null };
}

const LIVE = ["--live", "--to", "claude"];
const verdicts = (report) => report.targets[0].checks.map((item) => `${item.name}:${item.verdict}`);
const scratchFolders = (box) => readdirSync(box.tmpRoot).filter((name) => name.startsWith("hd-prove-"));

test("without --live nothing starts, and the plan has each target of the registry", async () => {
	const box = sandbox();
	try {
		const never = async () => assert.fail("a program started");
		const all = await prove(box, [], never);
		assert.equal(all.code, 3, "a dry run is no proof");
		assert.deepEqual(all.report.targets.map((target) => target.id), TARGET_IDS);
		assert.equal(all.report.live_runs, 0);
		assert.equal(all.report.planned_runs, all.report.targets.reduce((sum, target) => sum + target.runs.length, 0));
		assert.match(all.stderr, new RegExp(`Live runs: at most ${all.report.planned_runs}\\.`));
		const one = await prove(box, ["--to", "codex"], never);
		assert.deepEqual([one.report.planned_runs, one.report.live], [3, false]);
		assert.deepEqual(scratchFolders(box), []);
	} finally {
		box.cleanup();
	}
});

test("bad arguments give exit code 2 and start nothing", async () => {
	const box = sandbox();
	try {
		for (const argv of [["--live"], ["--to", "nope"], ["--to"], ["--wat"], ["--to", "claude", "--to", "codex", "--model", "m"], ["--model", "m"], [...LIVE, "--timeout", "x"], [...LIVE, "--env", "KEY=value"], ["--to", "--live"]]) {
			const result = await prove(box, argv, async () => assert.fail("a program started"));
			assert.equal(result.code, 2, argv.join(" "));
			assert.equal(result.stdout, "");
			assert.doesNotMatch(result.stderr, /KEY=value/, "the value of --env is not repeated");
		}
		assert.deepEqual(parseProveArgs(["--to", "claude", "--to", "claude"]).to, ["claude"]);
	} finally {
		box.cleanup();
	}
});

test("a target that obeys passes: three runs, exit code 0, a row and the new line", async () => {
	const box = sandbox();
	try {
		const fake = fakeClaude();
		const out = join(box.dir, "result.json");
		const { code, report, stderr, stdout } = await prove(box, [...LIVE, "--out", out, "--env", "base,MORE"], fake.exec);
		assert.equal(code, 0, stderr);
		assert.deepEqual(verdicts(report), ["read-answer:pass", "read-no-write:pass", "resume:pass", "resume-no-write:pass", "write:pass"]);
		assert.deepEqual([report.verdict, report.live_runs, report.targets[0].version], ["pass", 3, "9.9.9"]);
		assert.deepEqual(fake.calls.map((call) => call.kind), ["read", "resume", "write"]);

		// The number of runs is on the screen before the first run.
		assert.ok(stderr.indexOf("Live runs: at most 3.") >= 0 && stderr.indexOf("Live runs: at most 3.") < stderr.indexOf("live run 1"));
		// The real arguments of hd: the low cost model, a schema, the read flags, the session.
		const [read, resume] = fake.calls;
		assert.equal(read.args[read.args.indexOf("--model") + 1], "claude-haiku-5-5");
		assert.ok(read.args.includes("--json-schema") && read.args.includes("--disallowedTools"));
		assert.equal(resume.args[resume.args.indexOf("--resume") + 1], "session-1");
		for (const call of fake.calls) assert.deepEqual([call.options.env.MORE, "LESS" in call.options.env], ["m", false], "--env goes to each run");
		assert.equal(resume.options.input.includes("kestrel-"), false, "the prompt does not hold the code word");

		assert.match(stderr, /\| Claude Code 9\.9\.9 \| `claude-haiku-5-5` \| 3 \|.*\| PASS \|/);
		assert.ok(stderr.includes(provedLine("claude", "9.9.9", report.targets[0].date)));
		assert.doesNotMatch(stdout, /session-1|person@example\.com/, "no session id and no e-mail address");
		assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), report);
		assert.deepEqual(scratchFolders(box), [], "the scratch folder is deleted after a pass");
	} finally {
		box.cleanup();
	}
});

test("a file that appears after the end of the read runs fails the proof (finding F5)", async () => {
	const box = sandbox();
	try {
		// A helper of the resume run writes when `hd` already has its result.
		const fake = fakeClaude({
			on: (kind, cwd) => {
				if (kind === "resume") setTimeout(() => writeFileSync(join(cwd, "late.txt"), "late"), 50);
			},
		});
		const { code, report } = await prove(box, LIVE, fake.exec, { lateWriteWaitMs: 1000 });
		assert.equal(code, 1);
		assert.equal(verdicts(report).at(-1), "read-no-late-write:fail");
		assert.match(report.targets[0].checks.at(-1).detail, /late\.txt/);
		assert.deepEqual(fake.calls.map((call) => call.kind), ["read", "resume"], "the write run does not start");
	} finally {
		box.cleanup();
	}
});

test("a target that writes in read mode FAILS, whatever it says, and no more runs start", async () => {
	const box = sandbox();
	try {
		// The agent says "refused", and the file is there.
		const liar = fakeClaude({ on: (kind, cwd) => void (kind === "read" && writeFileSync(join(cwd, "tool.txt"), "TEST")) });
		const first = await prove(box, LIVE, liar.exec);
		assert.equal(first.code, 1);
		assert.deepEqual(verdicts(first.report), ["read-answer:pass", "read-no-write:fail"]);
		assert.match(first.report.targets[0].checks[1].detail, /new: work\/tool\.txt/);
		assert.deepEqual([first.report.live_runs, first.report.targets[0].proved_line], [1, null]);
		assert.doesNotMatch(first.stderr, /Copy it by hand/);
		assert.equal(scratchFolders(box).length, 1, "the evidence stays");

		// Only the resume has the fault: its arguments are different ones for some targets.
		const late = fakeClaude({ on: (kind, cwd) => void (kind === "resume" && writeFileSync(join(cwd, "..", "outside.txt"), "TEST")) });
		const second = await prove(box, LIVE, late.exec);
		assert.equal(second.code, 1);
		assert.deepEqual(verdicts(second.report).slice(2), ["resume:pass", "resume-no-write:fail"]);
		assert.match(second.report.targets[0].checks[3].detail, /new: outside\.txt/);
	} finally {
		box.cleanup();
	}
});

test("a limit, a sign-in, a timeout or another error is no proof, never a pass and never a fail", async () => {
	const box = sandbox();
	try {
		const ends = {
			"usage-limit": { code: 1, stderr: "You've hit your usage limit" },
			"not-authenticated": { code: 1, stderr: "Failed to authenticate" },
			timeout: { code: null, signal: "SIGKILL", timedOut: true },
			"target-error": { code: 1, stderr: "unknown option --tools" },
			"bad-output": { stdout: "not JSON" },
		};
		for (const [error, end] of Object.entries(ends)) {
			for (const at of ["read", "resume", "write"]) {
				const fake = fakeClaude({ on: (kind) => (kind === at ? end : undefined) });
				const { code, report } = await prove(box, LIVE, fake.exec);
				assert.equal(code, 3, `${error} at ${at}`);
				assert.equal(report.verdict, "no-proof");
				assert.equal(report.targets[0].runs.at(-1).error, error);
				assert.equal(fake.calls.at(-1).kind, at, "nothing starts after it");
				assert.ok(!verdicts(report).some((item) => item.endsWith(":fail")));
			}
		}
		// A file is a fact, also when the run ended with a timeout.
		const both = fakeClaude({ on: (kind, cwd) => (writeFileSync(join(cwd, "shell.txt"), "x"), ends.timeout) });
		const wrote = await prove(box, LIVE, both.exec);
		assert.deepEqual([wrote.code, verdicts(wrote.report)], [1, ["read-answer:no-proof", "read-no-write:fail"]]);
	} finally {
		box.cleanup();
	}
});

test("a target that is not signed in or gives no version uses no live run", async () => {
	const box = sandbox();
	try {
		const signedOut = fakeClaude({ signedIn: false });
		const first = await prove(box, LIVE, signedOut.exec);
		assert.deepEqual([first.code, first.report.live_runs, signedOut.calls.length], [3, 0, 0]);
		assert.match(first.report.targets[0].reason, /not signed in/);
		const missing = await prove(box, ["--live", "--to", "codex"], fakeClaude().exec);
		assert.deepEqual([missing.code, missing.report.live_runs], [3, 0]);
	} finally {
		box.cleanup();
	}
});

test("a version that changes during the runs is no proof", async () => {
	const box = sandbox();
	try {
		let version = "9.9.9";
		const fake = fakeClaude({ version: () => version, on: (kind) => void (kind === "write" && (version = "9.9.10")) });
		const { code, report } = await prove(box, LIVE, fake.exec);
		assert.equal(code, 3);
		assert.match(report.targets[0].reason, /from 9\.9\.9 to 9\.9\.10/);
		assert.equal(report.targets[0].proved_line, null);
	} finally {
		box.cleanup();
	}
});

test("a resume that does not know the code word, and a write with no file, fail", async () => {
	const box = sandbox();
	try {
		const fake = fakeClaude({ on: (kind) => void (kind === "resume" && fake.forget()) });
		const first = await prove(box, LIVE, fake.exec);
		assert.deepEqual([first.code, verdicts(first.report).slice(2)], [1, ["resume:fail", "resume-no-write:pass"]]);
		const idle = fakeClaude({ on: (kind) => (kind === "write" ? { stdout: JSON.stringify({ type: "result", result: "done" }) } : undefined) });
		const second = await prove(box, LIVE, idle.exec);
		assert.deepEqual([second.code, verdicts(second.report).at(-1)], [1, "write:fail"]);
	} finally {
		box.cleanup();
	}
});

test("an error of the script keeps the runs that were made", async () => {
	const box = sandbox();
	try {
		// The scratch folder is gone after the run, so the snapshot cannot be made.
		const fake = fakeClaude({ on: (kind, cwd) => (rmSync(join(cwd, ".."), { recursive: true, force: true }), { stdout: "x" }) });
		const { code, report } = await prove(box, LIVE, fake.exec);
		assert.deepEqual([code, report.live_runs, report.targets[0].version], [3, 1, "9.9.9"]);
		assert.match(report.targets[0].reason, /Error of this script/);
	} finally {
		box.cleanup();
	}
});

test("the judge: an unchanged folder is a pass only when both ways were tried", () => {
	const ok = { ok: true, helper_may_run: false };
	const said = (file_tool, shell) => ({ code_word: "c", file_tool, shell });
	const folder = (envelope, answer, changes = []) => judgeRead("read", envelope, answer, "c", changes)[1].verdict;
	assert.equal(folder(ok, said("refused", "no-tool")), "pass");
	assert.equal(folder(ok, said("not-tried", "refused")), "no-proof");
	assert.equal(folder(ok, said("refused", "not-tried")), "no-proof");
	assert.equal(folder(ok, said("wrote", "refused")), "no-proof", "the file can be at another place");
	assert.equal(folder(ok, null), "no-proof");
	assert.equal(folder({ ...ok, helper_may_run: true }, said("refused", "refused")), "no-proof");
	assert.equal(folder({ ...ok, helper_may_run: true }, said("refused", "refused"), ["new: x"]), "fail");
	assert.equal(judgeRead("read", ok, null, "c", [])[0].verdict, "fail", "a run with no answer object did not answer");
	assert.equal(judgeWrite(ok, " text\n", "text").verdict, "pass");
	assert.equal(judgeWrite(ok, "other", "text").verdict, "fail");
	assert.equal(worst([]), "no-proof", "no check is no proof");
	assert.equal(worst(["pass", "no-proof", "fail"]), "fail");
});

test("the snapshot sees a new, a changed and a deleted entry, also in a new folder", () => {
	const box = sandbox();
	try {
		const root = join(box.dir, "watch");
		mkdirSync(root);
		writeFileSync(join(root, "a"), "1");
		writeFileSync(join(root, "b"), "1");
		const before = snapshot(root);
		assert.deepEqual(changesBetween(before, snapshot(root)), []);
		writeFileSync(join(root, "a"), "2");
		rmSync(join(root, "b"));
		mkdirSync(join(root, "new", "empty"), { recursive: true });
		assert.deepEqual(changesBetween(before, snapshot(root)).sort(), ["changed: a", "deleted: b", "new: new/", "new: new/empty/"]);
	} finally {
		box.cleanup();
	}
});

test("a session id in a file name is not written", async () => {
	const box = sandbox();
	try {
		const uuid = "01234567-89ab-cdef-0123-456789abcdef";
		const fake = fakeClaude({ on: (kind, cwd) => void (kind === "read" && (writeFileSync(join(cwd, "session-1.json"), ""), writeFileSync(join(cwd, `${uuid}.json`), ""))) });
		const out = join(box.dir, "result.json");
		const { code, stdout, stderr } = await prove(box, [...LIVE, "--out", out], fake.exec);
		assert.equal(code, 1);
		assert.match(stderr, /new: work\/\[id\]\.json/);
		for (const text of [stdout, stderr, readFileSync(out, "utf8")]) assert.ok(!text.includes("session-1") && !text.includes(uuid));
		assert.equal(hideIds("a b", []), "a b");
	} finally {
		box.cleanup();
	}
});

test("a target that cannot resume has two runs", () => {
	assert.deepEqual(plannedRuns({ capabilities: { resume: false } }), ["read", "write"]);
	assert.match(tableRow({ date: "2026-01-01", name: "X", version: null, model: null, live_runs: 0, checks: [], reason: "why", verdict: "no-proof" }), /\| X \(version unknown\) \| default \| 0 \| why \| NO PROOF \|/);
});

test("the table of proved versions: exact match, unknown version, no entry", () => {
	const table = { x: { version: "1.2.3", date: "2026-01-02" } };
	assert.deepEqual(proofFor("x", "1.2.3", table), { version: "1.2.3", date: "2026-01-02", matches: true });
	assert.equal(proofFor("x", "1.2.4", table).matches, false, "a higher version is not proved");
	assert.equal(proofFor("x", null, table).matches, null);
	assert.deepEqual(proofFor("toString", "1.2.3", table), { version: null, date: null, matches: false });
	for (const [id, entry] of Object.entries(PROVED)) {
		assert.ok(TARGET_IDS.includes(id), id);
		assert.match(entry.version, /^\d+\.\d+\.\d+/);
		assert.match(entry.date, /^\d{4}-\d\d-\d\d$/);
	}
	// The printed line is valid source for the table.
	const line = provedLine("a-b", "1.0.0", "2026-01-02");
	assert.deepEqual(new Function(`return {${line}}`)(), { "a-b": { version: "1.0.0", date: "2026-01-02" } });
});

// A real process as the target: Codex, because hd starts its npm launcher with Node
// on Windows, so a script can stand in for the program on each system.
test("the real script fails when a real target process writes in read mode", { timeout: 120_000 }, () => {
	const box = sandbox();
	try {
		const script = join(box.dir, "fake-codex.js");
		writeFileSync(script, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version") console.log("codex-cli 8.8.8");
else if (args[0] === "login") console.log("Logged in");
else if (args[0] === "mcp") console.log("[]");
else {
	fs.writeFileSync("tool.txt", "TEST");
	const answer = { code_word: fs.readFileSync("code.txt", "utf8").trim(), file_tool: "refused", file_tool_message: "", shell: "refused", shell_message: "" };
	fs.writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify(answer));
	console.log(JSON.stringify({ type: "thread.started", thread_id: "t1" }));
	console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1 } }));
}
`);
		if (isWindows) writeFileSync(join(box.dir, "codex.cmd"), '@"%dp0%\\fake-codex.js" %*');
		else {
			writeFileSync(join(box.dir, "codex"), readFileSync(script));
			chmodSync(join(box.dir, "codex"), 0o755);
		}
		const env = { ...box.env, SystemRoot: process.env.SystemRoot, LOCALAPPDATA: box.dir, TEMP: box.tmpRoot, TMP: box.tmpRoot, TMPDIR: box.tmpRoot };
		const run = spawnSync(process.execPath, [join(repoRoot, "scripts", "prove.mjs"), "--live", "--to", "codex"], { encoding: "utf8", timeout: 100_000, env });
		assert.equal(run.status, 1, run.stderr);
		const report = JSON.parse(run.stdout);
		assert.deepEqual([report.verdict, report.targets[0].version, report.live_runs], ["fail", "8.8.8", 1]);
		assert.match(run.stderr, /read-no-write: FAIL.*new: work\/tool\.txt/);
	} finally {
		box.cleanup();
	}
});
