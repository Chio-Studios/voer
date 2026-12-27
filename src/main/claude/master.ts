import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { ChatMessage, OpenTerminal, SessionSummary } from '../../shared/types.ts';
import { projectName, repoOf } from '../projects/git.ts';
import { t } from '../../texts/index.ts';

const MAX_PROMPT = 20_000;
const READ_MESSAGES = 12;
const READ_TEXT = 1500;
const COLUMNS = 150;
const ROWS = 45;

/** What the master needs from the app to oversee and lead other sessions. */
export interface MasterAccess {
    sessions: () => SessionSummary[];
    terminals: () => OpenTerminal[];
    messages: (sessionId: string) => Promise<ChatMessage[]>;
    /** Arrives as soon as Claude Code is ready there. */
    deliver: (terminalId: string, text: string, isSent: boolean) => void;
    startClaude: (project: string, draft: string, isSent: boolean) => OpenTerminal;
    /** Starts a paused window without it having to be visible. */
    wake: (terminalId: string, columns: number, rows: number) => void;
    projectRoots: () => string[];
    ownerName: () => string;
    /** What the person calls the master, so that sessions know who is writing. */
    title: () => string;
    /** Hints from other sessions, afterwards they count as read. */
    takeHints: () => string;
}

const STATES: Record<SessionSummary['state'], string> = { busy: 'working', asks: 'waiting for a decision', done: 'finished, not looked at yet', ready: 'ready', paused: 'paused', ended: 'ended' };
const oneLine = (text: string, most: number) => text.replace(/\s+/g, ' ').trim().slice(0, most);

export class Master {
    private readonly access: MasterAccess;

    constructor(access: MasterAccess) {
        this.access = access;
    }

    list(): string {
        return [this.openSessions(), this.access.takeHints()].filter(Boolean).join('\n\n');
    }

    private openSessions(): string {
        const all = this.access.sessions();
        const own = this.access.terminals().find((terminal) => terminal.role === 'master')?.sessionId;
        const open = all.filter((session) => session.state !== 'ended' && !session.lead && session.id !== own);
        if (open.length === 0) return 'No other session is open right now.';
        return open
            .map((session) => {
                const workers = all.filter((entry) => entry.lead === session.id).map((worker) => `    - worker ${worker.title}: ${STATES[worker.state]}${worker.lastStep ? `, last “${oneLine(worker.lastStep, 100)}”` : ''}`);
                const place = session.repos.map((repo) => projectName(repo).name).slice(0, 3).join(', ');
                const reach = session.terminalId ? '' : ' (runs outside Vör, read only)';
                return [`- ${session.title} [${session.id}]${reach}`, `    Project: ${place || 'none'}. State: ${STATES[session.state]}. Last: ${oneLine(session.state === 'busy' ? session.lastStep : session.lastText, 220)}`, ...workers].join('\n');
            })
            .join('\n');
    }

    async read(target: string): Promise<string> {
        const session = this.find(target);
        const messages = await this.access.messages(session.id);
        const shown = messages.slice(-READ_MESSAGES).map(({ from, text }) => `[${from === 'user' ? 'Input' : 'Claude'}] ${text.trim().slice(0, READ_TEXT)}`);
        return `${session.title}, ${STATES[session.state]}. Latest messages:\n\n${shown.join('\n\n') || 'Nothing said yet.'}`;
    }

    /** Writes into another session. Only a human answers an open question, not even by accident otherwise. */
    send(target: string, prompt: string, isSent: boolean): string {
        const session = this.find(target);
        const text = prompt.trim().slice(0, MAX_PROMPT);
        if (!text) throw new Error('The text is missing.');
        const terminal = this.access.terminals().find((entry) => entry.id === session.terminalId);
        if (!terminal) throw new Error(session.lead ? 'You only reach a worker through its lead.' : 'This session does not run in Vör, nothing can be entered there.');
        if (terminal.role === 'master') throw new Error('That is you.');
        if (session.state === 'asks' || session.hasOpenQuestion) throw new Error(`“${session.title}” is waiting for a decision. Tell ${this.access.ownerName()}, you may not answer it.`);
        this.access.deliver(terminal.id, t.sessions.fromTheMaster(this.access.title(), text), isSent);
        if (!terminal.running) {
            this.access.wake(terminal.id, COLUMNS, ROWS);
            return `“${session.title}” was paused and is starting now. ${isSent ? 'The text is sent' : 'The text is put into the input'} as soon as it is ready.`;
        }
        if (!isSent) return `Now in the input of “${session.title}”, ${this.access.ownerName()} has to send it.`;
        return session.state === 'busy' ? `Sent to “${session.title}”. It is still working and reads it as soon as it can.` : `Sent to “${session.title}”.`;
    }

    /** `isExtra`: even if a session is already open in the project. */
    start(folder: string, prompt: string, isSent: boolean, isExtra = false): string {
        const path = resolve(folder.trim());
        const isInside = this.access.projectRoots().some((root) => path.startsWith(root + sep));
        if (!isInside || !existsSync(path)) throw new Error(`${path} does not exist or is outside the project folders. Create the folder first.`);
        if (repoOf(path) !== path) throw new Error(`${path} is not a Git repo of its own. Create it first with “git init”.`);
        const open = isExtra ? undefined : this.openIn(path);
        if (open) throw new Error(`“${open.title}” is already open in ${projectName(path).name} [${open.id}], ${STATES[open.state]}. Send the task there with send_to_session, or deliberately start a second one with extra: true.`);
        const text = prompt.trim().slice(0, MAX_PROMPT);
        const terminal = this.access.startClaude(path, text, isSent && text !== '');
        this.access.wake(terminal.id, COLUMNS, ROWS);
        return `New session for ${projectName(path).name} started [${terminal.sessionId}]${text ? (isSent ? ', the task is sent in a moment' : ', the task is in the input') : ''}.`;
    }

    private openIn(path: string): SessionSummary | undefined {
        const ids = this.access.terminals().filter((terminal) => terminal.kind === 'claude' && terminal.role !== 'master' && (terminal.project ?? terminal.cwd) === path).map((terminal) => terminal.sessionId);
        return this.access.sessions().find((session) => ids.includes(session.id));
    }

    private find(target: string): SessionSummary {
        const wanted = target.trim().toLowerCase();
        const open = this.access.sessions().filter((session) => session.state !== 'ended');
        const byId = open.find((session) => session.id === wanted);
        const byTitle = open.filter((session) => session.title.toLowerCase() === wanted);
        const [found] = byId ? [byId] : byTitle;
        if (!found) throw new Error('This session is not open on this computer. list_sessions names all of them with their id. For one on another device also pass device.');
        if (!byId && byTitle.length > 1) throw new Error('Several sessions have this name, use the id from list_sessions.');
        return found;
    }
}
