# Results of stages O1, O3, O4 and O6

Live status: [STATUS.md](../STATUS.md). The plan is [2026-12-19-skills-and-optimization-plan.md](2026-12-19-skills-and-optimization-plan.md).

Date: 2026-12-26. Author: `claude-sonnet-5-6`, effort `medium`. All prices are USD at API list price, from the `session-dispatch` table `pricing/2026-12-26.json`. The operator uses a subscription, so the figures show relative cost.

**Why this report exists.** The plan made decisions from figures that nobody had measured. This report gives the figures, and it says which decisions they support.

## 1. Baseline (stage O1)

Source: `session-cost.mjs --json` on each transcript of this project folder. A second small script read only the usage numbers, the effort field and the times.

"Start" is the context of the first call. "Mean" is all input tokens divided by the calls. "k" is 1,000 tokens.

| Session | Work | Model, effort | Calls | USD | USD per call | Start | Mean | Largest |
|---|---|---|---|---|---|---|---|---|
| `77b111a8` | Hub, 11-20 | Fable 5.2, high | 303 | 65.78 | 0.217 | 88k | 419k | 740k |
| `2ccc800b` | H1 build | Sonnet 5.5, high | 160 | 8.57 | 0.054 | 88k | 238k | 324k |
| `60df71e6` | H2 acceptance | Opus 5.5, high | 83 | 6.99 | 0.084 | 89k | 178k | 236k |
| `f2048e12` | Analysis, 12-06 | Fable 5.2, high | 29 | 6.77 | 0.233 | 95k | 226k | 272k |
| `88526529` | Plan and dispatch, still open | Sonnet 5.5 and 5.6, high | 41 | 4.07 | 0.099 | 100k | 245k | 343k |
| `738d93c0` | H4 documents | Sonnet 5.5, medium | 49 | 1.66 | 0.034 | 87k | 155k | 193k |
| 3 short sessions | Not in `STATUS.md` | Haiku 5.5, low | 5 | 0.03 | 0.006 | 29k to 57k | 30k to 57k | 57k |

One more file holds no real call. Sub-agents add 4.72 USD to `77b111a8` (170 calls, Sonnet 5.5) and 1.04 USD to `88526529` (17 calls, Sonnet 5.6 and Haiku 5.5). The total is 99.62 USD. The hub with its sub-agents is 71 percent.

What the figures show:

- **The hub cost has three parts of similar size.** Cache reads are about 25 USD, cache writes 22 USD, and output 19 USD.
- **Model and context both cause the cost.** The hub cost 4.1 times as much for each call as H1. Its mean context was 1.8 times larger. Its prices are 2 times higher for cache reads and 4 times higher for writes and output.
- **A large session starts large.** Each main session started at 87k to 100k tokens.
- **The effort was `high`** in each main session except H4.
- **A model change is visible.** In `88526529`, 9 calls on Sonnet 5.6 cost 1.89 USD, and 32 calls on Sonnet 5.5 cost 2.17 USD. Low confidence: the cause is one new cache write of the whole context.

Context of the dispatcher session on 2026-12-26, 308,366 of 400,000 tokens:

| Category | Tokens | Share of the used context |
|---|---|---|
| Messages | 232,928 | 76% |
| System tools | 22,428 | 7% |
| MCP tools | 22,298 | 7% |
| System prompt | 10,743 | 3% |
| Skills | 9,973 | 3% |
| MCP server instructions | 4,437 | 1% |
| Categories that this report did not receive | 5,559 | 2% |

**Not measured:**

- `/context` at the start of a session. `/effort` and `/model` as commands. The effort comes from the transcripts.
- The categories of the start context. The table above is one point late in one session.
- `explain-usage`. I did not run it.
- The 15 other project folders of the live test runs, and the usage of Codex and Antigravity.
- Cache misses as a separate figure.

## 2. Prompt audit (stage O3)

Scope: `AGENTS.md`, `CLAUDE.md`, `skill/harness-dispatch/SKILL.md`. Target model: `claude-sonnet-5-6`. History came from `git log` and `git blame` in the work tree. Nothing was applied. `CLAUDE.md` is clean.

The two findings with the largest effect are A1 and A2. A1 makes each session, also a sub-agent or a dispatched target, follow the rules of the hub. A2 asks for a full handoff at each sub-agent. There are 4 findings on dated prompt text, 6 on conflicts and volatile facts, 0 on tool descriptions, and the request configuration is not applicable.

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

