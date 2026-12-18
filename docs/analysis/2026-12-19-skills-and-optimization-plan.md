# Skills and optimization plan

Back to the [README](../../README.md). Live status: [STATUS.md](../STATUS.md). The product analysis is [2026-12-06-project-analysis.md](2026-12-06-project-analysis.md). This document does not replace it. It adds a second plan: how to work on this project with the best result for the fewest tokens.

| Item | Value |
|---|---|
| Date | 2026-12-19 |
| Base commit | `f2299ba` on `main`, release `0.2.3` |
| Author | Claude Sonnet 5.5 (`claude-sonnet-5-5`), in the role of `AGENTS.md` section 8 |
| Question | Which skills give the best performance with the latest Claude Code and the latest Claude models? What do they do, why do they help, and how does the operator use them best? What is the plan to optimize the project? |
| Sources | The project records. The installed skills of this machine. The model and price facts of the `claude-api` skill and of the `session-dispatch` price table `2026-12-13`. The Claude Code documents at `code.claude.com`, read by a sub-agent on 2026-12-19. |
| Commands | Free commands only. Section 8 lists them. |
| Not done | I ran none of the proposed skills. I made no live dispatch, no install, no push, and no change to source code or settings. I did not check that the installed Claude Code is the newest release. |

Confidence labels:

- **Confirmed**: I ran a command on 2026-12-19 and saw the result.
- **By reading**: a file or record shows it. I did not run it.
- **By the documents**: the Claude Code documents say it. I did not run it.
- **Not verified**: I could not test it without a gate, or the source does not say.

## 1. Summary

**Why this document exists.** The code of this project is small. The sessions that work on it are the largest cost. The measured cost of the project is 85.96 USD. The hub session is 74 percent of it ([STATUS.md](../STATUS.md), "Measured cost"). A skill is only useful here if it lowers that cost or raises the quality of the result.

**What I found.**

1. The model class decides most of the price. On input tokens, Fable 5.2 costs 80 times Haiku 5.5, and Sonnet 5.5 costs 20 times Haiku 5.5 (section 2.1, Confirmed).
2. The size of the context and the number of calls decide the rest. Each call reads the whole context again from the cache. A cache miss writes it again (section 3).
3. A normal `npm test` run puts 14,642 bytes into the context. The `dot` reporter puts 208 bytes into it. The exit code is the same (Confirmed).
4. A cut of the always-loaded files saves almost nothing in money. `AGENTS.md` is about 2,500 tokens. A cached read of it costs about 0.00025 USD for each call on Sonnet 5.5 (estimate, section 3). I do not propose this cut.
5. The project has no `.claude` folder. The gates of `AGENTS.md` section 6.4 depend on the memory of the agent. A permission rule can enforce them (section 6.4).
6. Some work needs no model. A version watch and a conformance run are scripts. A skill or a scheduled agent would pay tokens for work that a script does for free (section 7).
7. The skills that help most are already on this machine. Section 4 names 16 skills and tools to use, and the groups to leave alone.

**What I propose.** Four decisions by the operator (section 6.2). Then a free baseline measurement. Then a small project configuration. Then skill hygiene. Then a model policy for the stages P1 to P5 of the product analysis. Section 6 gives the order and the reasons.

## 2. Facts that decide the plan

### 2.1 Models and prices

Source: `session-dispatch` price table `pricing/2026-12-13.json`. Its Anthropic figures were read on 2026-12-06. The `claude-api` skill (cached 2026-11-03) shows the same input and output prices for these four models (Confirmed). I did not read the live price page today. The table is stale for the calculator after 2026-12-20. Run `node scripts/pricing-pull.mjs` in the skill folder before the next calculator run.

Prices are USD for one million tokens.

| Model | Id | Input | Output | Cache write, 5 min | Cache write, 1 h | Cache read |
|---|---|---|---|---|---|---|
| Haiku 5.5 | `claude-haiku-5-5` | 0.10 | 0.50 | 0.125 | 0.20 | 0.01 |
| Sonnet 5.5 | `claude-sonnet-5-5` | 2 | 10 | 2.50 | 4 | 0.10 |
| Opus 5.5 | `claude-opus-5-5` | 4 | 20 | 5 | 8 | 0.20 |
| Fable 5.2 | `claude-fable-5-2` | 8 | 40 | 10 | 16 | 0.20 |

- Haiku 5.5 costs five times more when the prompt is longer than 100,000 tokens (input 0.50, output 2.50).
- All four models have a context of 1 million tokens.
- Sonnet 5.5 is 4 times cheaper than Fable 5.2 on input and on output. It is 2 times cheaper on cache reads. It is 2 times cheaper than Opus 5.5.
- Haiku 5.5 is 20 times cheaper than Sonnet 5.5 on input and on output, and 10 times cheaper on cache reads.
- Fast mode on Opus 5.5 costs 2 times the standard price for up to 2.5 times the speed (`claude-api` skill). It buys time, not savings.

### 2.2 Prompt cache rules

Source: `claude-api` skill, `shared/prompt-caching.md`. These rules hold for the API. Claude Code uses the same cache.

