// One version number in three places. This test finds a mismatch before a
// release. Each message names the file to change.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VERSION } from "../src/dispatch/envelope.mjs";

const root = join(import.meta.dirname, "..");
const packageVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

test("package.json and src/dispatch/envelope.mjs have the same version", () => {
	assert.equal(
		VERSION,
		packageVersion,
		`Change the VERSION constant in src/dispatch/envelope.mjs (${VERSION}) or "version" in package.json (${packageVersion}) so that they are equal. Then run npm run build:dist.`,
	);
});

test("the skill bundle prints the version of package.json", () => {
	const result = spawnSync(process.execPath, [join(root, "skill", "harness-dispatch", "scripts", "hd.mjs"), "--version"], {
		encoding: "utf8",
		timeout: 60_000,
	});
	assert.equal(result.status, 0, result.stderr);
	assert.equal(
		result.stdout.trim(),
		packageVersion,
		`The bundle skill/harness-dispatch/scripts/hd.mjs prints ${result.stdout.trim()}, but package.json has ${packageVersion}. Run npm run build:dist to rebuild the bundle.`,
	);
});