.env files, credential files, private keys, and a coding agent's settings and MCP files are outside this audit, so a prompt or model ID kept in one may not have been checked.

Confidence is medium or low for each finding. No finding is high.

| # | Location | Finding | Why | Confidence | Proposed action |
|---|---|---|---|---|---|
| A1 | `AGENTS.md:62-65`, `:85`, `:94` | "For all agent sessions", each session is the maintainer, starts the next session and keeps `STATUS.md` current. Line 94 says that the hub owns that file. | Two rules on one file. Codex reads this file, so a read-only target also gets the role. | Medium | Flag, because section 6 holds the gates. Narrower text: "Lines 1, 2 and 5 of section 6, and the role in section 8, are for the hub session. The gates are for each session." |
| A2 | `AGENTS.md:50` | A handoff at each new "session or sub-agent". Lines 52 to 58 then need a file, a projection and a commit. | A literal reader does this for a one-minute search. It conflicts with line 42 (fewest tokens). | Medium | Flag. Narrower text: "(a new session, or a sub-agent that changes files)". |
| A3 | `SKILL.md:112` | "Claude Code CLI needs a `Bash(node:*)` rule." | The rule lets the agent run each Node script (analysis finding F13). Seven harnesses load this advice. `docs/install.md:90` says the same. | Medium | Flag. Decide with Decision D: name the script path, after one test of the rule grammar. |
| A4 | `AGENTS.md:86` | The plan of 12-19 is the model and effort policy. It names Sonnet 5.5 and Opus 5.5. | Newer models exist. Section 4 of this report updates the table. | Medium | Add to line 86: "The current table is in `docs/analysis/2026-12-26-o-stage-results.md`, section 4." |
| A5 | `AGENTS.md:42` | "This rule is important." | Emphasis with no new fact. Current models over-apply it. | Medium | Remove the sentence. |
| A6 | `AGENTS.md:11`, `:13`, `:15` | Line 13 repeats qualities of line 11. Line 15 adds general boosters. | Duplicate text and boosters. These are the words of the operator. | Low | Flag only. The operator decides. |
| A7 | `AGENTS.md:11` and `:17` | The persona says that UI/UX design is its passion. Line 17 says that the operator did not select the UI/UX aspect. | A small conflict. The project has no user interface. | Low | Flag only. |
| A8 | `AGENTS.md:37` | "Review your own work as a critic." | A general check with no named test. | Low | Flag. Probe: compare two stages, with and without the line. |
| A9 | `AGENTS.md:24`, `:79` | ASD-STE100 for all chat and documents. | The `claude-api` guide says that such a rule makes Opus 5.5 and 5.6 writing stiff. It does not say this for Sonnet. It is a standing answer of the operator. | Low | Flag only. To limit it: "for project documents". |
| A10 | `SKILL.md:47` | The example names the model id `gemini-4-neon-high`. | A fixed id gets old. I did not run `models --to antigravity`. | Low | Flag. Use `<id from models>` if the id is no longer listed. |

Checked and correct in `SKILL.md`: the prompt limit of 24,000 characters, the effort levels, the defaults of 600 seconds and 20,000 characters. The file has 120 lines, which is the limit, so a new line needs a removed line. The trigger test of stage O3 and `/skill-doctor` were not run.

## 3. Cost of the listings (stage O3, Decision G)

Method: the category figures of section 1, divided by the measured start context of `88526529` (100,101 tokens).

| Listing | Tokens | Share of the start context |
|---|---|---|
| Skills | 9,973 | 10.0% |
| Skills and MCP server instructions | 14,410 | 14.4% |
| Skills, MCP server instructions and MCP tools | 36,708 | 36.7% |

The threshold of the plan is 10 percent. The listings are over it. The skills alone are at the threshold (9.96 percent, or 11.4 percent against the smallest start of 87k).

Confidence: medium for "over the threshold", low for the exact share. The categories were not measured at the start. The MCP tools figure can include tools that the session loaded later. A part of these listings belongs to tools that the project uses.

In money, 36,708 tokens cost about 0.004 USD for each cached call on Sonnet 5.6, and about 0.15 USD for one 1-hour cache write. The larger gain is less noise. A fresh session for each stage saves more, because messages were 76 percent of the context.

