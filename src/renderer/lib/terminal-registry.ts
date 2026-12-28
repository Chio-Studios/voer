import { isRemoteTerminal, MOST_FILE_SIZE } from '../../shared/devices.ts';
import { system, type System } from '../../shared/platform.ts';
import { withoutAnswers, type TerminalSize } from '../../shared/terminal.ts';
import { appKey } from './keys.ts';
import { terminalContrast, type ThemeSet } from '../../shared/themes.ts';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { type ILinkHandler, Terminal, type ITheme } from '@xterm/xterm';
import { api, errorText } from './api.ts';
import { notice } from './store.ts';
import { t } from '../../texts/index.ts';

interface Entry {
    terminal: Terminal;
    fit: FitAddon;
    element: HTMLDivElement;
    webgl?: WebglAddon;
    started: boolean;
    /** What would fit here at the chosen text size. */
    wanted?: TerminalSize;
    /** Another device determines the size, here everything is shown just as large as it fits. */
    given: TerminalSize | undefined;
    /** Parts of an earlier output that are still being drawn. */
    replays: number;
}

const entries = new Map<string, Entry>();
let fontSize = 13;
/** Where someone last typed, the master does not count. */
let lastFocused = '';
const SMALLEST_FONT = 5;
/** Terminals of other devices that stay drawn after leaving them. */
const KEPT_REMOTES = 6;
const APP_KEYS = /^[0-9degjkltw,+=-]$/;

let contrast = 1;

const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function themeNow(): ITheme {
    return {
        background: color('--bg'),
        foreground: color('--fg'),
        cursor: color('--accent'),
        cursorAccent: color('--bg'),
        selectionBackground: color('--strong'),
        black: color('--term-black'),
        brightBlack: color('--term-bright-black'),
        red: color('--term-red'),
        brightRed: color('--term-bright-red'),
        green: color('--term-green'),
        brightGreen: color('--term-bright-green'),
        yellow: color('--term-yellow'),
        brightYellow: color('--term-bright-yellow'),
        blue: color('--term-blue'),
        brightBlue: color('--term-bright-blue'),
        magenta: color('--term-magenta'),
        brightMagenta: color('--term-bright-magenta'),
        cyan: color('--term-cyan'),
        brightCyan: color('--term-bright-cyan'),
        white: color('--term-white'),
        brightWhite: color('--term-bright-white'),
    };
}

/** Drawn once more. Whatever it asks was answered long ago, so xterm must not answer again. */
function replay(entry: Entry, data: string, onDrawn?: () => void): void {
    entry.replays++;
    entry.terminal.write(data, () => {
        entry.replays--;
        onDrawn?.();
    });
}

api.on('terminalData', ({ id, data, isReplay, got }) => {
    const entry = entries.get(id);
    const onDrawn = got === undefined ? undefined : () => void api.request('terminalDrawn', id, got);
    if (entry && isReplay) replay(entry, data, onDrawn);
    else entry?.terminal.write(data, onDrawn);
});

api.on('terminalReset', ({ id, windowsBuild }) => {
    const terminal = entries.get(id)?.terminal;
    if (!terminal) return;
    // Lines wrap differently in a terminal of Windows, and that is decided over there.
    terminal.options.windowsPty = windowsBuild ? { backend: 'conpty', buildNumber: windowsBuild } : {};
    terminal.reset();
});

api.on('terminalSize', ({ id, cols, rows, isForeign }) => {
    const entry = entries.get(id);
    if (!entry) return;
    entry.given = isForeign ? { cols, rows } : undefined;
    // Nobody sees it right now, but what arrives still has to be drawn at the right width.
    if (!entry.element.isConnected) return entry.terminal.resize(cols, rows);
    layout(id, entry);
});

/** A path as one word of the command line. */
export const asWord = (path: string, on: System = system()) => (on !== 'windows' ? path.replace(/([^\p{L}\p{N}_./@-])/gu, '\\$1') : /[^\p{L}\p{N}_.\\/:@-]/u.test(path) ? `"${path}"` : path);

