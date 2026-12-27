// dispatch() tests with an injected spawn function. No real target runs.
//
// The fake `exec` records its calls. The fake environment holds a temporary
// PATH folder with a file named like the target executable, so that
// resolution finds a target without any real CLI.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { dispatch, doctor, listModels, listTargets } from "../../src/dispatch/index.mjs";
import { PROVED } from "../../src/dispatch/proved.mjs";
import { fixture, makeRequest, makeResult } from "./helpers.mjs";

const isWindows = process.platform === "win32";

/** A temp folder with a stand-in executable for each name. Returns { dir, env, cleanup }. */
function sandbox(names = ["claude", "codex", "agy"]) {
	const dir = mkdtempSync(join(tmpdir(), "hd-dispatch-test-"));
	for (const name of names) {
		const file = join(dir, isWindows ? `${name}.exe` : name);
		writeFileSync(file, "stand-in");
		if (!isWindows) chmodSync(file, 0o755);
	}
	const tmpRoot = join(dir, "tmp");
	return {
		dir,
		tmpRoot,
		env: { PATH: dir, HOME: dir, USERPROFILE: dir },
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
	};
}

/** A fake exec that returns the given results in order and records each call. */
function fakeExec(...results) {
	const calls = [];
	const exec = async (command, args, options) => {
		calls.push({ command, args, options });
		const next = results.length > 1 ? results.shift() : results[0];
		return typeof next === "function" ? next(command, args, options) : next;
	};
	exec.calls = calls;
	return exec;
}

test("success: the envelope carries answer, usage and the log file", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ stdout: fixture("claude", "synthetic-success.json") }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir, model: "sonnet" }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.ok, true);
		assert.equal(envelope.harness, "claude");
		assert.equal(envelope.text, "OK");
		assert.equal(envelope.model, "claude-sonnet-5-5", "the reported model wins over the requested one");
		assert.equal(envelope.access, "read");
		assert.equal(envelope.exit_code, 0);
		assert.equal(envelope.error, null);
		assert.equal(envelope.usage.cache_read_tokens, 3000);
		assert.equal(envelope.cost_usd, 0.0123);
		assert.equal(statSync(envelope.log_file).isFile(), true);
		assert.match(readFileSync(envelope.log_file, "utf8"), /=== stdout ===[\s\S]*OK[\s\S]*=== stderr ===/);

		// The spawn arguments: an absolute command, an array, the depth variable, a tree kill.
		const call = exec.calls[0];
		assert.ok(call.command.startsWith(box.dir));
		assert.deepEqual(call.args.slice(0, 2), ["-p", "--output-format"]);
		assert.equal(call.options.input, "Say OK.");
		assert.equal(call.options.killTree, true);
		assert.equal(call.options.timeoutMs, 600_000);
		assert.equal(call.options.cwd, box.dir);
		assert.equal(call.options.env.HARNESS_DISPATCH_DEPTH, "1");
	} finally {
		box.cleanup();
	}
});

test("non-zero exit gives target-error and keeps the log", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ code: 3, stderr: "something broke" }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.ok, false);
		assert.equal(envelope.error.code, "target-error");
		assert.equal(envelope.exit_code, 1);
		assert.match(readFileSync(envelope.log_file, "utf8"), /something broke/);
	} finally {
		box.cleanup();
	}
});

test("timeout gives the timeout error and exit code 1", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ code: null, signal: "SIGKILL", timedOut: true }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir, timeoutSec: 7 }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "timeout");
		assert.equal(envelope.exit_code, 1);
		assert.match(envelope.error.message, /7 seconds/);
		assert.equal(exec.calls[0].options.timeoutMs, 7000);
	} finally {
		box.cleanup();
	}
});

test("helper_may_run comes from the runner, for a success, a timeout and a failure", async () => {
	const box = sandbox();
	try {
		const run = async (result) => dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec: fakeExec(makeResult(result)), tmpRoot: box.tmpRoot });
		const answer = { stdout: fixture("claude", "synthetic-success.json") };
		const clean = await run(answer);
		assert.deepEqual([clean.ok, clean.helper_may_run], [true, false]);
		const held = await run({ ...answer, helperMayRun: true });
		assert.deepEqual([held.ok, held.text, held.helper_may_run], [true, "OK", true], "the task is finished, and a helper runs on");
		const failed = await run({ stdout: "I am not JSON", helperMayRun: true });
		assert.deepEqual([failed.error.code, failed.helper_may_run], ["bad-output", true]);

		const timedOut = { code: null, signal: "SIGKILL", timedOut: true };
		const stopped = await run(timedOut);
		assert.equal(stopped.helper_may_run, false);
		assert.doesNotMatch(stopped.error.message, /helper_may_run/);
		const unsure = await run({ ...timedOut, helperMayRun: true });
		assert.equal(unsure.helper_may_run, true);
		assert.match(unsure.error.message, /helper_may_run.*docs\/safety\.md/);
		assert.doesNotMatch(unsure.error.message, /ended by itself/);
		const late = await run({ ...answer, code: 0, timedOut: true });
		assert.equal(late.error.code, "timeout");
		assert.match(late.error.message, /ended by itself during the stop, so its output in the log file can be complete/);
	} finally {
		box.cleanup();
	}
});