**Recommendation:** option 2 of Decision G. For this folder, switch off the connectors and plugins that no stage uses: desktop control, the browser servers, video and audio, PubMed, Cloudflare, and the UI skills. Keep `graft` and the session tools. The operator does this change. I did not verify a setting for one folder. Measure with `/context` before and after.

## 4. Model and effort policy for P0 to P5 (stage O4)

Prices for one million tokens, from `pricing/2026-12-26.json`:

| Model id | Input | Output | Cache read | Default effort |
|---|---|---|---|---|
| `claude-haiku-5-5` | 0.10 | 0.50 | 0.01 | medium |
| `claude-sonnet-5-6` | 2 | 10 | 0.10 | medium |
| `claude-opus-5-6` | 4 | 20 | 0.20 | medium |
| `claude-fable-5-2` | 8 | 40 | 0.20 | high |

Haiku 5.5 costs five times more when the prompt is longer than 100,000 tokens.

| Stage | Work | Model, effort | Review | Session shape |
|---|---|---|---|---|
| P0 | Decisions A to D | None. The operator decides. | None | None |
| P1 | Small corrections | Sonnet 5.6, `medium` | `simplify`, then `/code-review` on Opus 5.6, `high` | One session |
| P2 | CI and POSIX | Sonnet 5.6, `medium` | `/code-review` and `security-review` on Opus 5.6, `high` | One session. The push is a gate. |
| P3 | Conformance proof | Design: Opus 5.6, `high`. Script: Sonnet 5.6, `medium`. | `security-review` on Opus 5.6, `high`. One read-only Codex review (a gate). | A design session, then a build session |
| P4 | Product shape | Sonnet 5.6, `medium` | `/code-review` on Opus 5.6, `high` | One session, alone |
| P5 | New functions | Sonnet 5.6, `medium`. Job mode design: Opus 5.6, `high`. | `/code-review` on Opus 5.6, `high` | One session for each function |

Rules:

1. Set the model and the effort at the start of a session. Set `high` for Opus 5.6, because its default is `medium`.
2. Use Haiku 5.5 only for a small mechanical task with an exit code as the check, in a sub-agent. A main session here starts at 87k to 100k tokens, near the higher price.
3. Use Fable 5.2, `high`, only after a measured failure on Opus 5.6.
4. The accuracy figures in section 5 of the plan are from older models. Nobody measured them on the 5.6 models.

## 5. Measure again (stage O6)

Compared now with section 2.4 and section 3 of the plan:

| Item | Plan (12-19) | Now (12-26) |
|---|---|---|
| `AGENTS.md` | 9,983 bytes, 99 lines | 10,248 bytes, 100 lines |
| `npm test`, default reporter | 14,642 bytes, 210 lines | 14,580 bytes, 210 lines, 190 pass, 8 skipped |
| `npm test`, `dot` reporter | 208 bytes, 10 lines | 208 bytes, 10 lines |
| Read first by rule | STATUS 13.6 KB, analysis 29.6 KB, contract 26.8 KB | 15.1 KB, 29.8 KB, 26.8 KB |
| `SKILL.md` | 120 lines | 120 lines |
| Skill folder names, two user folders | 55 | 55 |
| Context sizes | Not measured | Section 1 |
| Effective effort | Not verified | `high` in most sessions |
| Lever 1: cause of the cost difference | Low confidence | Price and context size (section 1) |

**Needs three more stages:**

- The saving of the quiet test script, and the effect of the `ask` rules and the line-ending hook (stage O2, another piece).
- The cost for each call of a stage on the 5.6 models, and the number of failed stages with Sonnet 5.6 `medium`.
- The effect of the cost cap and the use record (stage O5, another piece).
- Repeated dead ends, for Decision H.

**Keep or drop now:**

| Measure | Decision | Reason |
|---|---|---|
| Quiet test output | Keep | 208 bytes against 14,580 bytes, about 3,600 tokens for each run (estimate at 4 bytes for each token) |
| A fresh session for each stage | Keep | The hub mean was 419k tokens |
| Model and effort set at the start | Keep | Each main session started near 90k tokens, and a change writes the cache again |
| A cut of `AGENTS.md` for cost | Drop | About 0.0003 USD for each cached call on Sonnet 5.6 |
| Haiku 5.5 for a main session | Drop | The higher price starts at 100k tokens |
| Decision G: less listing | Take | Section 3. Keep it only if `/context` shows the gain. |