- The cache is a prefix match. One changed byte invalidates all text after it.
- The minimum prefix is 512 tokens for the four models above. A shorter prefix does not cache. There is no error.
- The default lifetime is 5 minutes. A one-hour lifetime costs 2 times the input price to write.
- A cache read renews the timer. The lifetime counts from the start of the request that reads or writes the entry.
- A read costs 0.05 times the input price on Opus 5.5 and Sonnet 5.5, and 0.025 times on Fable 5.2. A 5-minute write costs 1.25 times.

### 2.3 Claude Code features that matter here

Source: the Claude Code documents, read on 2026-12-19. Confidence: By the documents. The sub-agent that read them says that some pages were cut. Check the live page before you quote a detail.

| Feature | Fact | Use here |
|---|---|---|
| `AGENTS.md` | Claude Code reads it directly since v2.1.277. `@AGENTS.md` in `CLAUDE.md` also works. An import does not cut the context cost. The advice is under 200 lines for each file. | The project has 99 lines in `AGENTS.md`. No change is needed. |
| Auto memory | The first 200 lines or 25 KB of `MEMORY.md` load at the start. Topic files load on demand. | Keep the memory index short. |
| Rules by path | A file in `.claude/rules/` with `paths:` loads only when Claude works on a matching file. | Not needed now (section 7). |
| Skills | The listing of each skill loads in every turn. The body loads when the skill runs, and then it stays. Advice: under 500 lines for a body. | See section 4. Each unused listing costs a little in every turn. |
| Skill and agent settings | A skill or an agent can set `model`, `effort`, `context: fork`, and `disable-model-invocation`. | Run a heavy skill in a fork on a cheap class. |
| Sub-agents | A sub-agent keeps its verbose output. Only a summary returns. Model order: the call, then the file, then `CLAUDE_CODE_SUBAGENT_MODEL`, then the main model. | Use them for verbose work (section 7 gives the limit). |
| Hooks | There are 34 events. A hook that exits with code 2 blocks on a blocking event. `PostToolUse` with the matcher `Edit\|Write` can run a formatter. | Section 6.4 uses one hook. |
| Permissions | The order is deny, then ask, then allow. The first match wins. A pattern such as `Bash(git push *)` matches a command. Compound commands need each part allowed. | Section 6.4 uses `ask` rules for the gates. |
| Model and effort | `/model`, `--model`, `/effort`, `--effort`, and `CLAUDE_CODE_EFFORT_LEVEL`. The documents give the default effort of Opus 5.5, Sonnet 5.5 and Haiku 5.5 as `medium`. The API default of Sonnet 5.5 is `high`. | Set the effort at the start of each session. |
| Cache breakers | A model switch, a mid-session effort change, a fast-mode toggle, a change of upfront MCP tools, and a compaction each break the cache. An edit of `CLAUDE.md` does not. | Do not switch the model in a session. Hand off instead (`AGENTS.md` section 5). |
| Cache lifetime | Default 5 minutes. One hour is on for the main conversation on a subscription. The settings are `promptCacheTtl` and `CLAUDE_CODE_PROMPT_CACHE_TTL`. | A wait for the operator can pass this limit. |
| Headless | `claude -p` has `--max-turns`, `--max-budget-usd` and `--output-format json`, which reports `total_cost_usd`. `--bare` skips hooks, skills and `CLAUDE.md`, and needs an API key. | `hd` can pass a cost cap (section 6.7). |
| Audit commands | `/context`, `/usage`, `/skill-doctor`, `/doctor`, and `/doctor prompt-audit`. | Section 6.3 uses them. |
| Tool search | MCP tools load by name on demand. Deferred tools keep the cache stable. | No action. |

The installed Claude Code is version 2.1.316 on `PATH` (Confirmed with `claude --version`). The desktop app bundles version 2.1.347 (By reading the path of its bundled skills). The CLI flags `--bare`, `--effort`, `--max-budget-usd` and `--settings` exist in 2.1.316 (Confirmed with `claude --help`).

### 2.4 Baseline of this project

| Item | Value | Confidence |
|---|---|---|
| `AGENTS.md` | 9,983 bytes, 99 lines. It loads in each session. About 2,500 tokens (estimate: 4 bytes for each token). | Confirmed for the size |
| Section 1 of `AGENTS.md` (the persona) | 2,429 bytes, about 600 tokens | Confirmed for the size |
| Read first by rule | `STATUS.md` 13.6 KB. The analysis 29.6 KB. The contract 26.8 KB. Together about 70 KB, or 17,000 tokens (estimate). | Confirmed for the sizes |
| `SKILL.md` of the product | 120 lines, the limit. The description has 445 characters. It loads in 7 harnesses. | Confirmed |
| `npm test`, default reporter | 14,642 bytes, 210 lines, 39.9 seconds | Confirmed |
| `npm test`, `dot` reporter | 208 bytes, 10 lines | Confirmed |
| Project `.claude` folder | None. No project settings, hooks, agents or skills. | Confirmed |
| Skills in the two user folders | 55 different folder names in `~/.claude/skills` and `~/.agents/skills`. Most are for UI, animation or Google Cloud work. | Confirmed for the count |
| Connectors | Several hundred deferred tool names (vidIQ, Google Drive, PubMed, Chrome, computer use and others) in each session. The project uses none of them. | By reading the session start |
| User settings | Hooks for 7 events, 4 enabled plugins, `model: sonnet`, no `effortLevel`. | Confirmed for the key names |