// Two Codex programs on PATH: `hd` asks each for its version before the run.
test("helper_may_run also covers the version probe", async () => {
	const box = sandbox();
	const other = sandbox(["codex"]);
	try {
		const exec = fakeExec((command, args) => {
			if (args.includes("--version")) return makeResult({ stdout: "codex-cli 1.2.3", helperMayRun: true });
			return makeResult({ stdout: args.includes("mcp") ? "[]" : fixture("codex", "synthetic-events.jsonl") });
		});
		const env = { ...box.env, PATH: [box.dir, other.dir].join(delimiter) };
		const envelope = await dispatch(makeRequest({ to: "codex", cwd: box.dir }), { env, exec, tmpRoot: box.tmpRoot });
		assert.ok(exec.calls.some((call) => call.args.includes("--version")), "a probe ran");
		assert.deepEqual([envelope.ok, envelope.helper_may_run], [true, true]);
	} finally {
		box.cleanup();
		other.cleanup();
	}
});

// Seen with Antigravity 1.6.4 on 2026-12-27: a resumed run repeats the value of an earlier turn.
test("antigravity: a repeated structured output is no answer when the request has no schema", async () => {
	const box = sandbox();
	try {
		const run = (response, request = {}) => {
			const stdout = JSON.stringify({ conversation_id: "c1", status: "SUCCESS", response, structured_output: { answer: "old" } });
			return dispatch(makeRequest({ to: "antigravity", cwd: box.dir, resume: "c1", ...request }), { env: box.env, exec: fakeExec(makeResult({ stdout })), tmpRoot: box.tmpRoot });
		};
		const plain = await run("New text.");
		assert.deepEqual([plain.ok, plain.text, plain.structured], [true, "New text.", null]);
		assert.equal((await run("")).error.code, "bad-output");
		assert.deepEqual((await run("", { schema: { path: "schema.json" } })).structured, { answer: "old" });
	} finally {
		box.cleanup();
	}
});

// The server list of a Codex read run starts the same program, so its helpers count too.
test("helper_may_run also covers the call that prepares a run", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec((command, args) => (args[0] === "mcp" ? makeResult({ stdout: "[]", helperMayRun: true }) : makeResult({ stdout: fixture("codex", "synthetic-events.jsonl") })));
		const envelope = await dispatch(makeRequest({ to: "codex", cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.deepEqual([envelope.ok, envelope.helper_may_run], [true, true]);

		const broken = fakeExec(makeResult({ code: null, timedOut: true, helperMayRun: true }));
		const refused = await dispatch(makeRequest({ to: "codex", cwd: box.dir }), { env: box.env, exec: broken, tmpRoot: box.tmpRoot });
		assert.equal(broken.calls.length, 1, "the run did not start");
		assert.deepEqual([refused.error.code, refused.helper_may_run], ["target-error", true]);
	} finally {
		box.cleanup();
	}
});

test("output that is not JSON gives bad-output", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ stdout: "I am not JSON" }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "bad-output");
		assert.equal(envelope.exit_code, 1);
		assert.equal(envelope.text, "");
	} finally {
		box.cleanup();
	}
});

test("a parseOutput that throws gives bad-output", async () => {
	const box = sandbox();
	try {
		// A Symbol cannot become text. The Claude adapter throws when it joins stderr.
		const exec = fakeExec(makeResult({ stderr: Symbol("x") }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "bad-output");
	} finally {
		box.cleanup();
	}
});

test("dispatch never rejects, even when exec breaks its contract", async () => {
	const box = sandbox();
	try {
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec: async () => null, tmpRoot: box.tmpRoot });
		assert.equal(envelope.ok, false);
		assert.equal(envelope.exit_code, 1);
	} finally {
		box.cleanup();
	}
});

