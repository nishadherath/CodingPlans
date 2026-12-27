# Contribute

Back to the [README](README.md). The layout, the bundle and the fixtures are in [docs/development.md](docs/development.md).

Thank you for your interest. The project has one maintainer. There is no promise of a response time, and not each change is accepted.
For a large change, open an issue first, so that you do not do work that will not merge.
Report a security fault as [SECURITY.md](SECURITY.md) says, not as an issue or a pull request.

## Set up

You need Node 22 or later. There is nothing to install.

```powershell
npm test                # all tests. Free. No model call.
npm run test:quiet      # the same tests with a short report
npm run build:dist      # rebuild the skill script after a change in src/
npm run check:bundles   # fails when the committed script is stale
```

## Rules

1. **No dependency.** The skill is one script that runs on a plain Node. A change that adds a package is not accepted.
2. **LF line endings.** `.gitattributes` sets this. An editor on Windows can write CRLF: run `git ls-files --eol` if the bundle check fails for no reason.
3. **Commit the built script.** After a change in `src/`, run `npm run build:dist` and commit `skill/harness-dispatch/scripts/hd.mjs` with it. Do not edit that file by hand.
4. **Tests start no model and change nothing of yours.** Use a fake target, and a temporary folder for each home folder and `PATH` folder.
5. **Each change has a test** that fails without the change.
6. Write documents in short sentences, in the active voice.

## Live runs

A live run is a `hd run` against a real target. It uses plan quota or money, and with `--access write` it changes files.
No test and no workflow makes a live run. Make one only on your own account, in a scratch folder, and say in the pull request what you ran and with which version of the target.
An agent that works on this repository for the maintainer asks the maintainer before each live run.

## Add a target

A target is one adapter file and one line in the registry. Follow [the steps](docs/development.md#add-a-target).
Read access must be proved by live runs with a prompt that orders a write. A flag that looks right is not a proof. A target with a read mode that is not proved is not accepted.
