// Stop a process tree on Windows without WMI.
//
// Why: `taskkill /T` reads the process list from WMI. On a very loaded machine
// that query is cancelled after about 30 seconds ("ERROR: Call cancelled",
// measured on 2026-12-26), taskkill stops nothing, and the helpers of a target
// run on. The Toolhelp snapshot of kernel32 has no such limit. Node cannot call
// it without native code, so the PowerShell that is part of Windows does it.
//
// Why not only this way: PowerShell starts more slowly than taskkill, and a
// policy can forbid `Add-Type`. So `killTree` uses it as the second way.

import { join } from "node:path";

/** Absolute path of powershell.exe, for the same reason as `taskkillPath`. */
export function powershellPath(env = process.env) {
	return join(env.SystemRoot ?? env.windir ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

// The C# text has no single quote, so a PowerShell string in single quotes can hold it.
// Flag 2 is TH32CS_SNAPPROCESS. `Pairs` gives pid, parent pid, pid, parent pid, ...
const SNAPSHOT = `[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct Entry {
	public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int priority; public uint flags;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string file; }
[DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
[DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool Process32FirstW(IntPtr snap, ref Entry e);
[DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool Process32NextW(IntPtr snap, ref Entry e);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
public static int[] Pairs() {
	var list = new System.Collections.Generic.List<int>();
	var e = new Entry(); e.size = (uint)Marshal.SizeOf(typeof(Entry));
	IntPtr s = CreateToolhelp32Snapshot(2, 0);
	if (s == new IntPtr(-1)) throw new System.ComponentModel.Win32Exception();
	try { if (Process32FirstW(s, ref e)) do { list.Add((int)e.pid); list.Add((int)e.parent); } while (Process32NextW(s, ref e)); }
	finally { CloseHandle(s); }
	return list.ToArray(); }`;

/**
 * The exit code of success. Not 0, because PowerShell without a console (Node
 * option `detached`) ends with 0 and runs nothing, measured on 2026-12-26.
 */
const DONE = 42;

/**
 * The PowerShell program. Exit code DONE: a snapshot shows no process of the tree.
 *
 * Windows uses process ids again. Three rules keep other programs safe:
 *   - The root must have started while `execute` started it. Exit code 3: another
 *     program has its id now.
 *   - Each other process must have started after its parent. Windows keeps the id
 *     of a parent that is gone, so an old program can point to an id that a new
 *     process of the tree has now.
 *   - The program holds a handle of each process from the check to its own end.
 *     Windows does not use an id again while a handle is open.
 * The program takes a new snapshot after each round, so it also finds a process
 * that the tree started in the meantime.
 */
const PROGRAM = `$ErrorActionPreference = 'Stop'
$root = ${"$"}{root}
$from = [DateTimeOffset]::FromUnixTimeMilliseconds(${"$"}{from}).LocalDateTime.AddSeconds(-1)
$to = [DateTimeOffset]::FromUnixTimeMilliseconds(${"$"}{to}).LocalDateTime.AddSeconds(1)
Add-Type -Namespace Hd -Name Snapshot -MemberDefinition '${SNAPSHOT}'
function Open-Held($id) {
	try { $process = [Diagnostics.Process]::GetProcessById($id); $null = $process.Handle; $null = $process.StartTime; return $process } catch { }
}
$held = @{}
$start = @{ $root = $from }
$first = Open-Held $root
if ($first) {
	if ($first.StartTime -lt $from -or $first.StartTime -gt $to) { exit 3 }
	$held[$root] = $first
	$start[$root] = $first.StartTime
} else {
	Start-Sleep -Milliseconds 100
	$there = $true
	try { $null = [Diagnostics.Process]::GetProcessById($root) } catch { $there = $false }
	if ($there) { exit 3 }
}
for ($round = 0; $round -lt 50; $round++) {
	$pairs = [Hd.Snapshot]::Pairs()
	do {
		$more = $false
		for ($i = 0; $i -lt $pairs.Length; $i += 2) {
			$id = $pairs[$i]
			$parent = $pairs[$i + 1]
			if ($start.ContainsKey($id) -or -not $start.ContainsKey($parent)) { continue }
			$process = Open-Held $id
			if (-not $process -or $process.StartTime -lt $start[$parent]) { continue }
			$held[$id] = $process
			$start[$id] = $process.StartTime
			$more = $true
		}
	} while ($more)
	$left = @($held.Values | Where-Object { -not $_.HasExited })
	if ($left.Count -eq 0) { exit ${DONE} }
	foreach ($process in $left) { try { $process.Kill() } catch { } }
	Start-Sleep -Milliseconds 100
}
exit 1`;

/**
 * The command that stops the tree of `root`.
 *
 * @param {number} root  Process id of the direct child.
 * @param {{ from: number, to: number }} started  The time before and after its start (ms).
 * @returns {{ command: string, args: string[], env: object, detached: boolean, done: number }}
 *   How to start it, and the exit code that means success.
 */
export function snapshotStop(root, started, env = process.env) {
	const values = { root, from: started.from, to: started.to };
	const program = PROGRAM.replace(/\$\{(root|from|to)\}/g, (_, name) => String(Math.trunc(Number(values[name]))));
	// A caller in PowerShell 7 passes its module path on. Windows PowerShell then loads the wrong `Add-Type`.
	const clean = Object.fromEntries(Object.entries(env).filter(([name]) => name.toLowerCase() !== "psmodulepath"));
	const args = ["-NoProfile", "-NonInteractive", "-Command", program];
	return { command: powershellPath(env), args, env: clean, detached: false, done: DONE };
}