test("depth guard: refuses before any spawn, exit code 4", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult());
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: { ...box.env, HARNESS_DISPATCH_DEPTH: "1" }, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "depth-exceeded");
		assert.equal(envelope.exit_code, 4);
		assert.equal(exec.calls.length, 0, "the target must not start");

		// A higher maximum allows one more level, and the child gets depth 2.
		const ok = fakeExec(makeResult({ stdout: fixture("claude", "synthetic-success.json") }));
		const allowed = await dispatch(makeRequest({ cwd: box.dir }), { env: { ...box.env, HARNESS_DISPATCH_DEPTH: "1", HARNESS_DISPATCH_MAX_DEPTH: "2" }, exec: ok, tmpRoot: box.tmpRoot });
		assert.equal(allowed.ok, true);
		assert.equal(ok.calls[0].options.env.HARNESS_DISPATCH_DEPTH, "2");
	} finally {
		box.cleanup();
	}
});

test("target not installed: exit code 3, no spawn", async () => {
	const box = sandbox([]);
	try {
		const exec = fakeExec(makeResult());
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "not-installed");
		assert.equal(envelope.exit_code, 3);
		assert.equal(exec.calls.length, 0);
		assert.equal(envelope.log_file, null);
	} finally {
		box.cleanup();
	}
});

test("only a shim on PATH: not-startable, exit code 3", { skip: !isWindows && "shim rule is a Windows rule" }, async () => {
	const box = sandbox([]);
	try {
		writeFileSync(join(box.dir, "claude.cmd"), "@echo shim");
		const exec = fakeExec(makeResult());
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "not-startable");
		assert.equal(envelope.exit_code, 3);
	} finally {
		box.cleanup();
	}
});

test("a spawn error gives not-startable", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ code: null, spawnError: Object.assign(new Error("x"), { code: "ENOENT" }) }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "not-startable");
		assert.match(envelope.error.message, /ENOENT/);
	} finally {
		box.cleanup();
	}
});

// H2: a quote-heavy agy prompt under 24,000 characters can still pass the
// 32,767-character Windows command line after escaping. The OS refuses the
// start. That is a usage problem of the caller, not a missing target.
test("a command line that is too long for the OS gives prompt-too-long, not not-startable", async () => {
	const box = sandbox();
	try {
		for (const code of ["ENAMETOOLONG", "E2BIG"]) {
			const exec = fakeExec(makeResult({ code: null, spawnError: Object.assign(new Error("x"), { code }) }));
			const envelope = await dispatch(makeRequest({ to: "antigravity", cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
			assert.equal(envelope.error.code, "prompt-too-long", code);
			assert.equal(envelope.exit_code, 2, code);
		}
	} finally {
		box.cleanup();
	}
});

// H2: the envelope `exit_code` is the code of hd (deviation 3 of H1). The raw
// code of the target must then be in the log file, as the H1 note says.
test("the log file records the exit code and signal of the target", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ code: 7, signal: null, stdout: "out", stderr: "err" }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		const log = readFileSync(envelope.log_file, "utf8");
		assert.match(log, /exit code: 7, signal: none/);
		assert.match(log, /out/);
		assert.match(log, /err/);
	} finally {
		box.cleanup();
	}
});

test("prompt-too-long for zcode: exit code 2, no spawn", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult());
		const envelope = await dispatch(makeRequest({ to: "zcode", cwd: box.dir, prompt: "x".repeat(24001) }), { env: { ...box.env, HARNESS_DISPATCH_ZCODE_PATH: process.execPath }, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.error.code, "prompt-too-long");
		assert.equal(envelope.exit_code, 2);
		assert.equal(exec.calls.length, 0);
	} finally {
		box.cleanup();
	}
});

test("capability checks give usage errors", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult());
		const deps = { env: box.env, exec, tmpRoot: box.tmpRoot };
		// "max" is accepted for Codex since H3 part 1. A resume is accepted by every target.
		const effort = await dispatch(makeRequest({ to: "codex", cwd: box.dir, effort: "max" }), deps);
		assert.notEqual(effort.error?.code, "usage");
		exec.calls.length = 0;
		const missing = await dispatch(makeRequest({ cwd: join(box.dir, "no-such-folder") }), deps);
		assert.equal(missing.error.code, "usage");
		assert.equal(exec.calls.length, 0);
	} finally {
		box.cleanup();
	}
});

test("text longer than max-chars is cut and flagged", async () => {
	const box = sandbox();
	try {
		const long = JSON.stringify({ type: "result", is_error: false, result: "a".repeat(100), session_id: "s" });
		const exec = fakeExec(makeResult({ stdout: long }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir, maxChars: 10 }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.text.length, 10);
		assert.equal(envelope.truncated, true);
		assert.match(readFileSync(envelope.log_file, "utf8"), /a{100}/, "the full output stays in the log");
	} finally {
		box.cleanup();
	}
});

