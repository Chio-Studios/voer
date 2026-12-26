import { nativeImage, webContents, type NativeImage, type Rectangle, type WebContents } from 'electron';
import { KEYS, type KeyName } from './preview-keys.ts';

/** Last page change; `requested` is the address before a redirect. */
export interface Landing {
    requested: string;
    url: string;
    at: number;
}

export interface PagePicture {
    data: string;
    mimeType: string;
}

/** The web page in a preview. As an interface, because it only exists in Electron. */
export interface PreviewPage {
    url(): string;
    isLoading(): boolean;
    isGone(): boolean;
    /** Empty as long as the page responds. */
    failure(): string;
    landing(): Landing;
    log(): string[];
    /** Reports every page change; `isNew` means the old page is gone along with its marks. */
    onMove(listener: (isNew: boolean) => void): void;
    /** Runs source text in a world of its own, separate from the page's code. */
    run(code: string): Promise<unknown>;
    /** Command of the DevTools protocol. */
    send(method: string, input?: Record<string, unknown>): Promise<unknown>;
    press(key: KeyName): void;
    capture(area?: Rectangle): Promise<PagePicture>;
    /** Answers questions from the page (`confirm`) itself in the meantime, otherwise everything would stand still. */
    answering(isAccepted: boolean, work: () => Promise<void>): Promise<string[]>;
}

const WORLD = 1047;
const MAX_LOG = 400;
const PATIENCE = 12_000;
/** Claude shrinks larger pictures anyway. */
const MAX_EDGE = 1568;
const MAX_PNG = 1_200_000;

function inTime<T>(work: Promise<T>, what: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} takes too long. Is the page visible in the preview?`)), PATIENCE);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function packed(image: NativeImage): PagePicture {
    const { width, height } = image.getSize();
    const shrink = Math.min(1, MAX_EDGE / Math.max(width, height));
    const small = shrink < 1 ? image.resize({ width: Math.round(width * shrink), quality: 'best' }) : image;
    const png = small.toPNG();
    return png.length <= MAX_PNG ? { data: png.toString('base64'), mimeType: 'image/png' } : { data: small.toJPEG(85).toString('base64'), mimeType: 'image/jpeg' };
}

let pressing = 0;

class ElectronPage implements PreviewPage {
    private readonly contents: WebContents;
    private last: Landing = { requested: '', url: '', at: 0 };
    private requested = '';
    private path = '';
    private problem = '';
    private lines: string[] = [];
    private moved: (isNew: boolean) => void = () => undefined;

    constructor(contents: WebContents) {
        this.contents = contents;
        contents.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
            if (!isMainFrame || isSameDocument) return;
            this.requested = url;
            this.problem = '';
            this.lines = [];
        });
        contents.on('did-navigate', (_event, url) => this.land(url, true));
        contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
            if (!isMainFrame) return;
            this.requested = url;
            this.land(url, new URL(url).pathname !== this.path);
        });
        contents.on('did-fail-load', (_event, code, text, url, isMainFrame) => {
            // -3 only means that a newer page has replaced the old one.
            if (!isMainFrame || code === -3) return;
            this.problem = text || `Error ${code}`;
            this.last = { requested: this.requested || url, url, at: Date.now() };
        });
        contents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
            this.lines = [...this.lines, `[${level}] ${message.slice(0, 1500)}${level === 'error' && sourceId ? ` (${sourceId.slice(-120)}:${lineNumber})` : ''}`].slice(-MAX_LOG);
        });
    }

    private land(url: string, isNew: boolean): void {
        this.last = { requested: this.requested || url, url, at: Date.now() };
        this.path = new URL(url).pathname;
        this.moved(isNew);
    }

    url = () => this.contents.getURL();
    isLoading = () => this.contents.isLoadingMainFrame();
    isGone = () => this.contents.isDestroyed();
    failure = () => this.problem;
    landing = () => this.last;
    log = () => this.lines;
    onMove = (listener: (isNew: boolean) => void) => void (this.moved = listener);

    run(code: string): Promise<unknown> {
        return inTime(this.contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]), 'The answer of the page');
    }

    async send(method: string, input: Record<string, unknown> = {}): Promise<unknown> {
        const { debugger: tools } = this.contents;
        if (!tools.isAttached()) {
            tools.attach('1.3');
            // The keyboard stays with the human, the page should still behave as if it had been clicked.
            await tools.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
        }
        return inTime(tools.sendCommand(method, input), 'The input');
    }

    /**
     * Goes straight to this page. Through the DevTools protocol the key would arrive wherever the keyboard currently is:
     * in the terminal, even an Enter.
     */
    press(key: KeyName): void {
        const [keyCode, sign] = KEYS[key];
        pressing = this.contents.id;
        this.contents.sendInputEvent({ type: sign ? 'keyDown' : 'rawKeyDown', keyCode });
        if (sign) this.contents.sendInputEvent({ type: 'char', keyCode: sign });
        this.contents.sendInputEvent({ type: 'keyUp', keyCode });
        pressing = 0;
    }

    async capture(area?: Rectangle): Promise<PagePicture> {
        const image = await inTime(area ? this.contents.capturePage(area) : this.contents.capturePage(), 'The picture');
        if (image.isEmpty()) throw new Error('The picture is empty. Is the page visible in the preview?');
        return packed(nativeImage.createFromBuffer(image.toPNG()));
    }

    async answering(isAccepted: boolean, work: () => Promise<void>): Promise<string[]> {
        const dialogs: string[] = [];
        const { debugger: tools } = this.contents;
        const answer = (_event: unknown, method: string, input: { type?: string; message?: string }) => {
            if (method !== 'Page.javascriptDialogOpening') return;
            const accept = isAccepted || input.type === 'alert' || input.type === 'beforeunload';
            dialogs.push(`${input.type}: “${String(input.message).slice(0, 300)}”, ${accept ? 'confirmed' : 'cancelled'}`);
            void tools.sendCommand('Page.handleJavaScriptDialog', { accept }).catch(() => undefined);
        };
        await this.send('Page.enable');
        tools.on('message', answer);
        try {
            await work();
        } finally {
            tools.off('message', answer);
            if (!this.isGone()) await this.send('Page.disable').catch(() => undefined);
        }
        return dialogs;
    }
}

/** The app's shortcuts only apply to keys pressed by a human. */
export const isPressedByClaude = (id: number) => pressing === id;

const pages = new Map<number, PreviewPage>();

/** Listen from the very beginning, otherwise the first page change and the first console lines are missing. */
export function trackPreview(contents: WebContents): void {
    const { id } = contents;
    pages.set(id, new ElectronPage(contents));
    contents.once('destroyed', () => pages.delete(id));
}

export const previewPage = (id: number): PreviewPage | undefined => (webContents.fromId(id) ? pages.get(id) : undefined);
