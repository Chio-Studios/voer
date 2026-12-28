import { app, Notification } from 'electron';
import type { Order } from '../../shared/devices.ts';
import type { NewIssue } from '../../shared/github.ts';
import type { SessionSummary, Snapshot } from '../../shared/types.ts';
import { issueNotes } from '../github/issues.ts';
import { LimitWatch } from './limits.ts';
import { watchResult, watchTitle } from '../../shared/watch-words.ts';
import type { Watch } from '../../shared/watches.ts';
import { waitingAmount } from './waiting-amount.ts';
import type { Windows } from './windows.ts';
import { t } from '../../texts/index.ts';

/** Without a reference Electron clears a notification away, and clicking it no longer does anything. */
const open = new Set<Notification>();

function send(title: string, body: string, onClick?: () => void): void {
    if (!Notification.isSupported()) return;
    const note = new Notification({ title, body, silent: true });
    open.add(note);
    note.on('close', () => open.delete(note));
    note.on('click', () => {
        open.delete(note);
        onClick?.();
    });
    note.show();
}

export class Notices {
    private readonly limits = new LimitWatch();
    private readonly windows: Windows;

    constructor(windows: Windows) {
        this.windows = windows;
    }

    countWaiting(state: Pick<Snapshot, 'sessions' | 'remotes'>): void {
        app.setBadgeCount(waitingAmount(state));
    }

    attention(session: SessionSummary): void {
        if (this.windows.isFocused()) return;
        send(session.title, session.state === 'asks' ? t.app.isAskingYouSomething : t.app.isFinished, () => this.windows.show());
    }

    limit({ statuses, sessions }: Snapshot): void {
        const warning = this.limits.check(statuses, sessions) ?? this.limits.checkTeam(statuses, sessions);
        if (!warning) return;
        this.windows.emit('warning', `${warning.title}. ${warning.text}`);
        send(warning.title, warning.text);
    }

    /** Always both: in the app and as a macOS notification that is still there later. */
    newIssues(issues: NewIssue[]): void {
        const notes = issueNotes(issues);
        this.windows.emit('warning', notes.map(({ title, text }) => `${title}: ${text}`).join('\n'));
        for (const { title, text } of notes) {
            send(title, text, () => {
                this.windows.show();
                this.windows.main?.webContents.send('openGitHub', null);
            });
        }
    }

    /** Always both, like new issues: whoever watches something wants to know. */
    watchEnded(watch: Watch): void {
        const [title, text] = [watchTitle(watch), watchResult(watch)];
        this.windows.emit('warning', `${title}: ${text}`);
        send(title, text, () => this.windows.show());
    }

    /** Always both: what comes from another device should never go unnoticed here. */
    order({ deviceName, title, text, kind, refusal }: Order): void {
        const heading = refusal ? t.devices.orderRefused(deviceName, t.devices.orderReasons[refusal]) : kind === 'start' ? t.devices.orderStarted(deviceName, title) : t.devices.orderCame(deviceName, title);
        const words = text.replace(/\s+/g, ' ').slice(0, 160) + (text.length > 160 ? '…' : '');
        this.windows.emit('warning', words ? `${heading}: ${words}` : heading);
        send(heading, words, () => this.windows.show());
    }

    /** Always both: with this someone can do everything here. */
    visit(deviceName: string, title: string): void {
        const [heading, words] = [t.devices.visit(deviceName), t.devices.visitNote(title)];
        this.windows.emit('warning', `${heading}: ${words}`);
        send(heading, words, () => this.windows.show());
    }

    /** Files from another device wait, or have gone in. */
    files(heading: string, words: string): void {
        this.windows.emit('warning', `${heading}: ${words}`);
        send(heading, words, () => this.windows.show());
    }

    newVersion(version: string): void {
        send(t.app.newVersionIsThere(version), t.app.newVersionNote, () => this.windows.show());
    }

    fromApp(title: string, text: string): void {
        send(String(title).slice(0, 80), String(text).slice(0, 200), () => this.windows.show());
    }
}
