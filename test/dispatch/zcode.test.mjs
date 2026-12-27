// Tests of the ZCode adapter and of the way to find and start its program. The
// exec of every test is a double, except one: it starts this Node program with the
// start-up module of `launchZcode`, which needs no ZCode and no model.
//
// Fixtures: `real-ok-read` and `real-resume-write` come from live runs. `real-http-*` come
// from the real program against a local stand-in model service. Ids are replaced.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dispatch } from "../../src/dispatch/index.mjs";
import zcode, { MAX_PROMPT_CHARS, READ_REMOVED_TOOLS } from "../../src/dispatch/harnesses/zcode.mjs";
import { diagnose, launchZcode, resolveZcode } from "../../src/dispatch/resolve.mjs";
import { fixture, makeCtx, makeRequest, makeResult } from "./helpers.mjs";

const isWindows = process.platform === "win32";
const request = (overrides) => makeRequest({ to: "zcode", ...overrides });
const build = (overrides) => zcode.buildInvocation(request(overrides), makeCtx());

function sandbox() {
	const dir = mkdtempSync(join(tmpdir(), "hd-zcode-"));
	return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A folder tree like the one of the desktop app. Returns the program file. */
function fakeApp(root) {
	const resources = join(root, "Programs", "ZCode", "resources");
	mkdirSync(join(resources, "glm"), { recursive: true });
	mkdirSync(join(resources, "config", "provider"), { recursive: true });
	writeFileSync(join(resources, "config", "provider", "zcode-builtin.json"), "{}");
	const file = join(resources, "glm", "zcode.cjs");
	writeFileSync(file, "console.log(JSON.stringify([process.env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE, process.env.ZCODE_MODEL_RETRY_MAX_RETRIES, process.argv.slice(2)]))");
	return file;
}

const READ_ARGS = ["--json", "--workflow-mode", "disabled", "--mode", "plan", `--disallowed-tools=${READ_REMOVED_TOOLS.join(",")}`];
const WRITE_ARGS = ["--json", "--workflow-mode", "disabled", "--mode", "edit", "--disallowed-tools=AskUserQuestion,EnterPlanMode,ExitPlanMode"];

for (const [name, overrides, expected] of [
	["read-only default", {}, [...READ_ARGS, "--prompt=Say OK."]],
	["write", { access: "write" }, [...WRITE_ARGS, "--prompt=Say OK."]],
	["resume keeps the read arguments", { resume: "sess_1" }, [...READ_ARGS, "--resume", "sess_1", "--prompt=Say OK."]],
	["a prompt that starts with a dash is not an option", { prompt: "--mode yolo" }, [...READ_ARGS, "--prompt=--mode yolo"]],
	["a prompt that starts with a slash is not a command", { prompt: "/logout" }, [...READ_ARGS, "--prompt=Task: /logout"]],
]) {
	test(`zcode buildInvocation: ${name}`, () => {
		const invocation = build(overrides);
		assert.deepEqual(invocation.args, expected);
		assert.equal(invocation.stdin, null);
	});
}

test("zcode: no access mode passes a mode that skips the approvals", () => {
	for (const access of ["read", "write"]) {
		const { args } = build({ access });
		assert.ok(["plan", "edit"].includes(args[args.indexOf("--mode") + 1]));
		assert.ok(!args.some((arg) => /yolo|guarded/.test(arg)));
	}
	assert.throws(() => build({ access: "full" }), { code: "usage" });
});

test("zcode: a read run has no tool that writes, runs a command, or starts another agent", () => {
	for (const tool of ["Bash", "Write", "Edit", "ApplyPatch", "Agent", "Task", "CreateSession", "SendToSession", "WebFetch", "ExitPlanMode", "mcp__node_repl__js"]) {
		assert.ok(READ_REMOVED_TOOLS.includes(tool), tool);
	}
	for (const tool of ["Read", "Glob", "Grep"]) assert.ok(!READ_REMOVED_TOOLS.includes(tool), tool);
});

test("zcode: a model, and a prompt that is too long, are refused before the start", () => {
	assert.throws(() => build({ model: "glm-5.3" }), { code: "usage", message: /no option for the model/ });
	assert.throws(() => build({ prompt: "x".repeat(MAX_PROMPT_CHARS + 1) }), { code: "prompt-too-long" });
	assert.ok(build({ prompt: "x".repeat(MAX_PROMPT_CHARS) }));
});

test("zcode: a schema, an effort and a cost cap are usage errors, and nothing starts", async () => {
	const exec = async () => assert.fail("nothing may start");
	for (const extra of [{ schema: { path: "/s.json", text: "{}" } }, { effort: "high" }, { maxCostUsd: 1 }]) {
		const envelope = await dispatch(request(extra), { env: {}, exec });
		assert.equal(envelope.error.code, "usage", JSON.stringify(extra));
	}
});

test("zcode parseOutput: HTTP 401 and 429 give the right code, without the dump of the request", () => {
	for (const [name, code] of [["real-http-401.stderr.txt", "not-authenticated"], ["real-http-429.stderr.txt", "usage-limit"]]) {
		const parsed = zcode.parseOutput(makeResult({ code: 1, stderr: fixture("zcode", name) }), makeCtx());
		assert.equal(parsed.ok, false);
		assert.equal(parsed.error.code, code);
		assert.doesNotMatch(parsed.error.message, /device_id|zcode\.cjs/);
	}
});

test("zcode real output: a read run, and the write run that resumed its session", () => {
	const read = zcode.parseOutput(makeResult({ stdout: fixture("zcode", "real-ok-read.stdout.json") }), makeCtx());
	assert.equal(read.ok, true);
	assert.match(read.text, /ZR-1/);
	assert.match(read.text, /No such tool available: Write/);
	assert.deepEqual(read.usage, { input_tokens: 34925, output_tokens: 1312, cache_read_tokens: 19200, cache_write_tokens: 0, reasoning_tokens: 0, total_tokens: 36237 });
	const write = zcode.parseOutput(makeResult({ stdout: fixture("zcode", "real-resume-write.stdout.json") }), makeCtx());
	assert.equal(write.text, "DONE");
	assert.equal(write.session_id, read.session_id);
});

test("zcode parseOutput: other failures", () => {
	const parse = (result) => zcode.parseOutput(makeResult(result), makeCtx());
	assert.equal(parse({ code: 1, stderr: "Error: Select a model before sending a message (traceId: x)" }).error.code, "not-authenticated");
	const lost = parse({ code: 1, stderr: "Error: Session not found: sess_1 (traceId: x)" });
	assert.equal(lost.error.code, "target-error");
	assert.match(lost.error.message, /Session not found/);
	assert.equal(parse({ stdout: "" }).error.code, "bad-output");
	assert.equal(parse({ stdout: '{"sessionId":"sess_1","response":""}' }).error.code, "bad-output");
});

test("launchZcode: a script starts with this Node program, another file starts as it is", () => {
	const plain = launchZcode("/opt/zcode");
	assert.deepEqual(plain, { command: "/opt/zcode", prefixArgs: [] });
	const script = launchZcode("/opt/zcode.cjs");
	assert.equal(script.command, process.execPath);
	assert.equal(script.prefixArgs.at(-1), "/opt/zcode.cjs");
});

test("launchZcode: the program sees the provider list and the retry limit, and a value of the user stays", () => {
	const box = sandbox();
	try {
		const file = fakeApp(box.dir);
		const { command, prefixArgs } = launchZcode(file);
		const env = { ...process.env };
		delete env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE;
		delete env.ZCODE_MODEL_RETRY_MAX_RETRIES;
		const run = (extra) => JSON.parse(execFileSync(command, [...prefixArgs, "--json"], { env: { ...env, ...extra }, encoding: "utf8" }));
		const config = join(box.dir, "Programs", "ZCode", "resources", "config", "provider", "zcode-builtin.json");
		assert.deepEqual(run({}), [config, "3", ["--json"]]);
		assert.deepEqual(run({ ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: "mine", ZCODE_MODEL_RETRY_MAX_RETRIES: "9" }), ["mine", "9", ["--json"]]);
	} finally {
		box.remove();
	}
});

test("resolveZcode finds the copy in the desktop app", { skip: !isWindows && "only the Windows folder is known" }, () => {
	const box = sandbox();
	try {
		assert.equal(resolveZcode({ LOCALAPPDATA: box.dir }), undefined);
		const file = fakeApp(box.dir);
		const found = resolveZcode({ LOCALAPPDATA: box.dir });
		assert.equal(found.command, process.execPath);
		assert.equal(found.prefixArgs.at(-1), file);
		assert.equal(found.via, "zcode-desktop");
	} finally {
		box.remove();
	}
});

test("HARNESS_DISPATCH_ZCODE_PATH names the script, and it wins over the search", async () => {
	const box = sandbox();
	try {
		const file = fakeApp(box.dir);
		const found = await diagnose(zcode, { LOCALAPPDATA: join(box.dir, "none"), HARNESS_DISPATCH_ZCODE_PATH: file });
		assert.equal(found.state, "ok");
		assert.equal(found.via, "env");
		assert.equal(found.command, process.execPath);
		assert.equal(found.prefixArgs.at(-1), file);
		const missing = await diagnose(zcode, { HARNESS_DISPATCH_ZCODE_PATH: join(box.dir, "no.cjs") });
		assert.equal(missing.state, "not-installed");
	} finally {
		box.remove();
	}
});
