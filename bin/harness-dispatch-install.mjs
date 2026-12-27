#!/usr/bin/env node
// harness-dispatch-install: the installer of the skill, as a command of the package.
//
// Why: `npx` can run a command of a package from GitHub, so a person needs no
// clone. The flags are those of scripts/install-skill.mjs. The default is a
// dry run.
import { main } from "../scripts/install-skill.mjs";

process.exitCode = main(process.argv.slice(2), { command: "harness-dispatch-install" });