## 3. Where the cost is

I rank the levers by their effect on the money and on the result. Cost per call comes from the `STATUS.md` table (cost divided by calls). I did not measure the context sizes.

| # | Lever | Why it matters | Evidence | Confidence |
|---|---|---|---|---|
| 1 | Model class for each task | The price ratio of input is 80 : 20 : 1 for Fable 5.2, Sonnet 5.5 and Haiku 5.5. | The hub on Fable 5.2 cost 0.22 USD for each call (64.02 USD in 289 calls). The Sonnet 5.5 build session cost 0.054 USD for each call (8.57 USD in 160 calls). The ratio is 4.1, and the price ratio is 4. The hub also held the largest context. | Confirmed for the prices. Low for the cause, because the context sizes are unknown. |
| 2 | Size of the context, and calls | Each call reads the whole context from the cache. A context of 200,000 tokens costs 0.02 USD for each call on Sonnet 5.5, and 0.04 USD on Fable 5.2, for the read alone. | The price table. `STATUS.md`: each gated step ran in the session with the largest context. | By reading |
| 3 | Cache misses | An idle time longer than the lifetime, a model switch, or a compaction writes the context again at 1.25 times the input price. | `STATUS.md`: one wait for the operator rewrote the whole hub context, about 3 USD. | By reading |
| 4 | Work in scripts, not in tokens | A script costs no tokens. Examples: the version watch, the conformance run, the link test. | Product analysis P3. `hd list` starts each target with `--version` and calls no model. | By reading |
| 5 | Volume of tool output | Each token of output stays in the context for all later calls. | `npm test`: 14,642 bytes against 208 bytes. About 3,600 tokens for each run (estimate). In a Sonnet 5.5 session of 100 calls, one run at call 10 costs about 0.04 USD (write 0.009, reads 0.033). | Confirmed for the bytes. Estimate for the money. |
| 6 | Fixed prefix: `AGENTS.md`, skill listings, tool names | About 2,500 tokens for `AGENTS.md`: 0.00025 USD for each cached call on Sonnet 5.5. The persona is 0.00006 USD. The listings add noise more than cost. | The price table | Estimate |
| 7 | Effort level | The default differs between the API and Claude Code. The effort of this machine is not set. | `settings.json` has no `effortLevel` | Not verified: the effective level. `/effort` shows it. |

**Conclusion.** Levers 1 to 4 give most of the saving. Lever 5 is cheap to take. Lever 6 is not worth the work. The operator wrote the persona text in section 1. That text is not a cost problem.

## 4. The skills

### 4.1 How to read this section

Each skill has four parts: what it does, why it helps this project, how to use it best, and its cost and gate. A "gate" is an action that needs the operator (`AGENTS.md` section 6). I read each skill description in the skill list of the session. For `session-dispatch`, `trail` and `graft-setup` I also read the skill file. I ran none of them for this document.

The skills are in four groups: use now (4.2), use once (4.3), use only with an operator gate (4.4), and leave alone (4.5). Section 4.6 gives one table.

### 4.2 Use now

#### `session-dispatch` (user skill, `~/.claude/skills/session-dispatch`)

- **What it does.** It is a written procedure with arithmetic. It reads the price table. It compares "continue this session" with "hand off to a fresh session". It picks the model class, the effort and the concurrency. It writes a decision record into the handoff. A calculator script does the multiplication.
- **Why it helps.** It makes the decision that cost this project most. `AGENTS.md` section 4.5 already requires it. The hub kept one context for the whole project, and the record shows the result.
- **How to use it best.**
  1. Run it before a stage of more than 10 turns. Run it at each model or effort change. Run it after a compaction. Run it when the context passes 60 percent.
  2. Give the calculator real token counts. Get them with `node scripts/session-cost.mjs <session id>` in the skill folder.
  3. Run it on Sonnet 5.5 at `medium` or higher. Its own evaluation gives 30 of 31 correct on Sonnet class at `medium`. Haiku class gave 26 of 31 and made arithmetic errors, so do not run it on Haiku 5.5.
  4. Run it in a fork or in a fresh short session, and keep only the decision record. The skill file is 46,777 bytes, about 12,000 tokens (estimate). It stays in the context after it loads.
  5. Refresh the price table first (section 2.1).
- **Cost and gate.** Read-only. `pricing-pull.mjs` reads a public repository and sends no credential. No gate.

#### `explain-usage` (skill `anthropic-skills:explain-usage`) and `session-cost.mjs`

- **What it does.** `explain-usage` explains where the tokens of the session went, with one chart. `session-cost.mjs` prices a session transcript with the project price table. It lists each sub-agent apart.
- **Why it helps.** The project has no measure of its own use (finding F11 of the analysis). A saving that nobody measures is an opinion. Stage O1 uses both.
- **How to use it best.** Run both at the end of each stage. Copy the figures into the "Measured cost" table of `STATUS.md`. Use `session-cost.mjs` for the figure that you record, because it uses the project price table. Use `explain-usage` for the explanation.
- **Cost and gate.** Read-only. I did not run `explain-usage`, so I do not know its exact output.

