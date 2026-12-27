// Unit tests for the PATH search (src/detect/cli.mjs).
//
// No test starts a program. The question is "does this file count as
// spawnable", and the suffix table and the PATH walk decide that alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { findAllOnPath, findSpawnableOnPath } from "../src/detect/cli.mjs";

const isWindows = process.platform === "win32";

function tmp() {
	return mkdtempSync(join(tmpdir(), "hd-path-test-"));
}

test("only real executables count as spawnable", () => {
	const dir = tmp();
	try {
		if (isWindows) {
			// The exact failure mode: an npm-style shim pair.
			writeFileSync(join(dir, "codex"), "shim");
			writeFileSync(join(dir, "codex.cmd"), "@echo shim");
			const env = { PATH: dir };
			const all = findAllOnPath("codex", env);
			assert.ok(all.length >= 2, "both shims should be seen as present");
			assert.ok(all.every((e) => !e.spawnable), "no shim may count as spawnable");
			assert.equal(findSpawnableOnPath("codex", env), undefined);
		} else {
			writeFileSync(join(dir, "tool"), "#!/bin/sh\n", { mode: 0o755 });
			assert.ok(findSpawnableOnPath("tool", { PATH: dir }));
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a real executable on PATH is spawnable", () => {
	const dir = tmp();
	try {
		const name = isWindows ? "codex.exe" : "codex";
		const file = join(dir, name);
		writeFileSync(file, "binary", isWindows ? undefined : { mode: 0o755 });
		const env = { PATH: dir };
		assert.equal(findSpawnableOnPath("codex", env), file);
		assert.ok(findAllOnPath("codex", env).some((e) => e.spawnable));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("PATH order is respected", () => {
	const a = tmp();
	const b = tmp();
	try {
		const name = isWindows ? "tool.exe" : "tool";
		writeFileSync(join(a, name), "a", isWindows ? undefined : { mode: 0o755 });
		writeFileSync(join(b, name), "b", isWindows ? undefined : { mode: 0o755 });
		assert.equal(findSpawnableOnPath("tool", { PATH: [a, b].join(delimiter) }), join(a, name));
		assert.equal(findSpawnableOnPath("tool", { PATH: [b, a].join(delimiter) }), join(b, name));
	} finally {
		rmSync(a, { recursive: true, force: true });
		rmSync(b, { recursive: true, force: true });
	}
});
