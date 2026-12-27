// SKILL.md tests: the calling agent copies commands from this file, so each
// command must run as written once the folder placeholder is replaced.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { TARGETS } from "../../scripts/install-skill.mjs";
import { repoRoot } from "./helpers.mjs";

const skill = readFileSync(join(repoRoot, "skill", "harness-dispatch", "SKILL.md"), "utf8");
const SCRIPT = 'node "<folder of this file>/scripts/hd.mjs"';

test("SKILL.md has at most 120 lines (contract section 9)", () => {
	assert.ok(skill.trimEnd().split(/\r?\n/).length <= 120);
});

// F4, F6: the caller must plan for the limit of its shell tool, and the depth guard is not a promise.
test("SKILL.md tells the caller about the shell time limit, --out and the depth guard", () => {
	assert.match(skill, /Your shell tool stops a command at its own limit/);
	assert.match(skill, /--timeout 500/);
	assert.match(skill, /--out <file>/);
	// What survives a stop of `hd` (docs/safety.md): the text must not promise more.
	assert.match(skill, /the target stops too, the work is lost/);
	assert.match(skill, /After a hard kill, a second process of `hd` stops the target/);
	assert.match(skill, /On Windows, some helpers of a Codex from npm can keep running/);
	assert.match(skill, /stops an accidental dispatch loop/);
	assert.match(skill, /Do not change it\./);
	assert.doesNotMatch(skill, /cannot dispatch again/);
});

// H2: the examples said `node hd.mjs ...`, which fails outside the scripts folder.
test("each node command in SKILL.md names the full script path", () => {
	const commands = skill.split(/\r?\n/).filter((line) => /^\s*node\s/.test(line));
	assert.ok(commands.length >= 5, "the examples are present");
	for (const line of commands) assert.ok(line.trim().startsWith(SCRIPT), line);
});

// H2: a harness that does not tell the agent the skill folder still needs a way to find hd.mjs.
test("SKILL.md names each install folder of the installer as a fallback", () => {
	for (const target of TARGETS.filter((t) => !t.unsupported)) {
		assert.ok(skill.includes(`~/${target.skills.join("/")}`), target.id);
	}
});
