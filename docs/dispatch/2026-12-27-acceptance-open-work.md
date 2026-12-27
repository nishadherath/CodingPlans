# Acceptance: the open work of STATUS.md (release 0.6.0)

**State: first findings. This report is not complete.** The verdict and the table of requirements come with the full report.

Reviewer: `claude-fable-5-2`, effort `xhigh`, 2026-12-27, piece A of [the plan](2026-12-27-open-work.plan.json).
Range: `git diff v0.5.0..claude/open-work` (commit `cdb1df8`).
Method: I read the diff and the sources that it touches. I tested a claim with a command, a fake target or a small program of my own. Each finding says "confirmed" (I saw it happen) or "by reading" (an exact code path). I made no live model run.

## Oracle

| System | Command | Result |
|---|---|---|
| Windows 11, Node 26.7.0 | `npm run test:quiet` | exit code 0 |
| Windows 11 | `npm run check:bundles` | exit code 0, "bundles are current" |
| Kali Linux (WSL2), Node 22.23.0 | all test files, from `git archive HEAD` | 372 tests: 339 pass, 0 fail, 33 skipped |

## First findings

| Id | Severity | Place | What happens | Evidence | Smallest correction |
|---|---|---|---|---|---|
| F1 | medium | `src/util/watchdog.mjs:55-66`, `:107`; `src/util/windows-tree.mjs:115-129` | Windows, Node target. The watchdog tests a listed native child with `process.kill(id, 0)`. That call knows only the process id. When the child ends and another program gets its id before the next look, the watchdog takes that program for the child, for as long as it lives. After it ends, a hard kill of `hd` at any later time stops each child that it started. | **Confirmed**, with a stand-in for the id reuse. A program of mine had the id that the list named, with another start time. It started a child and ended. Then I killed the driver hard. The watchdog stopped the child. In the control run the program still lived, and its child was spared. Scripts: `w1.mjs`, `w1-driver.mjs`, `w1-user.mjs` in the scratch folder. | The list program keeps its handles until the watchdog ends. Windows does not give an id to a new program while a handle is open. Or, as text only: correct limit 9 of the record and put it in `docs/safety.md`. |
| F2 | medium | `docs/safety.md:58`, `skill/harness-dispatch/SKILL.md:58`, `README.md` (Known limits) | ZCode loads the first `.env` file that it finds in the working folder **or in a folder above it**, up to the root of the drive. The documents say "of the working folder". The variables decide which programs ZCode starts for its search tools (`ZCODE_RG_BINARY`, `ZCODE_UGREP_BINARY`, `ZCODE_BFS_BINARY`, `ZCODE_EMBEDDED_SEARCH_COMMAND`), and they reach each MCP server that ZCode starts. So a read run in a folder that has such a file above it can start a program. | **By reading** the program file of ZCode 0.18.4: `findDotenv` walks from the working folder to the root, and `resolveDefaultEmbeddedSearchBackend` reads the three names from the environment. I did not run ZCode. | Say in the three documents: "the first `.env` file in the working folder or above it", and that such a file can name programs that ZCode starts. |
| F3 | low | `src/dispatch/cli.mjs:97` | `hd run --env base NAME=value` (a space in the place of the comma) gives `Unexpected argument "NAME=value"` on stderr and in the envelope. `guard.mjs:89` promises that an error never repeats such an item. | **Confirmed**: `node bin/harness-dispatch.mjs run --to claude --prompt x --env base MY_TOKEN=hunter2-value` printed the value two times. | Do not repeat an unexpected argument that holds `=`. |
| F4 | low | `docs/legacy-cline-providers.md:16`, `README.md:195`, `CHANGELOG.md:10` | The documents send a reader to the branch `legacy-cline-providers`. The branch is complete (it is `37bf48c`, the commit of `main` before the change). It is only local. | **Confirmed**: `git ls-remote --heads origin` shows `main` and `claude/open-work-mac` only. | Push the branch with the release. Do not delete it with the unused branches. |
