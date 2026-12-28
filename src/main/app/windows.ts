import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, screen, type BrowserWindowConstructorOptions, type IpcMainInvokeEvent, type WebContents } from 'electron';
import type { Events } from '../../shared/api.ts';
import type { DetachableKind, Settings } from '../../shared/types.ts';
import { guard } from '../preview/preview-guard.ts';
import { centerButtons, frameOptions, paintButtons } from './frame.ts';
import type { Rectangle } from './store.ts';
import { t } from '../../texts/index.ts';

const TITLES: Record<DetachableKind, string> = { get diff() { return t.app.diff; }, get preview() { return t.app.preview; } };

/** Only from the source folder, otherwise a foreign page could get the whole interface. */
export const devUrl = app.isPackaged ? undefined : process.env.VOER_DEV_URL;
const pageUrl = devUrl ?? pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href;

interface WindowsDeps {
    settings: () => Settings;
    bounds: (name: string) => Rectangle | undefined;
    saveBounds: (name: string, bounds: Rectangle) => void;
    mayClose: (window: BrowserWindow) => boolean;
    onFocus: () => void;
    onDetachedClosed: (kind: DetachableKind) => void;
}

/** The main window and the detached parts, each in its own window. */
export class Windows {
    main: BrowserWindow | undefined;
    private readonly detached = new Map<DetachableKind, BrowserWindow>();
    private readonly deps: WindowsDeps;

    constructor(deps: WindowsDeps) {
        this.deps = deps;
    }

    all(): BrowserWindow[] {
        return [this.main, ...this.detached.values()].filter((entry) => entry !== undefined).filter((entry) => !entry.isDestroyed());
    }

    emit<K extends keyof Events>(name: K, payload: Events[K]): void {
        for (const target of this.all()) target.webContents.send(name, payload);
    }

    isFocused(): boolean {
        return this.all().some((entry) => entry.isFocused());
    }

    owns(contents: WebContents | null): boolean {
        return contents !== null && this.all().some((entry) => entry.webContents === contents);
    }

    /** Only our own interface may talk to the main process, never a page in the preview. */
    isOwnPage(event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>): boolean {
        return this.all().some((entry) => event.sender === entry.webContents && event.senderFrame === entry.webContents.mainFrame);
    }

    show(kind?: DetachableKind): void {
        (kind ? this.detached.get(kind) : this.main)?.show();
    }

    centerButtons(barHeight: number): void {
        if (!Number.isFinite(barHeight)) return;
        centerButtons(this.main, barHeight, this.deps.settings().theme);
    }

    openMain(): void {
        const created = this.open('main', '', screen.getPrimaryDisplay().workArea, { minWidth: 900, minHeight: 560 });
        this.main = created;
        created.on('focus', () => this.deps.onFocus());
        created.on('close', (event) => {
            if (!this.deps.mayClose(created)) event.preventDefault();
        });
        created.on('closed', () => {
            this.main = undefined;
            for (const entry of [...this.detached.values()]) entry.destroy();
        });
    }

    /** Opens and closes the detached windows until they match the settings. */
    arrange({ detached: wanted, textScale, theme }: Settings): void {
        for (const kind of wanted) {
            if (this.detached.has(kind)) continue;
            const created = this.open(kind, `#${kind}`, this.roomFor(kind), { minWidth: 360, minHeight: 320, title: TITLES[kind] });
            this.detached.set(kind, created);
            created.on('closed', () => {
                this.detached.delete(kind);
                // When the main window closes, the others should be back at the next start.
                if (this.main) this.deps.onDetachedClosed(kind);
            });
        }
        for (const [kind, entry] of this.detached) if (!wanted.includes(kind)) entry.close();
        for (const entry of this.all()) entry.webContents.setZoomFactor(textScale);
        paintButtons(this.all(), theme);
    }

    private open(name: string, hash: string, fallback: Rectangle, more: BrowserWindowConstructorOptions): BrowserWindow {
        const created = new BrowserWindow({
            ...this.placeFor(name, fallback),
            show: !process.env.VOER_HIDDEN,
            ...more,
            ...frameOptions(this.deps.settings().theme),
            webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
        });
        guard(created, pageUrl);
        created.webContents.on('did-finish-load', () => created.webContents.setZoomFactor(this.deps.settings().textScale));
        // On the Mac `hide` and `show` also come when other windows cover it completely.
        const tell = (isInSight: boolean) => void (!created.isDestroyed() && !created.webContents.isDestroyed() && created.webContents.send('inSight', isInSight));
        created.on('hide', () => tell(false)).on('minimize', () => tell(false)).on('show', () => tell(true)).on('restore', () => tell(true));
        created.on('close', () => this.deps.saveBounds(name, created.getNormalBounds()));
        // Tests should not have to wait for the intro.
        const isStill = process.env.VOER_HIDDEN && !process.env.VOER_INTRO;
        void created.loadURL(pageUrl + (hash || (isStill ? '#still' : '')));
        return created;
    }

    /** The remembered place, if that screen is still connected. */
    private placeFor(name: string, fallback: Rectangle): Rectangle {
        const saved = this.deps.bounds(name);
        if (!saved) return fallback;
        const { workArea } = screen.getDisplayMatching(saved);
        const width = Math.min(saved.x + saved.width, workArea.x + workArea.width) - Math.max(saved.x, workArea.x);
        const height = Math.min(saved.y + saved.height, workArea.y + workArea.height) - Math.max(saved.y, workArea.y);
        return width > 200 && height > 120 ? saved : fallback;
    }

    /** A second screen is the best place, otherwise offset above the main window. */
    private roomFor(kind: DetachableKind): Rectangle {
        const own = this.main ? screen.getDisplayMatching(this.main.getBounds()) : screen.getPrimaryDisplay();
        const other = screen.getAllDisplays().find((display) => display.id !== own.id);
        const { x, y, width, height } = (other ?? own).workArea;
        const isShared = other === undefined || this.detached.size > 0;
        if (!isShared) return { x, y, width, height };
        return { x: kind === 'preview' ? x + Math.round(width / 2) : x, y, width: Math.round(width / 2), height };
    }
}