test("codex: the -o temp file is read, then deleted", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec((command, args) => {
			if (args[0] === "mcp") return makeResult({ stdout: "[]" }); // the server list of a read run
			const out = args[args.indexOf("-o") + 1];
			writeFileSync(out, "Answer from the file\n");
			return makeResult({ stdout: fixture("codex", "synthetic-events.jsonl") });
		});
		const envelope = await dispatch(makeRequest({ to: "codex", cwd: box.dir }), { env: box.env, exec, tmpRoot: box.tmpRoot });
		assert.equal(envelope.ok, true);
		assert.equal(envelope.text, "Answer from the file");
		assert.equal(envelope.session_id, "0199a213-81c0-7800-8aa1-bbab2a035a53");
		const run = exec.calls.find((call) => call.args[0] === "exec");
		const out = run.args[run.args.indexOf("-o") + 1];
		assert.equal(existsSync(out), false, "temp file deleted");
		const leftovers = readdirSync(dirname(envelope.log_file)).filter((name) => name.startsWith("run-"));
		assert.deepEqual(leftovers, [], "temp folder deleted");
		assert.equal(existsSync(envelope.log_file), true, "log kept");
	} finally {
		box.cleanup();
	}
});

test("the environment is not printed: the envelope has no env data", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ stdout: fixture("claude", "synthetic-success.json") }));
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: { ...box.env, SECRET_TOKEN: "sk-should-not-appear-123456789" }, exec, tmpRoot: box.tmpRoot });
		assert.doesNotMatch(JSON.stringify(envelope), /sk-should-not-appear/);
	} finally {
		box.cleanup();
	}
});

test("list and doctor use only version and auth probes", async () => {
	const box = sandbox();
	try {
		const env = { ...box.env, HARNESS_DISPATCH_ZCODE_PATH: process.execPath };
		const exec = fakeExec((command, args) => {
			if (args[0] === "--version") return makeResult({ stdout: "9.8.7\n" });
			if (args.join(" ") === "auth status --json") return makeResult({ stdout: '{"loggedIn":true}' });
			if (args.join(" ") === "login status") return makeResult({ code: 1, stdout: "Not logged in" });
			return makeResult({ code: 9 });
		});
		const list = await listTargets({ env, exec });
		assert.deepEqual(list.targets.map((t) => [t.id, t.installed, t.version]), [["claude", true, "9.8.7"], ["codex", true, "9.8.7"], ["antigravity", true, "9.8.7"], ["zcode", true, "9.8.7"]]);

		const report = await doctor(undefined, { env, exec });
		const byId = Object.fromEntries(report.targets.map((t) => [t.id, t.authenticated]));
		assert.deepEqual(byId, { claude: true, codex: false, antigravity: null, zcode: null });
		assert.equal(report.ok, false);
		assert.equal(report.exit_code, 1);

		for (const call of exec.calls) {
			assert.ok(!call.args.includes("-p") && !call.args.includes("exec"), `a model-call argument in: ${call.args.join(" ")}`);
		}
	} finally {
		box.cleanup();
	}
});

test("doctor reports a missing target with exit code 3", async () => {
	const box = sandbox(["claude"]);
	try {
		const exec = fakeExec(makeResult({ stdout: "1.0.0" }));
		const report = await doctor("codex", { env: box.env, exec });
		assert.equal(report.targets[0].installed, false);
		assert.equal(report.exit_code, 3);
	} finally {
		box.cleanup();
	}
});

test("doctor compares the version with the proved one, and does not change ok or the exit code", async () => {
	const box = sandbox();
	try {
		const look = async (version) => {
			const exec = fakeExec((command, args) => {
				if (args[0] === "--version") return makeResult(version ? { stdout: version } : { code: null, timedOut: true });
				return makeResult({ stdout: '{"loggedIn":true}' });
			});
			const report = await doctor("claude", { env: box.env, exec, versionCache: new Map() });
			return { report, target: report.targets[0] };
		};
		const same = await look(PROVED.claude.version);
		assert.deepEqual(same.target.proof, { ...PROVED.claude, matches: true });
		assert.deepEqual([same.report.exit_code, same.target.notes], [0, []]);

		const other = await look("99.0.0");
		assert.deepEqual(other.target.proof, { ...PROVED.claude, matches: false });
		assert.deepEqual([other.report.ok, other.report.exit_code], [true, 0]);
		assert.equal(other.target.notes.length, 1);
		assert.match(other.target.notes[0], /not with the installed version 99\.0\.0/);

		const slow = await look(null);
		assert.equal(slow.target.proof.matches, null, "the version is not known");
		assert.doesNotMatch(slow.target.notes.join(" "), /proved/);
	} finally {
		box.cleanup();
	}
});

