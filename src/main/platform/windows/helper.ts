import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { win32 } from 'node:path';

const ANSWER_WITHIN = 20_000;

export const systemFolder = () => win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
export const POWERSHELL = () => win32.join(systemFolder(), 'WindowsPowerShell\\v1.0\\powershell.exe');

/**
 * Starting PowerShell takes a good part of a second, too much for something asked every few seconds. So one keeps running and
 * answers line by line. It ends by itself as soon as its input closes. No double quotes in here, they would not survive the command line.
 */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$epoch = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)
while ($null -ne ($line = [Console]::In.ReadLine())) {
    $id, $what = $line.Split(' ')
    try {
        $found = switch ($what) {
            'processes' {
                Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate, Name, CommandLine, ExecutablePath, WorkingSetSize, KernelModeTime, UserModeTime | ForEach-Object {
                    $started = if ($_.CreationDate) { [long]($_.CreationDate.ToUniversalTime() - $epoch).TotalMilliseconds } else { 0 }
                    [pscustomobject]@{ pid = $_.ProcessId; ppid = $_.ParentProcessId; started = $started; name = $_.Name; line = $_.CommandLine; path = $_.ExecutablePath; memory = $_.WorkingSetSize; time = ($_.KernelModeTime + $_.UserModeTime) / 10000 }
                }
            }
            'listeners' { Get-NetTCPConnection -State Listen | ForEach-Object { [pscustomobject]@{ pid = $_.OwningProcess; port = $_.LocalPort } } }
            'drives' { Get-CimInstance Win32_LogicalDisk -Filter 'DriveType = 3' -Property DeviceID, FreeSpace, Size | ForEach-Object { [pscustomobject]@{ name = $_.DeviceID; free = $_.FreeSpace; total = $_.Size } } }
            'path' { [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
        }
        $answer = ConvertTo-Json -Compress -InputObject @($found)
        [Console]::Out.WriteLine($id + ' ' + $answer)
    } catch {
        [Console]::Out.WriteLine($id + ' !' + $_.Exception.Message.Replace([char]10, ' ').Replace([char]13, ' '))
    }
}
`;

type Question = 'processes' | 'listeners' | 'drives' | 'path';

interface Waiting {
    resolve: (value: unknown[]) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

let child: ChildProcessWithoutNullStreams | undefined;
let last = 0;
const waiting = new Map<number, Waiting>();

function settle(id: number, act: (entry: Waiting) => void): void {
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    clearTimeout(entry.timer);
    act(entry);
}

function readAnswer(line: string): void {
    const [, id = '', answer = ''] = /^(\d+) (.*)$/.exec(line) ?? [];
    settle(Number(id), ({ resolve, reject }) => {
        if (answer.startsWith('!')) return reject(new Error(answer.slice(1)));
        const value: unknown = JSON.parse(answer);
        resolve(Array.isArray(value) ? value : [value]);
    });
}

function start(): ChildProcessWithoutNullStreams {
    const made = spawn(POWERSHELL(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true });
    const end = (error: Error) => {
        if (child !== made) return;
        child = undefined;
        for (const id of [...waiting.keys()]) settle(id, ({ reject }) => reject(error));
    };
    made.on('error', end);
    made.stdin.on('error', end);
    made.on('exit', (code) => end(new Error(`PowerShell has ended (${code}).`)));
    createInterface({ input: made.stdout }).on('line', readAnswer);
    made.stderr.resume();
    return made;
}

export function ask(what: Question): Promise<unknown[]> {
    child ??= start();
    const id = ++last;
    const { stdin } = child;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => settle(id, (entry) => entry.reject(new Error(`PowerShell does not answer: ${what}`))), ANSWER_WITHIN);
        waiting.set(id, { resolve, reject, timer });
        stdin.write(`${id} ${what}\n`);
    });
}

export function stopHelper(): void {
    child?.stdin.end();
    child = undefined;
}