/**
 * On Windows Ctrl+C copies if something is selected, otherwise it reaches the shell. Ctrl+V pastes. Both also with Shift.
 * `true`: the terminal has nothing more to do with this key.
 */
function useClipboard(terminal: Terminal, event: KeyboardEvent): boolean {
    if (!event.ctrlKey || event.altKey || event.metaKey) return false;
    const key = event.key.toLowerCase();
    // Left to the browser, it becomes the same `paste` as from a menu, with images and files.
    if (key === 'v') return true;
    if (key !== 'c' || !(terminal.hasSelection() || event.shiftKey)) return false;
    event.preventDefault();
    if (event.type !== 'keydown' || !terminal.hasSelection()) return true;
    void navigator.clipboard.writeText(terminal.getSelection()).catch((error: unknown) => notice(errorText(error)));
    terminal.clearSelection();
    return true;
}

/** Pastes files as paths; Claude Code turns an image path into an attachment itself. An image without a file is saved first. */
async function insertFiles(id: string, terminal: Terminal, files: File[]): Promise<void> {
    if (isRemoteTerminal(id)) return sendFiles(id, terminal, files);
    try {
        const paths = await Promise.all(files.map(async (file) => api.pathOf(file) || api.request('saveImage', await file.arrayBuffer(), file.type)));
        // Pasted one by one, Claude Code recognizes every image by itself.
        for (const path of paths) terminal.paste(`${asWord(path)} `);
    } catch (error) {
        notice(errorText(error));
    }
}

/** Another computer cannot read a path from here, so the file goes there first. */
async function sendFiles(id: string, terminal: Terminal, files: File[]): Promise<void> {
    for (const file of files) {
        try {
            if (file.size > MOST_FILE_SIZE) throw new Error(t.devices.fileTooLarge(file.name));
            const data = await file.arrayBuffer().catch(() => Promise.reject(new Error(t.devices.fileFailed(file.name))));
            const { path, system: on } = await api.request('sendFile', id, file.name, data);
            terminal.paste(`${asWord(path, on)} `);
        } catch (error) {
            notice(errorText(error));
        }
    }
}

/** xterm counts cells in unscaled pixels. In a window zoomed out a little, the mouse would otherwise hit the wrong place. */
function straighten(event: MouseEvent): void {
    const screen = event.isTrusted && event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelector<HTMLElement>('.xterm-screen') : null;
    if (!screen || !event.target) return;
    const { left, top, width } = screen.getBoundingClientRect();
    const scale = width / screen.offsetWidth;
    if (!(scale > 0) || Math.abs(scale - 1) < 0.001) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    const { type, bubbles, cancelable, detail, button, buttons, altKey, ctrlKey, metaKey, shiftKey } = event;
    event.target.dispatchEvent(new MouseEvent(type, { bubbles, cancelable, composed: true, view: window, detail, button, buttons, altKey, ctrlKey, metaKey, shiftKey, clientX: left + (event.clientX - left) / scale, clientY: top + (event.clientY - top) / scale }));
}

/** For links whose text is not the address. By itself xterm asks and then opens an empty window, which the app refuses. */
const linkHandler: ILinkHandler = {
    activate: (_event, url) => void api.request('openExternal', url),
    hover: (event, url) => event.target instanceof HTMLElement && (event.target.title = url),
    leave: (event) => event.target instanceof HTMLElement && event.target.removeAttribute('title'),
};

