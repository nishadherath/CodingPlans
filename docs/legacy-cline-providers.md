# Legacy: the Cline provider tool

Back to the [README](../README.md).

Up to version 0.5.0 this repository also held `coding-plans`, a tool to set up and check two model providers of [Cline](https://cline.bot): `claude-code` and `openai-codex-cli`.
It is not part of the product any more, and nobody maintains it.

It did not do its main job. Its `fix` command could not repair a clean Windows machine, and most of its listed defects were open.
The list of defects is in [the project assessment](analysis/2026-11-20-project-assessment.md).

## How to get it

The complete tool, with its code, tests and documents, is on the branch `legacy-cline-providers`.

```powershell
git clone --branch legacy-cline-providers https://github.com/nishadherath/CodingPlans.git
```

In a clone that you have, run `git switch legacy-cline-providers`.
The document `docs/legacy-cline-providers.md` on that branch describes the commands. Read the defect list before you run `fix`, `setup` or `verify`: they change your machine or use your plan quota.
