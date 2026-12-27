# Security

Back to the [README](README.md). What the access modes do, and their known limits, are in [docs/safety.md](docs/safety.md).

## Supported version

Only the newest release gets corrections. Update before you report a fault.

## What counts as a security fault

Report these:

- A read run (`--access read`, the default) writes, changes or deletes a file, runs a command that changes something, or calls an MCP tool.
- A read run reaches something that [docs/safety.md](docs/safety.md) says is off.
- `hd` starts a program from the working folder or from a relative `PATH` entry, or passes a text of the request to a shell.
- `hd` passes a flag that removes permission checks.
- The installer changes something without `--apply`, or replaces or removes a folder that it did not make.
- `hd` puts a prompt, an answer, a path or account data into the use record, or lets another user of the machine read a log file (POSIX).
- `hd` sends data to a place other than the target program.

These are documented limits and not faults by themselves. Report one when it is worse than the documents say:

- The limits in [docs/safety.md](docs/safety.md), for example the web search in Claude Code and Antigravity read runs.
- Changes that a write run makes inside its working folder.
- A dispatched agent that changes the depth variable on purpose. The guard stops accidents, not intent.
- A fault of the target CLI itself. Report that to its vendor. Tell this project too when `hd` can prevent it.

## How to report

Use the private vulnerability reporting of GitHub: open the [Security tab](https://github.com/nishadherath/CodingPlans/security) of the repository and select **Report a vulnerability**.
If that button is not there, open an issue that says only that you have a security report, with no details. The maintainer then gives you a private way.

Include the version (`hd --version`), the version of the target, the operating system, the steps, and what happened. Remove secrets and private code from logs.
There is no promise of a response time.

<!-- Maintainer: check that private vulnerability reporting is on (repository Settings, Advanced Security). -->
