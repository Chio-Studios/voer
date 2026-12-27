import type { Mail, MailState } from '../../shared/desk.ts';
import { run } from '../lib/run.ts';
import { platform } from '../platform/index.ts';
import { t } from '../../texts/index.ts';

const FRESH = 10 * 60_000;
const MOST = 60;

/** Reads “• Sender: Subject” per line, with “── Account ──” in between and errors starting with “✗”. */
export function parseMails(output: string): Pick<MailState, 'mails' | 'errors'> {
    const mails: Mail[] = [];
    const errors: string[] = [];
    let account = '';
    for (const line of output.split('\n').map((entry) => entry.trim())) {
        const head = /^──\s*(\S+)/.exec(line);
        const mail = /^•\s*(.+?):\s+(.*)$/.exec(line);
        if (head) account = head[1] ?? '';
        else if (line.startsWith('✗')) errors.push(`${account}: ${line.slice(1).trim()}`);
        else if (mail) mails.push({ account, from: mail[1] ?? '', subject: mail[2] ?? '' });
    }
    return { mails: mails.slice(0, MOST), errors };
}

/** Unread mail from the person's own command. The app knows neither mailbox nor password. */
export class Mails {
    private readonly command: () => string;
    private last: { command: string; state: MailState } | undefined;

    constructor(command: () => string) {
        this.command = command;
    }

    async read(isForced: boolean): Promise<MailState> {
        const command = this.command();
        if (!command) return { isOn: false, mails: [], errors: [], at: 0 };
        if (!isForced && this.last?.command === command && Date.now() - this.last.state.at < FRESH) return this.last.state;
        const { file, args } = platform.shell.line(command);
        const output = await run(file, args, { timeout: 120_000 }).catch(() => {
            throw new Error(t.app.theCommandForMailFailed);
        });
        const state = { isOn: true, ...parseMails(output), at: Date.now() };
        this.last = { command, state };
        return state;
    }
}