function create(id: string): Entry {
    const terminal = new Terminal({ linkHandler, fontFamily: '"IBM Plex Mono", Menlo, Consolas, monospace', fontSize, lineHeight: 1.15, cursorBlink: true, scrollback: 20_000, macOptionIsMeta: false, allowProposedApi: true, theme: themeNow(), minimumContrastRatio: contrast, ...(system() === 'windows' && !isRemoteTerminal(id) ? { windowsPty: { backend: 'conpty' as const, buildNumber: api.build } } : {}) });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.loadAddon(new WebLinksAddon((_event, url) => void api.request('openExternal', url)));
    const element = document.createElement('div');
    const entry: Entry = { terminal, fit, element, started: false, given: undefined, replays: 0 };
    element.className = 'xterm-host';
    terminal.open(element);
    terminal.onData((data) => {
        const own = entry.replays > 0 ? withoutAnswers(data) : data;
        if (own) api.write(id, own);
    });
    terminal.attachCustomKeyEventHandler((event) => {
        if (system() === 'windows' && useClipboard(terminal, event)) return false;
        if (event.metaKey && APP_KEYS.test(event.key)) return false;
        const key = appKey(event);
        if (key !== undefined && (APP_KEYS.test(key) || (event.ctrlKey && event.shiftKey))) return false;
        if (event.key !== 'Enter' || !event.shiftKey) return true;
        // Shift+Enter makes a new line in Claude Code, xterm otherwise just sends Enter.
        if (event.type === 'keydown') api.write(id, '\x1b\r');
        event.preventDefault();
        return false;
    });
    for (const type of ['mousedown', 'mousemove', 'mouseup'] as const) element.addEventListener(type, straighten, true);
    element.addEventListener('focusin', () => {
        if (!element.closest('.master')) lastFocused = id;
    });
    element.addEventListener(
        'paste',
        (event) => {
            const data = event.clipboardData;
            const files = [...(data?.files ?? [])];
            const isFromFinder = files.some((file) => api.pathOf(file));
            // Copied tables and texts often bring an image as well, what is meant then is the text.
            if (files.length === 0 || (data?.getData('text/plain') && !isFromFinder)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            void insertFiles(id, terminal, files);
        },
        true,
    );
    element.addEventListener('dragover', (event) => event.preventDefault());
    element.addEventListener('drop', (event) => {
        event.preventDefault();
        void insertFiles(id, terminal, [...(event.dataTransfer?.files ?? [])]);
    });
    return entry;
}

function draw(entry: Entry): void {
    try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        entry.terminal.loadAddon(webgl);
        entry.webgl = webgl;
    } catch {
        entry.webgl = undefined;
    }
}

/** One's own size, or that of another device in smaller letters if it does not fit otherwise. */
function layout(id: string, entry: Entry): void {
    const { terminal, fit, element, given } = entry;
    const box = element.parentElement;
    if (!box || box.clientWidth <= 80 || box.clientHeight <= 60) return;
    if (terminal.options.fontSize !== fontSize) terminal.options.fontSize = fontSize;
    const wanted = fit.proposeDimensions();
    if (!wanted || !(wanted.cols > 1 && wanted.rows > 1)) return;
    const isNew = entry.wanted?.cols !== wanted.cols || entry.wanted.rows !== wanted.rows;
    entry.wanted = wanted;
    if (isNew && entry.started) api.resize(id, wanted.cols, wanted.rows);
    if (!given) return fit.fit();
    if (terminal.cols !== given.cols || terminal.rows !== given.rows) terminal.resize(given.cols, given.rows);
    let size = Math.floor(fontSize * Math.min(1, wanted.cols / given.cols, wanted.rows / given.rows) * 2) / 2;
    for (; size < fontSize && size >= SMALLEST_FONT; size -= 0.5) {
        terminal.options.fontSize = size;
        const room = fit.proposeDimensions();
        if (!room || (room.cols >= given.cols && room.rows >= given.rows)) return;
    }
}

function dropOldRemotes(): void {
    const old = [...entries].filter(([id, { element }]) => isRemoteTerminal(id) && !element.isConnected);
    for (const [id] of old.slice(0, Math.max(0, old.length - KEPT_REMOTES))) dropTerminal(id);
}

