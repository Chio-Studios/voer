import type { ConsoleSource, Snapshot } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';

const GIVEN_LINES = 60;

interface Place {
    repos: string[];
    sessionId: string | undefined;
    /** Port of the page currently visible. */
    port: number | undefined;
}

/** Where output can come from: first the server of the shown page, then whatever belongs to the session or project. */
export function consoleSources({ shells, terminals, services }: Pick<Snapshot, 'shells' | 'terminals' | 'services'>, { repos, sessionId, port }: Place): ConsoleSource[] {
    const near = new Set(services.filter((service) => repos.includes(service.repo)).map((service) => service.port));
    const rank = (ports: number[]) => (port !== undefined && ports.includes(port) ? 0 : 1);
    const fromShells = shells
        .filter((shell) => shell.output && (shell.sessionId === sessionId || shell.ports.some((entry) => near.has(entry) || entry === port)))
        .map((shell) => ({ rank: rank(shell.ports), source: { kind: 'shell' as const, id: String(shell.pid), label: `${shell.label}${shell.ports.length ? ` :${shell.ports.join(' :')}` : ''}` } }));
    const fromTerminals = terminals
        .filter((terminal) => terminal.kind === 'shell' && terminal.running && terminal.project !== undefined && repos.includes(terminal.project))
        .map((terminal) => ({ rank: 1, source: { kind: 'terminal' as const, id: terminal.id, label: terminal.title } }));
    return [...fromShells, ...fromTerminals].sort((a, b) => a.rank - b.rank).map(({ source }) => source);
}

export function consoleText(label: string, lines: string[]): string {
    return t.lib.outputOf(label, lines.slice(-GIVEN_LINES).join('\n').trim());
}