test("--env base limits each start of the target, and the default gives all", async () => {
	const box = sandbox();
	const other = sandbox(["codex"]);
	try {
		const exec = fakeExec((command, args) => {
			if (args.includes("--version")) return makeResult({ stdout: "codex-cli 1.2.3" });
			return makeResult({ stdout: args.includes("mcp") ? "[]" : fixture("codex", "synthetic-events.jsonl") });
		});
		// Two copies of Codex: a version probe, the server list and the run start it.
		const env = { ...box.env, PATH: [box.dir, other.dir].join(delimiter), OTHER_VENDOR_KEY: "k", WANTED: "w" };
		const run = (envKeep) => dispatch(makeRequest({ to: "codex", cwd: box.dir, envKeep }), { env, exec, tmpRoot: box.tmpRoot, versionCache: new Map() });
		assert.equal((await run(["WANTED"])).ok, true);
		assert.ok(exec.calls.length >= 4);
		for (const call of exec.calls) {
			assert.equal("OTHER_VENDOR_KEY" in call.options.env, false, call.args.join(" "));
			assert.equal(call.options.env.WANTED, "w");
		}
		assert.equal(exec.calls.at(-1).options.env.HARNESS_DISPATCH_DEPTH, "1", "the depth guard stays");

		exec.calls.length = 0;
		await run(null);
		assert.equal(exec.calls.at(-1).options.env.OTHER_VENDOR_KEY, "k");
	} finally {
		box.cleanup();
		other.cleanup();
	}
});

test("doctor with a limited environment checks the version and the sign-in with it", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec((command, args) => makeResult({ stdout: args[0] === "--version" ? "1.0.0" : '{"loggedIn":false}' }));
		const report = await doctor("claude", { env: { ...box.env, SECRET: "s" }, exec, versionCache: new Map() }, { envKeep: [] });
		assert.equal(exec.calls.length, 2);
		for (const call of exec.calls) assert.equal("SECRET" in call.options.env, false);
		assert.match(report.targets[0].notes.join(" "), /comes from a variable needs its name in --env/);
	} finally {
		box.cleanup();
	}
});

test("models: antigravity lists, claude says unsupported", async () => {
	const box = sandbox();
	try {
		const exec = fakeExec(makeResult({ stdout: fixture("antigravity", "models.txt") }));
		const agy = await listModels("antigravity", { env: box.env, exec });
		assert.equal(agy.models.length, 2);
		assert.deepEqual(exec.calls[0].args, ["models"]);
		const claude = await listModels("claude", { env: box.env, exec });
		assert.equal(claude.supported, false);
		assert.equal(claude.ok, true);
	} finally {
		box.cleanup();
	}
});

test("a PATH with several folders still resolves in order", async () => {
	const first = sandbox([]);
	const second = sandbox(["claude"]);
	try {
		const exec = fakeExec(makeResult({ stdout: fixture("claude", "synthetic-success.json") }));
		const env = { PATH: [first.dir, second.dir].join(delimiter), HOME: first.dir, USERPROFILE: first.dir };
		const envelope = await dispatch(makeRequest({ cwd: first.dir }), { env, exec, tmpRoot: first.tmpRoot });
		assert.equal(envelope.ok, true);
		assert.ok(exec.calls[0].command.startsWith(second.dir));
	} finally {
		first.cleanup();
		second.cleanup();
	}
});

test("a sign-in failure under --env names the option as a possible cause (finding F9)", async () => {
	const box = sandbox();
	try {
		const expired = makeResult({ code: 1, stdout: fixture("claude", "real-auth-expired.stdout.json") });
		const exec = fakeExec((command, args) => (args[0] === "--version" ? makeResult({ stdout: "9.9.9\n" }) : expired));
		const run = (envKeep) => dispatch(makeRequest({ to: "claude", cwd: box.dir, envKeep }), { env: box.env, exec, tmpRoot: box.tmpRoot, versionCache: new Map() });
		const limited = await run([]);
		assert.equal(limited.error.code, "not-authenticated");
		assert.match(limited.error.message, /needs its name in --env/);
		assert.doesNotMatch((await run(undefined)).error.message, /--env/);
	} finally {
		box.cleanup();
	}
});