/** Hangs the terminal into the box and starts it the first time. Returns the unhooking. */
export function attach(id: string, box: HTMLElement): () => void {
    let entry = entries.get(id);
    if (!entry) {
        entry = create(id);
        entries.set(id, entry);
    }
    const current = entry;
    box.append(current.element);
    current.terminal.options.theme = themeNow();
    draw(current);
    const fit = () => layout(id, current);
    fit();
    const isRemote = isRemoteTerminal(id);
    if (isRemote || !current.started) void restart(id);
    current.terminal.focus();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(fit, 70);
    });
    observer.observe(box);
    return () => {
        clearTimeout(timer);
        observer.disconnect();
        current.webgl?.dispose();
        current.webgl = undefined;
        current.element.remove();
        if (!isRemote) return;
        void api.request('leaveTerminal', id);
        dropOldRemotes();
    };
}

export async function restart(id: string): Promise<void> {
    const entry = entries.get(id);
    if (!entry) return;
    // One of another device is emptied as soon as something new arrives, without a connection the last state stays.
    if (entry.started && !isRemoteTerminal(id)) entry.terminal.reset();
    entry.started = true;
    const { cols, rows } = entry.wanted ?? entry.terminal;
    try {
        const output = await api.request('startTerminal', id, cols, rows);
        if (output) replay(entry, output);
    } catch (error) {
        notice(errorText(error));
    }
}

export function setTerminalSize(size: number): void {
    fontSize = size;
    for (const [id, entry] of entries) {
        entry.terminal.options.fontSize = size;
        if (entry.element.isConnected) layout(id, entry);
    }
}

const RULE = /^\s*[─━]{10,}/;

/** What is in Claude Code's input: the lines between the last two rules. The suggestion in it is dimmed and does not count. */
export function inputText(id: string): string {
    const buffer = entries.get(id)?.terminal.buffer.active;
    if (!buffer) return '';
    const last = buffer.length - 1;
    const lines = Array.from({ length: Math.min(60, last + 1) }, (_, index) => buffer.getLine(Math.max(0, last - 59) + index));
    const rules = lines.flatMap((line, index) => (RULE.test(line?.translateToString() ?? '') ? [index] : []));
    const [from, to] = rules.slice(-2);
    if (from === undefined || to === undefined) return '';
    return lines
        .slice(from + 1, to)
        .map((line) =>
            Array.from({ length: line?.length ?? 0 }, (_, column) => line?.getCell(column))
                .map((cell) => (cell?.isDim() ? '' : (cell?.getChars() ?? '')))
                .join(''),
        )
        .join('\n')
        .replace(/^\s*[❯>]/, '')
        .trim();
}

export function scrollToEnd(id: string): void {
    entries.get(id)?.terminal.scrollToBottom();
    focusTerminal(id);
}

/** Reports whether someone has scrolled up in the terminal's history. */
export function onScrolledAway(id: string, listener: (isAway: boolean) => void): () => void {
    const terminal = entries.get(id)?.terminal;
    if (!terminal) return () => undefined;
    const check = () => listener(terminal.buffer.active.viewportY < terminal.buffer.active.baseY);
    // `onScroll` only reports new lines, not one's own scrolling with the mouse wheel.
    const viewport = terminal.element;
    const later = () => requestAnimationFrame(check);
    viewport?.addEventListener('wheel', later, { passive: true });
    const parts = [terminal.onScroll(check), terminal.onWriteParsed(check)];
    check();
    return () => {
        viewport?.removeEventListener('wheel', later);
        for (const part of parts) part.dispose();
    };
}

export const focusTerminal = (id: string) => entries.get(id)?.terminal.focus();

/** The terminal used last if it is still visible, otherwise the given one. */
export function focusLastTerminal(fallback: string): void {
    const isVisible = entries.get(lastFocused)?.element.checkVisibility({ opacityProperty: true }) === true;
    focusTerminal(isVisible ? lastFocused : fallback);
}

export function retheme(set: ThemeSet): void {
    contrast = terminalContrast(set);
    for (const { terminal } of entries.values()) Object.assign(terminal.options, { theme: themeNow(), minimumContrastRatio: contrast });
}

export function dropTerminal(id: string): void {
    const entry = entries.get(id);
    entry?.terminal.dispose();
    entry?.element.remove();
    entries.delete(id);
}