#### `claude-api`, subcommand `prompt-audit` (and `/doctor prompt-audit`)

- **What it does.** It reads `CLAUDE.md`, `AGENTS.md`, skills and agent files. It finds text that was written for older models, and rules that contradict each other. It gives a report with `file:line` and a proposed diff. It edits files only when the request says so.
- **Why it helps.** `AGENTS.md` dates from 2026-11-20. The `claude-api` skill says that prompts written for earlier models are often too prescriptive for the Claude 5 family, and that this lowers quality. The gain is quality, not money (lever 6).
- **How to use it best.** Run `/claude-api prompt-audit` with the scope `AGENTS.md CLAUDE.md skill/harness-dispatch/SKILL.md` and the target model Sonnet 5.5. Read the report. Do not apply the diff for section 1 of `AGENTS.md`, because it holds the words of the operator. The operator decides that part.
- **Cost and gate.** One short read-only session. The `claude-api` skill body is large, so run it once and in a fork. `/doctor prompt-audit` does the same check inside Claude Code. By the documents, it exists. I did not run it.

#### `graft` (an MCP server with the skill `graft-setup` for repair)

- **What it does.** It holds a prebuilt graph of the symbols of the repository. The tools are `graft_repo_map`, `graft_file_api`, `graft_find_code`, `graft_find_all` and `graft_trace_calls`. One call returns file, line, code and callers. The skill `graft-setup` repairs a stale index.
- **Why it helps.** It replaces several file reads with one call. This is lever 5. The repository has a generated bundle of 2,308 lines that an agent must not read by mistake.
- **How to use it best.** Start with `graft_repo_map`. Call `graft_file_api` before you open a file. Call `graft_trace_calls` before a rename. Read `src/` and never `dist/` or `skill/harness-dispatch/scripts/hd.mjs`. The folder `graft/` is in `.gitignore`. Not verified: if the index contains the generated bundles.
- **Cost and gate.** None. The index is local.

#### `simplify`

- **What it does.** It reads the changed code for reuse, simplification and efficiency. It applies the fixes. It does not look for bugs.
- **Why it helps.** The persona asks for code that is clean and easy to maintain. The runtime has no dependencies, so each helper function matters.
- **How to use it best.** Run it once for each code stage, before `/code-review`. Run `npm run build:dist` and `npm test` after it, because it can change `src/`. Do not point it at generated files.
- **Cost and gate.** It edits files inside the stage. No gate.

#### `code-review`

- **What it does.** It reviews a diff, a branch or a pull request for correctness bugs. From level `medium` on most models it also finds broken rules of `CLAUDE.md`. The levels are `low`, `medium`, `high`, `xhigh` and `max`. The level `ultra` is a cloud review that only the operator starts, and it is billed.
- **Why it helps.** `STATUS.md` records that no separate acceptance session read some changes. `AGENTS.md` is imported by `CLAUDE.md`, so its rules (LF, ASD style, the gates) become review criteria without extra work.
- **How to use it best.** Run `/code-review high` on the diff of each stage that changes `src/`. Run `medium` for documents. Use `--fix` only after you read the findings. Do not use `max` or `ultra` unless the operator asks. For a view that is independent of the vendor, add one read-only dispatch to a Codex model (section 4.4).
- **Cost and gate.** One review session. No gate.

#### `security-review`

- **What it does.** It runs a full security review of the pending changes on the branch.
- **Why it helps.** The main claim of the product is safety: a read dispatch does not write. A defect in `exec.mjs`, `resolve.mjs`, the adapters or the installer can make that claim false.
- **How to use it best.** Run it before the commit of each stage that touches `src/dispatch/harnesses/`, `src/util/exec.mjs`, `src/dispatch/resolve.mjs` or `scripts/install-skill.mjs`. It reads code. It cannot prove the claim. Only the live proof of stage P3 can prove it.
- **Cost and gate.** One review session. No gate.

### 4.3 Use once

#### `claude-code-setup:claude-automation-recommender`

- **What it does.** It reads a codebase and recommends hooks, sub-agents, skills, plugins and MCP servers.
- **Why it helps.** It finds gaps that I did not think of. The project has no `.claude` folder.
- **How to use it best.** Run it once before stage O2, in read-only mode. Treat the answer as a list of ideas. Accept an item only if it has a measured saving or it enforces a gate. Reject each item that adds a listing to every session without a measured gain.
- **Cost and gate.** One short session. No gate. I did not run it.

#### `update-config` and `fewer-permission-prompts`

- **What they do.** `update-config` edits `settings.json`: permissions, hooks and environment variables. The harness runs hooks, not the model, so a rule such as "each time X, do Y" needs a hook. `fewer-permission-prompts` reads old transcripts, finds read-only commands that the operator always approved, and adds them to the project allow list.
- **Why they help.** Each prompt waits for the operator. A long wait breaks the cache (lever 3). A rule that asks on the gates and allows the safe commands lowers both the waits and the risk.
- **How to use them best.** Use `update-config` in stage O2. Use `fewer-permission-prompts` after O2 and after about 5 sessions of data. Read each proposed rule. Reject a broad rule such as `Bash(node:*)` (finding F13). Both change permission settings, so the operator approves first (Decision F).
- **Cost and gate.** Small. The operator approves each change of settings.

