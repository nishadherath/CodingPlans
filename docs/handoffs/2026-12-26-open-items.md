# Handoff: the open items of release 0.4.0 (release 0.4.1)

Plan: [../dispatch/2026-12-26-open-items.plan.json](../dispatch/2026-12-26-open-items.plan.json). Dispatcher: the hub session, `claude-opus-5-6`.
Approval: the operator asked on 2026-12-26 to fix all seven open items, then commit, merge, tag and push. The live test of the cost cap is one of the seven items.

## Facts measured before the start

- **POSIX.** Commit `de1e080` ran on Linux (WSL2, Kali, Node 22.23.0): 255 tests, 241 pass, 0 fail, 14 skipped. Six skips are Windows rules. Eight are the opt-in live tests.
- **Cost cap after file changes.** One live run (Claude Code, `claude-haiku-5-5`, effort `low`, `--access write`, cap 0.012 USD) stopped after it wrote 4 of 8 files. The files stayed. `cost_usd` was 0.01229. The fixture is `test/fixtures/claude/real-budget-stop-write.stdout.json`.
- **Text at the cap.** Claude Code prints no answer text when it stops at the cap. `hd` has nothing to keep, so this is a limit of Claude Code.
- **Counts at the cap.** `usage` omits the last model call (43,412 cache write tokens, against 43,774 in `modelUsage`). `cost_usd` includes that call.

## Session dispatch decision

Decided by `claude-opus-5-6`. Formula 2026-12-24, table `pricing/2026-12-26.json` (age 0 days). Notes applied: `claude-opus-5-6`, `claude-sonnet-5-6`.

| Input | Value | Source |
|---|---|---|
| W, K | 400,000; 368,000 | usage tool |
| C0 | 225,000 | usage tool (196,774) plus reads since then, estimate |
| Compacted already | yes | session record |
| T, F, O | 35; 3,000; 1,600 | plan estimate; default; model note |
| B, R, H | 76,000; 25,000; 2,500 | usage tool; file sizes; default |
| To, Mo, ttl | 15 for each piece; 0; 1h | count; default; default of the app |
| Design-heavy | no | each finding names its correction |
| Outward steps | push, tag, delete of branches | approved by the operator, done by the dispatcher |

Continue 4.85 USD, fresh 4.73 USD. **Verdict: fresh, by quality** (margin 0.12 USD, 2.5 percent, and this session has compacted).

| Piece | Work | Model and effort | Projection |
|---|---|---|---|
| S1 | `doctor`, logs, `--check`, missing tests, cap test | `claude-sonnet-5-6`, `medium` | 30 turns, 1.77 USD |
| S2 | The race, the signals (D6), POSIX proof | `claude-opus-5-6`, `high` | 30 turns, 3.53 USD |
| S3 | Acceptance, one class above the authors | `claude-fable-5-2`, `xhigh` | 18 turns, 5.55 USD |

S1 and S2 run together. The plan total is 18.43 USD at API list price, with 7.58 USD for the dispatcher. The longest chain is 48 turns, about 45 minutes (low confidence).

**Adversarial pass.** The opposite case: this session has read all the files, and the pieces read them again. With T 50, continue costs 6.43 USD and fresh 5.69 USD, so the verdict holds and changes from quality to cost. With T below 35 the two sides stay inside the 10 percent band, and the compaction decides.
**Outside the formula.** The full plan costs more than one session, because it adds the acceptance and two coordinated pieces. The release rule needs the acceptance.
