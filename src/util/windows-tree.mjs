// Stop a process tree on Windows with process snapshots.
//
// Why not `taskkill /T`: it makes one process list and kills later, so a helper
// that starts in between runs on. And it reads the list from WMI: on a very loaded
// machine that query is cancelled after about 30 seconds ("ERROR: Call cancelled",
// measured on 2026-12-26), and taskkill stops nothing. The Toolhelp snapshot of
// kernel32 is fast, so this program can look again after each round. Node cannot
// call it without native code, so the PowerShell that is part of Windows does it.
//
// Why not only this way: a policy can forbid `Add-Type`, and PowerShell can start
// slowly. So `killTree` keeps taskkill as the fallback.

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

/** Exit code: another program has the id of the root now. A stop by that id would hit it. */
export const FOREIGN_ID = 3;

/** Exit code: after all rounds, processes of the tree still run. */
export const STILL_THERE = 4;

/**
 * The PowerShell program. Exit code DONE: a snapshot shows no process of the tree.
 * Exit code 1 is an error of PowerShell itself, for example a policy.
 *
 * Windows uses process ids again. Four rules keep other programs safe:
 *   - The root must have started while `execute` started it. Else the exit code is
 *     FOREIGN_ID.
 *   - Each other process must have started after its parent. Windows keeps the id
 *     of a parent that is gone, so an old program can point to an id that a new
 *     process of the tree has now. When the root is already gone, its children must
 *     have started before the program saw that. Later, the id can have a new owner.
 *     The watchdog starts this program some time after the end of the root. It gives
 *     the time of that end in HD_ROOT_END (milliseconds), and the earlier time counts.
 *   - A process can end between the snapshot and the open, and its id can get a new
 *     owner. So a second snapshot, after the open, must not show another parent.
 *   - The program holds a handle of each process from the check to its own end.
 *     Windows does not use an id again while a handle is open.
 * The program takes a new snapshot after each round, so it also finds a process
 * that the tree started in the meantime.
 *
 * The times are UTC: in the hour after the end of daylight saving time, a local
 * time makes a child older than its parent.
 *
 * A child that this user cannot open is not stopped. When it stays in the list for
 * ten rounds, the exit code is STILL_THERE. One round is not enough: a process that
 * ends just now is in the list and cannot be opened. PowerShell gives `$null`, and no
 * error, for the handle of such a process. So `Open-Held` compares with `$null`.
 */
const PROGRAM = `$ErrorActionPreference = 'Stop'
$root = ${"$"}{root}
$from = [DateTimeOffset]::FromUnixTimeMilliseconds(${"$"}{from}).UtcDateTime.AddSeconds(-1)
$to = [DateTimeOffset]::FromUnixTimeMilliseconds(${"$"}{to}).UtcDateTime.AddSeconds(1)
Add-Type -Namespace Hd -Name Snapshot -MemberDefinition '${SNAPSHOT}'
function Open-Held($id) {
	try { $process = [Diagnostics.Process]::GetProcessById($id); if ($null -ne $process.Handle -and $null -ne $process.StartTime) { return $process } } catch { }
}
function Get-Start($process) { return $process.StartTime.ToUniversalTime() }
$held = @{}
$start = @{ $root = $from }
$rootEnd = [DateTime]::MaxValue
$blockedRounds = 0
$first = Open-Held $root
if ($first) {
	if ((Get-Start $first) -lt $from -or (Get-Start $first) -gt $to) { exit ${FOREIGN_ID} }
	$held[$root] = $first
	$start[$root] = Get-Start $first
} else {
	Start-Sleep -Milliseconds 100
	$there = $true
	try { $null = [Diagnostics.Process]::GetProcessById($root) } catch { $there = $false }
	if ($there) { exit ${FOREIGN_ID} }
	$rootEnd = [DateTime]::UtcNow
	if ($env:HD_ROOT_END) {
		$given = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$env:HD_ROOT_END).UtcDateTime
		if ($given -lt $rootEnd) { $rootEnd = $given }
	}
}
for ($round = 0; $round -lt 50; $round++) {
	$pairs = [Hd.Snapshot]::Pairs()
	do {
		$more = $false
		$blocked = 0
		$opened = @{}
		for ($i = 0; $i -lt $pairs.Length; $i += 2) {
			$id = $pairs[$i]
			$parent = $pairs[$i + 1]
			if ($start.ContainsKey($id) -or -not $start.ContainsKey($parent)) { continue }
			$process = Open-Held $id
			if (-not $process) { $blocked++; continue }
			$began = Get-Start $process
			if ($began -lt $start[$parent] -or ($parent -eq $root -and $began -gt $rootEnd)) { continue }
			$opened[$id] = @($process, $parent, $began)
		}
		if ($opened.Count -eq 0) { continue }
		$pairs = [Hd.Snapshot]::Pairs()
		for ($i = 0; $i -lt $pairs.Length; $i += 2) {
			$id = $pairs[$i]
			if ($opened.ContainsKey($id) -and $opened[$id][1] -ne $pairs[$i + 1]) { $opened.Remove($id) }
		}
		foreach ($id in $opened.Keys) {
			$held[$id] = $opened[$id][0]
			$start[$id] = $opened[$id][2]
			$more = $true
		}
	} while ($more)
	$left = @($held.Values | Where-Object { -not $_.HasExited })
	if ($left.Count -eq 0) {
		if ($blocked -eq 0) { exit ${DONE} }
		if (++$blockedRounds -ge 10) { exit ${STILL_THERE} }
	}
	foreach ($process in $left) { try { $process.Kill() } catch { } }
	Start-Sleep -Milliseconds 100
}
exit ${STILL_THERE}`;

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