#### `skill-creator` and `/skill-doctor`

- **What they do.** `skill-creator` creates and improves skills and measures how well a skill triggers. `/skill-doctor` is a Claude Code command. By the documents, it shows the context cost and the use of each skill. It needs version 2.1.252 or newer.
- **Why they help.** The `harness-dispatch` description (445 characters) loads in 7 harnesses in every turn. It decides when an agent dispatches. A wrong trigger costs a live dispatch, or it misses a useful one. `SKILL.md` is at the limit of 120 lines.
- **How to use them best.** Write 10 prompts that must trigger the skill and 10 that must not (for example "ask a sub-agent to search the files"). Run the trigger test. Change the description or one rule only when a prompt fails. Rebuild the bundle. A changed `SKILL.md` needs a new install, which is a gate.
- **Cost and gate.** A test run uses tokens, and it dispatches nothing. The new install needs the operator.

### 4.4 Use only with an operator gate

#### `harness-dispatch` (this project)

- **What it does.** It sends one task to Claude Code, Codex or Antigravity and returns one JSON result.
- **Why it helps.** It gives a second opinion from another vendor, and it runs read-only work on a model that the caller does not offer. Its use also gives the first data for finding F11.
- **How to use it best.** Keep `--access read`. Set `--model` and `--effort` on purpose. Write a brief that stands alone. Set the shell time limit of the caller above `--timeout` (finding F4). Use it for one task: a read-only review of the stage P3 design by a Codex model.
- **Cost and gate.** A live dispatch uses plan quota. The operator approves each live run (`AGENTS.md` section 6.4).

#### `trail`

- **What it does.** It stores what past sessions learned, decided and ruled out in `.trail/learnings/`. It finds code and learnings with `trail ask`. It checks a change with `trail check`.
- **Why it could help.** It prevents a repeat of a dead end.
- **My view.** The project already has `STATUS.md` and the handoff records for this purpose. A second record can disagree with the first. I do not propose it now (Decision H).
- **Cost and gate.** It needs `npm install -g @trailhq/trail-code`. A global install is a gate.

#### `claude-security:claude-security` (scan)

- **What it does.** It runs a multi-agent security scan of the repository, with an adversarial check of each finding.
- **Why it could help.** It gives a deep audit of the read-safety claim.
- **My view.** It is costly, and `security-review` covers each diff. Run it once, after stage P3, and only before a decision to publish.
- **Cost and gate.** High token use. Ask the operator first.

#### `ship-local` (`/ship`) and `steward` (`/steward`)

- **What they do.** `/ship` commits, pushes, opens a pull request and watches it. `/steward` watches an open pull request. Only a line that the operator types starts them.
- **Why they matter.** Stage P2 (continuous integration) needs a push. A push is a gate.
- **How to use them.** The operator types them. I do not call them.

### 4.5 Leave alone

| Skill or tool | Reason |
|---|---|
| `loop`, `schedule`, scheduled tasks | A model run costs tokens for work that a script does for free. For a version watch, use the system scheduler to run `node bin/harness-dispatch.mjs list`. It calls no model. |
| `Workflow` tool and `workflow-authoring` | It starts many agents. No stage needs a fan-out. The operator must also opt in. |
| `claude-api`: `cost-optimize`, `migrate`, `latency-optimize`, `build-eval`, `hillclimb`, Managed Agents | The product makes no Claude API call. It starts local programs. Only `prompt-audit` applies. |
| `init` | `CLAUDE.md` and `AGENTS.md` exist. |
| `eval-builder`, `claude-approvals` | They serve a different setup (Claude Approvals on GitHub). |
| `find-skills` | This document is the list. |
| UI and design skills: `impeccable`, `animate*`, `apple-design`, `emil-design-eng`, `break-ui`, `mobile-native`, `accessibility`, `ask-sonner`, `pick-ui-library`, `prototype`, `*-animations` | The project has no user interface. |
| vidIQ, Cloudflare, PubMed, Google Drive and Docs, Chrome, computer use | No stage uses them. Each one adds names to every session (Decision G). |
| `docx`, `pdf`, `pptx`, `xlsx`, `dataviz`, `write-swift`, `playwright-best-practices`, the BigQuery and GCP skills | The project makes none of these files and has no browser test. |
| Fast mode | It costs 2 times as much. It buys speed only. |

### 4.6 One table

