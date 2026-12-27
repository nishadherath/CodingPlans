// Find a program on PATH.
//
// Two questions have different answers, so there are two functions:
//
//   (a) Which artefacts for this name are on PATH?  -> findAllOnPath
//   (b) Which one can start with no shell?          -> findSpawnableOnPath
//
// On Windows, npm installs a CLI as an extensionless shim plus a `.cmd` file.
// A spawn with no shell cannot start them. Only a real `.exe` counts for (b).
// The caller can then read a shim from (a) and start the file that it names.

import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

const isWindows = process.platform === "win32";

/** Filename suffixes tried per platform, most-preferred first. */
function candidateSuffixes() {
	// Windows: `.exe` first. The other names are not spawnable without a shell,
	// but the caller wants to know that they are there.
	return isWindows ? [".exe", ".cmd", ".bat", ""] : [""];
}

function pathEntries(env = process.env) {
	// Only absolute entries count. A relative entry such as "." would give a
	// relative command, and spawn would then search the working directory of
	// the target: a file named like the CLI in a repository could start.
	return (env.PATH ?? env.Path ?? "").split(delimiter).filter((entry) => entry && isAbsolute(entry));
}

/** Absolute path of a bare-spawnable executable on PATH, or undefined. */
export function findSpawnableOnPath(name, env = process.env) {
	const suffixes = candidateSuffixes();
	for (const dir of pathEntries(env)) {
		for (const suffix of suffixes) {
			const candidate = join(dir, `${name}${suffix}`);
			try {
				if (!statSync(candidate).isFile()) continue;
				accessSync(candidate, constants.X_OK);
				// A .cmd/.bat shim cannot start without a shell.
				if (isWindows && suffix !== ".exe") continue;
				return candidate;
			} catch {
				// keep looking
			}
		}
	}
	return undefined;
}

/** Every artefact for `name` on PATH, spawnable or not. */
export function findAllOnPath(name, env = process.env) {
	const found = [];
	for (const dir of pathEntries(env)) {
		for (const suffix of candidateSuffixes()) {
			const candidate = join(dir, `${name}${suffix}`);
			try {
				if (statSync(candidate).isFile()) {
					found.push({
						path: candidate,
						suffix,
						spawnable: isWindows ? suffix === ".exe" : true,
					});
				}
			} catch {
				// keep looking
			}
		}
	}
	return found;
}
