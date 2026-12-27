// Installer tests. Every test passes --home with a temporary folder. No test
// writes to the real home folder.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ALIASES, MARKER, TARGETS, installCommand, parseArgs, plan } from "../../scripts/install-skill.mjs";
import { repoRoot } from "./helpers.mjs";

const script = join(repoRoot, "scripts", "install-skill.mjs");

function tempHome() {
	return mkdtempSync(join(tmpdir(), "hd-install-test-"));
}

function install(args) {
	return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 60_000 });
}

/** A recursive listing of a folder, to prove that a dry run changed nothing. */
function listing(dir) {
	return readdirSync(dir, { recursive: true }).sort();
}

test("the folder table matches the contract", () => {
	const byId = Object.fromEntries(TARGETS.map((t) => [t.id, t.skills?.join("/")]));
	assert.deepEqual(byId, {
		claude: ".claude/skills",
		codex: ".codex/skills",
		antigravity: ".gemini/config/skills",
		agents: ".agents/skills",
	});
	assert.deepEqual(ALIASES, { zcode: "agents", opencode: "agents", cline: "agents", deepseek: "agents" });
});

test("the default plan has at most four steps and no old own folder", () => {
	const home = tempHome();
	try {
		for (const dir of [".claude", ".codex", ".gemini", ".agents", ".zcode", ".config/opencode"]) mkdirSync(join(home, dir), { recursive: true });
		const steps = plan({ home, targets: [], uninstall: false });
		assert.deepEqual(steps.map((s) => s.id), ["claude", "codex", "antigravity", "agents"]);
		assert.ok(steps.every((s) => s.action === "copy"));
		assert.ok(steps.every((s) => !/\.zcode|opencode/.test(s.dest)), "no step for the own folder of ZCode or OpenCode");

		const result = install(["--home", home]);
		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout.split("\n").filter((l) => /would copy/.test(l)).length, 4);
		assert.doesNotMatch(result.stdout, /\.zcode|\.config[/\\]opencode/);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("each harness id of the shared folder resolves to the target agents", () => {
	const home = tempHome();
	try {
		for (const id of ["zcode", "opencode", "cline", "deepseek", "agents"]) {
			const steps = plan({ home, targets: [id], uninstall: false });
			assert.equal(steps.length, 1, id);
			assert.equal(steps[0].id, "agents", id);
			assert.equal(steps[0].dest, join(home, ".agents", "skills", "harness-dispatch"), id);
			assert.equal(steps[0].action, "copy", id);
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("ids that share a folder give one step, and the plan names the harnesses", () => {
	const home = tempHome();
	try {
		const result = install(["--home", home, "--target", "cline", "--target", "zcode", "--target", "deepseek"]);
		assert.equal(result.status, 0, result.stderr);
		const lines = result.stdout.split("\n").filter((l) => /would copy/.test(l));
		assert.equal(lines.length, 1);
		assert.match(lines[0], /\.agents/);
		assert.match(lines[0], /ZCode, OpenCode, Cline, DeepSeek Harness/);
		assert.doesNotMatch(result.stdout, /not supported|unsupported/i);

		const mixed = plan({ home, targets: ["cline", "claude", "agents", "opencode"], uninstall: false });
		assert.deepEqual(mixed.map((s) => s.id), ["claude", "agents"], "one step for each folder, in table order");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("dry run prints the plan and changes nothing", () => {
	const home = tempHome();
	try {
		mkdirSync(join(home, ".claude"));
		const before = listing(home);
		const result = install(["--home", home, "--target", "claude", "--target", "codex"]);
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /Dry run/);
		assert.match(result.stdout, /would copy\s+claude/);
		assert.match(result.stdout, /would copy\s+codex/);
		assert.match(result.stdout, /No file was changed/);
		assert.deepEqual(listing(home), before);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("--apply copies the skill and writes the marker", () => {
	const home = tempHome();
	try {
		const result = install(["--home", home, "--target", "claude", "--apply"]);
		assert.equal(result.status, 0, result.stderr);
		const dest = join(home, ".claude", "skills", "harness-dispatch");
		assert.equal(existsSync(join(dest, "SKILL.md")), true);
		assert.equal(readFileSync(join(dest, "scripts", "hd.mjs"), "utf8"), readFileSync(join(repoRoot, "skill", "harness-dispatch", "scripts", "hd.mjs"), "utf8"));
		assert.equal(JSON.parse(readFileSync(join(dest, MARKER), "utf8")).skill, "harness-dispatch");

		// A second run replaces the earlier install.
		const again = install(["--home", home, "--target", "claude", "--apply"]);
		assert.equal(again.status, 0, again.stderr);
		assert.match(again.stdout, /replaced/);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("a folder that the installer did not make is never replaced or removed", () => {
	const home = tempHome();
	try {
		const dest = join(home, ".codex", "skills", "harness-dispatch");
		mkdirSync(dest, { recursive: true });
		writeFileSync(join(dest, "mine.txt"), "operator file");

		const copy = install(["--home", home, "--target", "codex", "--apply"]);
		assert.equal(copy.status, 1, "a refused step is exit code 1");
		assert.match(copy.stdout, /did not make it/);
		assert.equal(readFileSync(join(dest, "mine.txt"), "utf8"), "operator file");
		assert.equal(existsSync(join(dest, "SKILL.md")), false);

		const remove = install(["--home", home, "--target", "codex", "--uninstall", "--apply"]);
		assert.equal(remove.status, 1);
		assert.equal(existsSync(join(dest, "mine.txt")), true);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("--uninstall removes an install that the installer made, also through a harness id", () => {
	const home = tempHome();
	try {
		install(["--home", home, "--target", "cline", "--apply"]);
		const dest = join(home, ".agents", "skills", "harness-dispatch");
		assert.equal(existsSync(dest), true);

		const dry = install(["--home", home, "--target", "zcode", "--uninstall"]);
		assert.match(dry.stdout, /would remove/);
		assert.equal(existsSync(dest), true, "a dry run removes nothing");

		const real = install(["--home", home, "--target", "opencode", "--uninstall", "--apply"]);
		assert.equal(real.status, 0, real.stderr);
		assert.equal(existsSync(dest), false);
		assert.equal(existsSync(join(home, ".agents", "skills")), true, "the parent folder stays");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("without --target, only harnesses whose home folder exists are used", () => {
	const home = tempHome();
	try {
		mkdirSync(join(home, ".claude"));
		mkdirSync(join(home, ".gemini"));
		const steps = plan({ home, targets: [], uninstall: false });
		const byId = Object.fromEntries(steps.map((s) => [s.id, s.action]));
		assert.equal(byId.claude, "copy");
		assert.equal(byId.antigravity, "copy");
		assert.equal(byId.codex, "skip");
		assert.equal(byId.agents, "skip");
		assert.deepEqual(Object.keys(byId), ["claude", "codex", "antigravity", "agents"]);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("a skipped folder names the command that installs there, and the command works", () => {
	const home = tempHome();
	try {
		mkdirSync(join(home, ".claude"));
		for (const extra of [[], ["--apply"]]) {
			const result = install(["--home", home, ...extra]);
			assert.equal(result.status, 0, result.stderr);
			for (const id of ["codex", "antigravity", "agents"]) {
				const line = result.stdout.split("\n").find((l) => l.includes("skip") && l.includes(` ${id} `)) ?? "";
				// `--home` is part of the command: without it the command would write to the real home folder.
				assert.ok(line.endsWith(`To install there: node scripts/install-skill.mjs --target ${id} --apply --home "${home}"`), `${id}: ${line}`);
			}
		}
		assert.equal(existsSync(join(home, ".agents")), false, "the skip stays a skip");

		// The flags of the printed command do what the line says.
		const line = install(["--home", home]).stdout.split("\n").find((l) => l.includes(" agents ")) ?? "";
		const flags = line.split("install-skill.mjs ")[1].split(" --home ")[0].split(" ");
		assert.equal(install([...flags, "--home", home]).status, 0);
		assert.equal(existsSync(join(home, ".agents", "skills", "harness-dispatch", "SKILL.md")), true);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the install command repeats --home only when the run had it; --uninstall names no command", () => {
	// The text is tested as a function: a test never runs the installer without --home.
	assert.equal(installCommand("agents", undefined), "node scripts/install-skill.mjs --target agents --apply");
	const root = process.cwd();
	try {
		process.chdir("docs");
		assert.equal(installCommand("agents", undefined), "node ../scripts/install-skill.mjs --target agents --apply", "the path is right for the folder of the caller");
	} finally {
		process.chdir(root);
	}
	const home = tempHome();
	try {
		assert.equal(installCommand("codex", home), `node scripts/install-skill.mjs --target codex --apply --home "${home}"`);
		assert.doesNotMatch(install(["--home", home, "--uninstall"]).stdout, /To install there/);
		assert.deepEqual(listing(home), []);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("cline is supported: it installs the shared folder", () => {
	const home = tempHome();
	try {
		const result = install(["--home", home, "--target", "cline", "--apply"]);
		assert.equal(result.status, 0, result.stderr);
		assert.doesNotMatch(result.stdout, /not supported|unsupported/i);
		assert.equal(existsSync(join(home, ".agents", "skills", "harness-dispatch", "SKILL.md")), true);
		assert.deepEqual(listing(home).filter((p) => /zcode|opencode|\.cline/.test(p)), [], "no own folder of another harness");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("bad arguments give exit code 2", () => {
	assert.equal(install(["--target", "nope"]).status, 2);
	assert.match(install(["--target", "nope"]).stderr, /Unknown target "nope".*deepseek/);
	assert.equal(install(["--wat"]).status, 2);
	assert.equal(install(["--home"]).status, 2);
	assert.ok(parseArgs(["--target", "claude", "--target", "codex"]).options.targets.length === 2, "--target can be repeated");
});

// ------------------------------------------------------------ package command
// `npx` starts bin/harness-dispatch-install.mjs. It runs the same installer.

const command = join(repoRoot, "bin", "harness-dispatch-install.mjs");

function installByCommand(args) {
	return spawnSync(process.execPath, [command, ...args], { encoding: "utf8", timeout: 60_000 });
}

test("the package command installs, with the same safe default", () => {
	const home = tempHome();
	try {
		mkdirSync(join(home, ".claude"));
		const dry = installByCommand(["--home", home]);
		assert.equal(dry.status, 0, dry.stderr);
		assert.match(dry.stdout, /would copy\s+claude/);
		assert.deepEqual(listing(home), [".claude"], "the default changes nothing");
		// No script path: the person who ran `npx` has none.
		assert.match(dry.stdout, /To install there, run the same command again with: --target codex --apply$/m);
		assert.doesNotMatch(dry.stdout, /install-skill/);

		const real = installByCommand(["--home", home, "--apply"]);
		assert.equal(real.status, 0, real.stderr);
		assert.equal(existsSync(join(home, ".claude", "skills", "harness-dispatch", "scripts", "hd.mjs")), true);
		assert.match(installByCommand(["--help"]).stdout, /^ {2}harness-dispatch-install --check/m);
		assert.equal(installByCommand(["--wat"]).status, 2, "the exit code reaches the caller");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("package.json names commands that exist, and packs the files that they need", () => {
	const manifest = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
	assert.deepEqual(Object.keys(manifest.bin), ["harness-dispatch", "harness-dispatch-install"]);
	for (const file of Object.values(manifest.bin)) assert.equal(existsSync(join(repoRoot, file)), true, file);
	for (const entry of manifest.files) assert.equal(existsSync(join(repoRoot, entry)), true, `${entry} is in "files" and does not exist`);
	for (const entry of ["bin", "src", "skill", "scripts/install-skill.mjs"]) assert.ok(manifest.files.includes(entry), entry);
});

test("the script runs when its folder is reached through a link", (t) => {
	const home = tempHome();
	try {
		// A copy, so that no link of this test points into the repository.
		const clone = join(home, "clone");
		cpSync(join(repoRoot, "scripts", "install-skill.mjs"), join(clone, "scripts", "install-skill.mjs"));
		try {
			symlinkSync(clone, join(home, "link"), "junction");
		} catch (error) {
			return t.skip(`the system refused to make a link (${error.code})`);
		}
		const result = spawnSync(process.execPath, [join(home, "link", "scripts", "install-skill.mjs"), "--help"], { encoding: "utf8", timeout: 60_000 });
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /Usage:/);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

// ------------------------------------------------------------------ --check
// --check compares every file of an installed copy with the repository, byte
// for byte. It never writes.

test("--check: current, different, missing and foreign folders, with exit codes", () => {
	const home = tempHome();
	try {
		// claude: made by the installer, then changed by hand.
		assert.equal(install(["--apply", "--target", "claude", "--target", "codex", "--home", home]).status, 0);
		writeFileSync(join(home, ".claude", "skills", "harness-dispatch", "SKILL.md"), "edited\n");
		// agents: a folder without the marker.
		mkdirSync(join(home, ".agents", "skills", "harness-dispatch"), { recursive: true });
		const before = listing(home);

		const result = install(["--check", "--home", home]);
		const lineOf = (id) => result.stdout.split("\n").find((line) => line.startsWith(id)) ?? "";
		assert.match(lineOf("claude"), /different/);
		assert.match(lineOf("codex"), /current/);
		assert.match(lineOf("antigravity"), /missing/);
		assert.match(lineOf("agents"), /not installed by the installer/);
		assert.equal(result.status, 1, "a different copy gives exit code 1");
		assert.deepEqual(listing(home), before, "--check writes nothing");

		// Without the edited copy, nothing is different: exit code 0.
		const ok = install(["--check", "--target", "codex", "--target", "zcode", "--home", home]);
		assert.equal(ok.status, 0);
		assert.match(ok.stdout, /codex\s+current/);
		assert.match(ok.stdout, /agents\s+not installed by the installer/);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("--check: a missing installed script counts as different", () => {
	const home = tempHome();
	try {
		install(["--apply", "--target", "codex", "--home", home]);
		rmSync(join(home, ".codex", "skills", "harness-dispatch", "scripts", "hd.mjs"));
		const result = install(["--check", "--target", "codex", "--home", home]);
		assert.match(result.stdout, /different/);
		assert.equal(result.status, 1);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("--check with --apply or --uninstall is a usage error; --check on an empty home is exit 0", () => {
	const home = tempHome();
	try {
		for (const extra of ["--apply", "--uninstall"]) {
			const result = install(["--check", extra, "--home", home]);
			assert.equal(result.status, 2, extra);
			assert.match(result.stderr, /--check/);
		}
		assert.equal(parseArgs(["--check", "--apply"]).error !== undefined, true);
		assert.equal(install(["--check", "--target", "nope", "--home", home]).status, 2);
		const empty = install(["--check", "--home", home]);
		assert.equal(empty.status, 0);
		assert.equal((empty.stdout.match(/missing/g) ?? []).length, 4);
		assert.deepEqual(listing(home), [], "no folder was made");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("--check: an extra file, at any depth, and a changed file that is not SKILL.md or hd.mjs give different", () => {
	const home = tempHome();
	try {
		install(["--apply", "--target", "codex", "--home", home]);
		const dest = join(home, ".codex", "skills", "harness-dispatch");
		const run = () => install(["--check", "--target", "codex", "--home", home]);
		assert.match(run().stdout, /current/, "a fresh install is current");
		for (const extra of [["evil.mjs"], ["scripts", "evil.mjs"], ["scripts", MARKER], ["new", "deep", "file.txt"]]) {
			const path = join(dest, ...extra);
			mkdirSync(join(path, ".."), { recursive: true });
			writeFileSync(path, "extra\n");
			const result = run();
			assert.match(result.stdout, /different/, extra.join("/"));
			assert.equal(result.status, 1, extra.join("/"));
			rmSync(path);
		}
		assert.match(run().stdout, /current/, "an empty folder is not a file");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("--check: a link inside the copy gives different", (t) => {
	const home = tempHome();
	try {
		install(["--apply", "--target", "codex", "--home", home]);
		const scripts = join(home, ".codex", "skills", "harness-dispatch", "scripts");
		// Equal files behind the link: a check that follows it would say `current`.
		const elsewhere = join(home, "elsewhere");
		mkdirSync(elsewhere);
		writeFileSync(join(elsewhere, "hd.mjs"), readFileSync(join(scripts, "hd.mjs")));
		rmSync(scripts, { recursive: true });
		try {
			symlinkSync(elsewhere, scripts, "junction");
		} catch (error) {
			return t.skip(`the system refused to make a link (${error.code})`);
		}
		const result = install(["--check", "--target", "codex", "--home", home]);
		assert.match(result.stdout, /different/);
		assert.equal(result.status, 1);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