| Skill | Use when | Model and effort | Gate |
|---|---|---|---|
| `session-dispatch` | Before a stage of more than 10 turns, and at each model or effort change | Sonnet 5.5, `medium` or higher | None |
| `explain-usage`, `session-cost.mjs` | At the end of each stage | Sonnet 5.5, `low` | None |
| `claude-api` `prompt-audit` | Once, in stage O3 | Sonnet 5.5, `medium` | None. The operator decides section 1 of `AGENTS.md`. |
| `graft` tools | At the start of each code task | Any | None |
| `simplify` | After each code stage, before the review | Sonnet 5.5, `medium` | None |
| `code-review` | On each diff | Opus 5.5, `high`, for `src/`. Sonnet 5.5, `medium`, for documents. | None |
| `security-review` | On diffs that touch the safety code | Opus 5.5, `high` | None |
| `claude-automation-recommender` | Once, before stage O2 | Sonnet 5.5, `medium` | None |
| `update-config`, `fewer-permission-prompts` | Stage O2, and later after 5 sessions | Sonnet 5.5, `medium` | The operator approves settings |
| `skill-creator`, `/skill-doctor` | Stage O3 | Sonnet 5.5, `medium` | A new install |
| `harness-dispatch` | One read-only review in stage P3 | The target decides | Each live run |
| `trail` | Not now | None | Global install |
| `claude-security` scan | Once, after stage P3, before any publish decision | Opus 5.5, `high` | Ask first |

## 5. Model and effort policy

This policy gives each kind of task its cheapest model that does the work correctly. `AGENTS.md` section 4.2 says to raise the class only after a measured failure. The `session-dispatch` evaluation supports the classes. It is by reading, and the figures are from the skill file, not from a run of mine.

| Task | Model | Effort | Reason and limit |
|---|---|---|---|
| Mechanical work with an exit code as the check: tests, link check, line-ending conversion, listings | Haiku 5.5 | `low` or `medium` | 20 times cheaper than Sonnet 5.5. It made arithmetic errors in 11 of 31 `session-dispatch` records, so never use it for decisions, sums or safety work. Always check the exit code. |
| Maintainer and hub sessions, code, documents | Sonnet 5.5 | `medium` | `session-dispatch`: 30 of 31 correct at `medium` on Sonnet class. Set the effort on purpose. Claude Code defaults to `medium`. The API default for Sonnet 5.5 is `high`. |
| Review of the safety code, design of stage P3, a second opinion | Opus 5.5 | `high` | `session-dispatch`: 10 of 10 on the core set at `high`. It is 2 times the price of Sonnet 5.5. |
| Architecture decisions, analysis of the whole repository, a hard defect after a measured failure | Fable 5.2 | `high` | 4 times the price of Sonnet 5.5. The `claude-api` skill advises `high` as the start on Fable 5.2, and `xhigh` only where a gain is measured. |

Rules:

1. Set the model and the effort at the start of a session. A change in a session breaks the cache. Hand off instead.
2. Keep the hub session short. Start a fresh session at each stage (`AGENTS.md` section 5).
3. Give a sub-agent a task only when its output is verbose or the task is independent. A fresh agent knows only its prompt, and it costs a new cache.
4. When a dispatched run needs a cheap model, pass `--model` and `--effort` to `hd run`.

## 6. The plan

### 6.1 The rule for the order

1. Decisions first. They cost nothing.
2. Then measure. A saving that nobody measures is an opinion.
3. Then the changes that cost nothing to run and remove waste: configuration and gates.
4. Then skill hygiene, which touches the installed skill and needs a gate.
5. Then apply the policy to the product stages.

No part of this plan is approved. `AGENTS.md` section 6.5 says that work starts only on a stage that `STATUS.md` shows as approved. Two sessions never change the same file. Stage O3 changes `SKILL.md`, and stage P1 item 2 of the analysis also changes it. Run them together.

Sizes: S is fewer than 30 turns, M is 30 to 80. These are estimates with no measure. I give no price for a stage. The `session-dispatch` calculator computes the price at the handoff of an approved stage.

### 6.2 Stage O0: four decisions by the operator

**Decision E: the model and effort policy.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. Keep the present practice: one strong model for most sessions | No work | The hub cost is 74 percent of the total, and the cause stays | None |
| 2. The policy of section 5 | Lowest cost with a stated check for each class. The class rises only after a failure. | A wrong class gives a failed stage and a rerun. The Haiku class needs an exit-code check. | The cost and the speed of each stage |
| 3. Cheapest first: Haiku 5.5 for most work | The lowest price | Below the `session-dispatch` bar. Errors in sums and in decisions. | Quality of records |

Recommendation: option 2. Reason: the price gap between the classes is large, and the checks are cheap.

**Decision F: a project configuration in `.claude/`.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. None | No change | The gates depend on the memory of the agent | None |
| 2. Commit `.claude/settings.json` with `ask` rules for the gates and one hook | The gates work in each session, also for other users of the public repository. The file holds no personal data. | The repository is public, so the rules are public. A rule pattern is a safety net, not a boundary. | Each session in this folder |
| 3. Use `.claude/settings.local.json`, not committed | Private | The rules do not follow a clone | The operator's sessions only |

Recommendation: option 2, with `ask` rules and no `allow` rules for `node`. Decision D of the product analysis covers the allow rules of the caller harnesses. It is a different decision.

**Decision G: unrelated connectors and skills in the sessions of this project.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. Keep all | No work | Several hundred tool names and many skill listings load in each session. This is noise and a small cost. | None |
| 2. Switch off the unrelated connectors and plugins for this folder, after stage O1 shows the share | Less noise, a cleaner skill choice | The operator must switch them on again for other work. I did not verify a per-folder setting. | The operator's app settings |

