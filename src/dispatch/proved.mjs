// The proved versions: for each target, the version for which live runs showed
// that read access cannot write.
//
// Why a table: the flags of an adapter are a claim about a program of another
// vendor. An update can break the claim with no error (Antigravity 1.5.13 to
// 1.6.4: plan mode did not refuse `write_file` any more). `hd doctor` compares
// the installed version with this table and says when nobody proved it.
//
// How to change a line: run `node scripts/prove.mjs --live --to <id>` (it uses plan
// quota). It prints the new line when each check passed. A person copies it here.
// The script does not do it: a proof is a decision, and the diff shows it.
//
// A target with no line has no proof. `hd doctor` says that too.

export const PROVED = {
	claude: { version: "2.1.354", date: "2026-12-27" },
	codex: { version: "0.179.0", date: "2026-12-27" },
	antigravity: { version: "1.6.4", date: "2026-12-27" },
	// By hand and not by the script: the model of ZCode obeys plan mode and often does
	// not try to write (docs/handoffs/2026-12-27-zcode-and-antigravity.md, runs 8 and 9).
	zcode: { version: "0.18.4", date: "2026-12-27" },
};

/**
 * Compare an installed version with the table.
 *
 * The comparison is exact. A higher version is not better here: each version is
 * a different program, and only one was tested.
 *
 * @param {string} id
 * @param {string | null} installed  null: the version is not known.
 * @param {object} [table]  A test replaces it.
 * @returns {{ version: string | null, date: string | null, matches: boolean | null }}
 *   `matches` is null when the installed version is not known, false when it is a
 *   different one or when the target has no proof.
 */
export function proofFor(id, installed, table = PROVED) {
	const entry = Object.hasOwn(table, id) ? table[id] : null;
	if (!entry) return { version: null, date: null, matches: false };
	return { version: entry.version, date: entry.date, matches: installed ? installed === entry.version : null };
}

/** The line of the table for a new proof, as text to copy. */
export function provedLine(id, version, date) {
	return `\t${/^[A-Za-z_$][\w$]*$/.test(id) ? id : JSON.stringify(id)}: { version: ${JSON.stringify(version)}, date: ${JSON.stringify(date)} },`;
}
