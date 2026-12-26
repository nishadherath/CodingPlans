// Tests for scripts/ensure-lf.mjs, the hook that changes CRLF to LF after an edit.
// The tests start the script as a child process, as the hook does, in a scratch folder.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "scripts", "ensure-lf.mjs");

/** Run the script with `stdin` and return its result. */
function run(stdin) {
	return spawnSync(process.execPath, [script], { input: stdin, encoding: "utf8" });
}

/** A file inside the real project folder, removed after the test. */
const scratch = join(root, "test", ".ensure-lf-scratch");
mkdirSync(scratch, { recursive: true });
const outside = mkdtempSync(join(tmpdir(), "ensure-lf-"));

test.after(() => {
	rmSync(scratch, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

const hook = (path, key = "file_path") => JSON.stringify({ tool_name: "Write", tool_input: { [key]: path } });

test("converts CRLF to LF in a project file", () => {
	const file = join(scratch, "crlf.txt");
	writeFileSync(file, "a\r\nb\r\nc\r\n");
	const r = run(hook(file));
	assert.equal(r.status, 0);
	assert.equal(readFileSync(file, "utf8"), "a\nb\nc\n");
});

test("accepts notebook_path", () => {
	const file = join(scratch, "nb.txt");
	writeFileSync(file, "a\r\nb\r\n");
	assert.equal(run(hook(file, "notebook_path")).status, 0);
	assert.equal(readFileSync(file, "utf8"), "a\nb\n");
});

test("leaves an LF file as it is", () => {
	const file = join(scratch, "lf.txt");
	writeFileSync(file, "a\nb\n");
	assert.equal(run(hook(file)).status, 0);
	assert.equal(readFileSync(file, "utf8"), "a\nb\n");
});

test("skips a binary file", () => {
	const file = join(scratch, "bin.dat");
	const bytes = Buffer.from([0x41, 0x0d, 0x0a, 0x00, 0x42]);
	writeFileSync(file, bytes);
	assert.equal(run(hook(file)).status, 0);
	assert.deepEqual(readFileSync(file), bytes);
});

test("skips a file outside the project", () => {
	const file = join(outside, "out.txt");
	writeFileSync(file, "a\r\n");
	const r = run(hook(file));
	assert.equal(r.status, 0);
	assert.equal(readFileSync(file, "utf8"), "a\r\n");
});

test("exits 0 on bad JSON, empty input and a missing path", () => {
	for (const input of ["{not json", "", "{}", JSON.stringify({ tool_input: {} }), hook(join(scratch, "nope.txt"))]) {
		const r = run(input);
		assert.equal(r.status, 0, input);
	}
});

test("isInside skips .git in any letter case, and keeps a file name that starts with two dots", async () => {
	const { isInside } = await import("../scripts/ensure-lf.mjs");
	const base = resolve(root, "x");
	assert.equal(isInside(base, join(base, ".git", "config")), false);
	assert.equal(isInside(base, join(base, ".GIT", "config")), false);
	assert.equal(isInside(base, join(base, "..x.txt")), true);
	assert.equal(isInside(base, resolve(base, "..", "y.txt")), false);
});