Recommendation: decide after stage O1. Switch them off only if the listings are more than 10 percent of the context at the start of a session.

**Decision H: the `trail` skill.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. Do not install | No second record. No global install. | A repeated dead end stays possible. | None |
| 2. Install and run `trail init` | Learnings stay with the code | A global package. A second source of truth. | The machine, and a new folder `.trail/` |

Recommendation: option 1. Decide again if stage O6 shows repeated dead ends.

### 6.3 Stage O1: the baseline (size S, no gate)

Work:

1. At the start of a new session, run `/context`. Record the share of the system prompt, the tools, the skill listings, `AGENTS.md` and the free space.
2. Run `/effort` and `/model`. Record the effective values.
3. Run `session-cost.mjs` on the last 3 sessions. Run `explain-usage` on one of them.
4. Write the figures into a section of `STATUS.md`.

Why first: levers 1, 2 and 7 of section 3 depend on numbers that I do not have. Oracle: a table with the context share at the start, the cost for each call of each session, and the effective effort.

### 6.4 Stage O2: the project configuration (size S to M, gate: the operator approves settings)

Work:

1. Add the script `"test:quiet"` to `package.json`. It runs `node --test --test-reporter=dot` on the same files as `npm test`. Oracle: the output of a passing run is under 300 bytes, and a test that I make fail in a scratch copy shows its failure. Not verified: if the `dot` reporter prints all failure details.
2. Change the line "Commands" in `AGENTS.md` section 8: use `npm run test:quiet` in a work session. Use `npm test` on one failing file.
3. Add `.claude/settings.json` with `ask` rules for the gates of `AGENTS.md` section 6.4:
   - `Bash(git push *)`
   - `Bash(npm publish*)`
   - `Bash(node scripts/install-skill.mjs *)`, because `--apply` can be anywhere in the command. It also asks on a dry run, and this is acceptable.
   - `Bash(node bin/harness-dispatch.mjs run *)` and `Bash(npm run hd -- run *)`
   - `Bash(npm run test:live*)`
   - `Bash(node bin/coding-plans.mjs fix*)`
   - `Bash(gh pr create *)` and `Bash(gh issue create *)`, for a message to an outside party

   Oracle: a harmless matching command, such as `git push --dry-run`, gives a prompt. Not verified: how a pattern matches a command with the flag in the middle, or a compound command. Test each rule.
4. Add one `PostToolUse` hook with the matcher `Edit|Write`. It runs a small script that changes CRLF to LF in the edited file. The memory of this project records that the edit tools leave CRLF, and `.gitattributes` needs LF. Oracle: after a `Write` call, `git ls-files --eol <file>` shows `w/lf`. Not verified: the field names of the hook input. Read the hooks document first.
5. Add `.claude/settings.local.json` to `.gitignore`.
6. Leave out a `SessionStart` hook. Add it only if stage O1 shows that sessions read `STATUS.md` in full for facts that 300 tokens can give.

Why here: it removes a manual step, makes the gates work in each session, and cuts the test output. Model: Sonnet 5.5 at `medium`. Review: `/code-review medium`, then a commit.

### 6.5 Stage O3: skill and instruction hygiene (size M, gate: a new install)

Work:

1. Run `/claude-api prompt-audit` on `AGENTS.md`, `CLAUDE.md` and `SKILL.md`. File the report. Apply nothing in section 1 without the operator.
2. Run `/skill-doctor`. Record the context cost of each skill.
3. Write the 20 trigger prompts for `harness-dispatch`. Run the trigger test with `skill-creator`. Fix the description or one rule if a prompt fails. This work joins stage P1 item 2, because both change `SKILL.md`.
4. Apply Decision G if stage O1 supports it.

Oracle: the trigger test passes 20 of 20 or the failures are listed. `npm test` passes. `check:bundles` passes. The install of a new `SKILL.md` waits for the operator.

### 6.6 Stage O4: the policy for the product stages (size S, no gate)

This stage writes one table into `STATUS.md`. It assigns a model, an effort, a review and a session shape to each stage of the product analysis. It uses `session-dispatch` for the numbers at each handoff. The table below is my start.

| Stage | Work | Model and effort | Review | Shape |
|---|---|---|---|---|
| P0 | Decisions A to D | None (the operator) | None | None |
| P1 | Small corrections, 6 items | Sonnet 5.5, `medium` | `simplify`, then `/code-review high` | One session. Items 1 to 3 touch different files from items 4 to 6, so two sessions can run at the same time only if no file overlaps. |
| P2 | Continuous integration, POSIX | Sonnet 5.5, `medium` | `/code-review high`, `security-review` for the signal handlers | One session. A push is a gate. |
| P3 | Conformance proof | Design: Opus 5.5, `high`. Script: Sonnet 5.5, `medium`. | `security-review`, one read-only Codex review (a live run, a gate) | A design session, then a build session. The run itself is a script. |
| P4 | Product shape (legacy tool out of `main`) | Sonnet 5.5, `medium` | `/code-review high` | One session. It touches many files, so it runs alone. |
| P5 | New functions | Sonnet 5.5, `medium`. The job mode: Opus 5.5, `high` for the design. | `/code-review high` | One session for each function |

