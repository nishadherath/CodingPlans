# Development

This document is for a person who changes the code: the layout, the tests, the bundles, and how to add a target.
Back to the [README](../README.md). The specification is [the contract](design/harness-dispatch-contract.md). The records of the project are in [docs/README.md](README.md).

Rules: Node 22 or later, ESM, no runtime dependency. Do not add one without a decision from the operator.

## Layout

```
skill/harness-dispatch/SKILL.md          instructions for the calling agent (hand-written)
skill/harness-dispatch/scripts/hd.mjs    generated bundle. Do not edit.
src/dispatch/cli.mjs                     argument parser, main(argv, io)
src/dispatch/index.mjs                   dispatch, listTargets, doctor, listModels
src/dispatch/request.mjs                 validation and defaults
src/dispatch/envelope.mjs                the result envelope, VERSION, exit codes
src/dispatch/guard.mjs                   the depth guard and the limited environment
src/dispatch/proved.mjs                  the proved version of each target
src/dispatch/resolve.mjs                 find the program of a target, choose by version
src/dispatch/parse.mjs                   shared output helpers (denied actions, usage limit, redaction)
src/dispatch/harnesses/                  one adapter for each target, and the registry (index.mjs)
src/dispatch/logs.mjs                    the log folder of the user, and its cleanup
src/dispatch/usage.mjs                   the use record and `hd usage`
src/util/exec.mjs                        start a process, time limit, stop the process tree
src/util/watchdog.mjs                    stop the target when hd is killed hard
src/util/windows-tree.mjs                stop a process tree on Windows with process snapshots, list the native children of a Node target
.github/workflows/test.yml               the unit tests on Linux, macOS and Windows
src/detect/cli.mjs                       find a program on PATH
bin/harness-dispatch.mjs                 entry point of `hd` in this repository and of the package
bin/harness-dispatch-install.mjs         entry point of the installer for `npx`
scripts/install-skill.mjs                the installer
scripts/build-dist.mjs                   the bundler
scripts/prove.mjs                        repeats the live proofs. Off by default.
scripts/ensure-lf.mjs                    a hook for agent sessions: CRLF to LF after an edit
test/                                    tests and fixtures
docs/                                    documents and project records
```

## Commands

```powershell
npm test                # unit tests. Free. No model call.
npm run check:bundles   # fails when a committed bundle differs from its source
npm run build:dist      # rebuild the skill bundle
npm run hd -- list      # run hd from this repository
```

Change `src/`, then run `npm run build:dist`, then run the tests. The bundle `hd.mjs` is committed. The skill ships it, so a stale bundle ships old code.
The files use LF line endings (`.gitattributes`). The bundle must be byte-reproducible.

## The package

The package is `private`: it is not on the npm registry. People install it from a release tag, with `npx` and a `github:` address ([install](install.md)), so what a tag holds is what they get.
`files` in `package.json` lists what npm packs. After a change of it, run `npm pack --dry-run` and read the list.
The release tag in [README.md](../README.md) and [install.md](install.md) is written by hand. Change it with each release.

## Tests

- `test/dispatch/*.test.mjs` test the skill and the installer. `test/detect.test.mjs` tests the `PATH` search, and `test/ensure-lf.test.mjs` tests the hook.
- **No test calls a model.** No test writes to the real home folder or to a real `PATH` folder. The installer tests use `--home` with a temporary folder.
- `node scripts/prove.mjs` shows the plan of the live proofs for the dispatch skill. With `--live --to <id>` it makes the runs. They use plan quota, so the operator approves each use. After a PASS, copy the printed line into `src/dispatch/proved.mjs`. See [CONTRIBUTING.md](../CONTRIBUTING.md#live-runs).
- `test/docs.test.mjs` checks that each relative link in the user documents points to an existing file, and that `README.md` reaches each document.

### Fixtures

The fixtures are in `test/fixtures/<harness>/`. They are the output of a target.

- `real-*`: captured from a real run on 2026-11-20. A tool call line with private desktop state was removed from `codex/real-schema-trimmed.stdout.jsonl`.
- `synthetic-*`: written by hand. Use them for a shape that no real capture has, or when a test asserts exact values. Keep the `synthetic-` prefix, so that a reader knows.

Prefer a real fixture. A parser written from memory of the output format was wrong more than once.

## Add a target

A target is one adapter file and one line in the registry.

1. Read the `--help` of the target CLI. Do not write flags from memory.
2. Add `src/dispatch/harnesses/<id>.mjs`. It exports one object:

   ```js
   export default {
     id, name, cli,
     capabilities: { resume, schema, models, efforts },
     resolve(env),                 // { command, prefixArgs } with an absolute path, or undefined
     candidates(env),              // optional: all copies. The highest version wins.
     prepare(request, { command, prefixArgs, exec }),  // optional, async: a call that uses no model
     buildInvocation(request, ctx),  // { args, stdin, tempFiles }. Pure.
     parseOutput(result, ctx),       // { ok, text, session_id, usage, structured, cost_usd, model, denied_actions, error }. Pure.
     authCheck: { args, parse },   // optional
     listModels: { args, parse },  // optional
   };
   ```

3. Add the adapter to `HARNESSES` in `src/dispatch/harnesses/index.mjs`.
4. Map `read` and `write` access. Prove read access by a live run with a forced prompt before you claim it. See [safety](safety.md) for how earlier mappings failed. Use `scripts/prove.mjs` for the file writes. Then add the line to `proved.mjs`, and the lowest-cost model to `PROOF_MODELS` in the script.
5. Add tests: a table of requests with the exact argument arrays, `parseOutput` with fixtures, and a `dispatch` test with an injected `exec`.
6. In `scripts/install-skill.mjs`, add the id to `TARGETS` only if the harness reads a skill folder that no target has. If the harness reads a folder that a target has (for example `~/.agents/skills`), add the id to `ALIASES`.
7. Update `skill/harness-dispatch/SKILL.md`, the documents here, and the contract. Run `npm run build:dist` and `npm test`.

`buildInvocation` and `parseOutput` stay pure so that tests can call them with tables and fixtures. The safety rules (no shell, no bypass flag, depth guard, tree kill) are in section 8 of the contract.

## The legacy tool

The Cline provider tool is not on `main`. It is on the branch `legacy-cline-providers` ([details](legacy-cline-providers.md)).