### 6.7 Stage O5: cost levers inside the product (size M, gate: approval, and a live test)

These items extend item 1 of stage P5 in the product analysis. I did not verify them against a live run.

1. **A cost cap.** The Claude Code adapter passes `--model` and `--effort`, but it passes no budget (Confirmed with a search of `src/dispatch/`). Claude Code has `--max-budget-usd` and `--max-turns` (Confirmed in `claude --help`). A flag `--max-cost` for the target `claude` would stop a runaway dispatch. Not verified: how the flag behaves in the mode that `hd` uses. Oracle: a live test with a very low cap on the cheapest model.
2. **A use record.** One JSON line for each dispatch: time, target, model, effort, tokens, duration and result. No prompt text. It gives the data for finding F11.
3. **Cheap targets.** The dispatch targets Cline and ZCode, as stage P5 item 2 proposes. This is where the price gap of section 2.1 is used.

### 6.8 Stage O6: measure again (size S, no gate)

After three stages, run stage O1 again. Compare. Keep a measure only if it shows a gain. Revert it if it does not. Raise a model class only for a stage that failed with the lower class.

### 6.9 Summary of the stages

| Stage | Work | Gate | Size | Depends on |
|---|---|---|---|---|
| O0 | Decisions E, F, G, H | The operator | S | None |
| O1 | Baseline | None | S | None |
| O2 | Project configuration | The operator approves settings | S to M | O0 (F) |
| O3 | Skill and instruction hygiene | A new install | M | O1, and P1 item 2 |
| O4 | Policy table for P1 to P5 | None | S | O0 (E) |
| O5 | Cost levers inside the product | Approval, a live test | M | P5 approval |
| O6 | Measure again | None | S | O1 to O4 |

My suggested order: O0, then O1, then O2 and O4 together, then P1 with O3, then O6. O5 follows the decisions of the product analysis.

## 7. What I do not propose

- **A cut of `AGENTS.md` for cost.** The saving is about 0.00025 USD for each call (section 3, lever 6). The persona text belongs to the operator.
- **Path rules in `.claude/rules/`.** The always-loaded text is small. A split would add files to maintain for a saving that I cannot measure.
- **Project sub-agents now.** After stage O2, the test output is 208 bytes, so a "verifier" agent would pay for a new context to save almost nothing. `/code-review` already reads the rules of `AGENTS.md`. Create an agent only when stage O1 or O6 shows a repeated task with verbose output.
- **A scheduled agent for the version watch.** Use a script and the system scheduler. The script calls no model (product analysis P3).
- **`trail` now.** See Decision H.
- **Managed Agents, the Claude API, batch processing or fast mode.** The product starts local command-line programs. A hosted agent cannot reach them, and the product makes no API call.
- **The Haiku class for decisions.** Its measured error rate is too high for sums and records.

## 8. Evidence

I ran these commands on 2026-12-19 in the repository. None starts a model. None changes a project file.

| Check | Command | Result |
|---|---|---|
| Version of Claude Code | `claude --version` | 2.1.316 |
| CLI flags | `claude --help`, filtered | `--bare`, `--effort`, `--max-budget-usd`, `--settings` exist |
| Sizes of the loaded files | `wc -c`, `wc -l` | Section 2.4 |
| Test output, default | `npm test`, bytes counted | 14,642 bytes, 210 lines, 198 tests, 190 pass, 8 skipped |
| Test output, `dot` | `node --test --test-reporter=dot ...`, bytes counted | 208 bytes, 10 lines |
| Adapter budget flag | Search of `src/dispatch/` for `max-budget` and `max-turns` | No match |
| Installed skills | `ls ~/.claude/skills ~/.agents/skills` | 55 different folder names |
| User settings | Key names only | Hooks for 7 events, 4 plugins, `model: sonnet` |
| Prices | Read of `pricing/2026-12-13.json` | Section 2.1 |
| Cache rules | Read of `shared/prompt-caching.md` of the `claude-api` skill | Section 2.2 |
| Claude Code features | A sub-agent read the documents at `code.claude.com` | Section 2.3 |
| Line endings | `git ls-files --eol` | The two documents that I checked are `w/lf` |

## 9. Limits of this document

1. I did not run any proposed skill. Each statement about a skill comes from its description in the skill list, and for three skills from its file.
2. The Claude Code facts come from the documents, through a sub-agent. Some pages were cut. The sub-agent did not find the variable `DISABLE_NON_ESSENTIAL_MODEL_CALLS`, so I do not use it.
3. The prices come from the table of 2026-12-13. Its Anthropic figures are from 2026-12-06.
4. I did not check that Claude Code 2.1.316 or 2.1.347 is the newest release. I did not check for a newer model than the four in section 2.1.
5. I measured the test output once. The token counts are estimates at 4 bytes for each token.
6. The cost for each call comes from the `STATUS.md` table. I did not measure the context sizes. The cause of the difference in lever 1 is therefore a guess.
7. The sizes of the stages are estimates.
8. This document follows the ASD-STE100 writing rules. I did not check each word against the STE dictionary.
