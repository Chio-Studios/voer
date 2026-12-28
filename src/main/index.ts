import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, dialog, ipcMain, Menu, powerMonitor, type BrowserWindow } from 'electron';
import { readAppInfo } from './app/bundle.ts';
import { AwayWatch } from './away/AwayWatch.ts';
import { Camera } from './app/camera.ts';
import { createDesk } from './app/desk.ts';
import { connect } from './app/handlers.ts';
import { applyMoves, currentPath, knownMoves, loadMoves } from './app/moves.ts';
import { endLeftovers } from './app/leftovers.ts';
import { Notices } from './app/notices.ts';
import { finishBeforeQuit } from './app/last-quit.ts';
import { noteQuit, openQuitLog } from './app/quit-log.ts';
import { isLeaving, noteRunning, noteStaying, quitWish, waitForEnd } from './app/quit-request.ts';
import { QUIT_NOW } from './platform/windows/release.ts';
import { Secrets } from './app/secrets.ts';
import { showDockIcon } from './app/dock-icon.ts';
import { bringForward } from './app/front.ts';
import { readPlan, swap, systemSteps, type SwapPlan } from './app/swap.ts';
import { devUrl, Windows } from './app/windows.ts';
import { Devices } from './devices/Devices.ts';
import { DeviceStore } from './devices/DeviceStore.ts';
import { isUnrealProject, unrealVersions } from './devices/abilities.ts';
import { MasterDevices } from './devices/MasterDevices.ts';
import { Outbox } from './devices/Outbox.ts';
import { OrderLog } from './devices/order-log.ts';
import { Orders } from './devices/Orders.ts';
import { createShares } from './shares/createShares.ts';
import { Inbox } from './devices/Inbox.ts';
import { Operators, windowsBuild } from './devices/Operators.ts';
import { RemoteWork } from './devices/RemoteWork.ts';
import { WindowWork } from './devices/WindowWork.ts';
import { diffOverview, diffPicture, filePatch, readCommits, repoOf } from './projects/git.ts';
import { PreviewServer } from './devices/PreviewServer.ts';
import { RemotePreviews } from './preview/RemotePreviews.ts';
import { RemoteTerminals } from './devices/RemoteTerminals.ts';
import { HERE } from './claude/SizeKeeper.ts';
import { SharedSessions } from './devices/SharedSessions.ts';
import { deviceVault } from './devices/vault.ts';
import { claudeAsking } from './claude/asking.ts';
import { FocusSession } from './focus/focus-session.ts';
import { introduceApp } from './app/frame.ts';
import { Hub } from './hub/Hub.ts';
import { platform } from './platform/index.ts';
import { APP_NAME, PRODUCT } from '../shared/product.ts';
import { system } from '../shared/platform.ts';
import { t } from '../texts/index.ts';

// Straight from the source folder it has settings of its own and runs next to the installed app.
app.setName(app.isPackaged ? APP_NAME : `${APP_NAME} Dev`);
introduceApp();
app.setPath('userData', process.env.VOER_DATA || join(app.getPath('appData'), app.name));

loadMoves(app.getPath('userData'), app.getPath('home'));
const info = readAppInfo(app.getPath('exe'), app.getAppPath(), currentPath);

/** Short enough that the report is there as soon as someone comes back. */
const AWAY_EVERY = 2000;
const INBOX_CLEANED = 6 * 3_600_000;

let isEnding = false;

/** When being swapped for a new version nobody is there to answer the question. */
function endOnSignal(): void {
    process.on('SIGTERM', () => {
        isEnding = true;
        app.quit();
    });
}

/** If something is still running, it asks; every session can be resumed afterwards anyway. */
function mayClose(window: BrowserWindow, busy: number): boolean {
    if (isEnding || busy === 0) return true;
    const answer = dialog.showMessageBoxSync(window, { type: 'warning', message: busy === 1 ? t.app.aSessionIsStillWorking : t.app.sessionsAreStillWorking(busy), detail: t.app.closingCancelsThemYouCan, buttons: [t.app.leaveOpen, t.app.closeAnyway], defaultId: 0, cancelId: 0 });
    // Whoever has asked for it, for example the setup, should not wait any longer.
    if (answer !== 1 && system() === 'windows') noteStaying(app.getPath('userData'));
    return answer === 1;
}

/** On Windows a menu would take Ctrl+C, Ctrl+W and others away from the terminal. Text fields know the usual keys without one. */
function menu(): Menu | null {
    if (system() === 'windows' && !devUrl) return null;
    return Menu.buildFromTemplate([
        { role: 'appMenu', label: PRODUCT },
        { role: 'editMenu' },
        { label: t.app.view, submenu: [{ role: 'togglefullscreen' }, ...(devUrl ? [{ role: 'reload' } as const, { role: 'toggleDevTools' } as const] : [])] },
        { label: t.app.window, submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] },
    ]);
}

function start(): void {
    // Registered earlier, Electron replaces the handler with its own at startup.
    endOnSignal();
    const data = app.getPath('userData');
    applyMoves(data, app.getPath('home'));
    const windows: Windows = new Windows({
        settings: () => hub.store.settings,
        bounds: (name) => hub.store.bounds(name),
        saveBounds: (name, bounds) => hub.store.saveBounds(name, bounds),
        mayClose: (window) => mayClose(window, hub.sessions.busyCount()),
        onFocus: () => {
            hub.sessions.seeViewed();
            shared?.seeWatched();
        },
        onDetachedClosed: (kind) => hub.saveSettings({ detached: hub.store.settings.detached.filter((entry) => entry !== kind) }),
    });
    // Synchronous, because the storage of the interface has to be right before its first line runs.
    ipcMain.on('moves', (event) => (event.returnValue = windows.isOwnPage(event) ? knownMoves() : []));
    const notices = new Notices(windows);
    let shared: SharedSessions | undefined;
    let orders: Orders | undefined;
    let operators: Operators | undefined;
    let previewServer: PreviewServer | undefined;
    const hub: Hub = new Hub(
        data,
        {
            onSnapshot: (part) => {
                windows.emit('snapshot', part);
                if (part.statuses) notices.limit(hub.snapshot());
                if (part.speech) Menu.setApplicationMenu(menu());
                if (part.sessions || part.remotes) notices.countWaiting(hub.snapshot());
                if (part.sessions || part.statuses || part.projects || part.terminals) shared?.changed();
                if (part.projects || part.simulators) orders?.changed();
            },
            onDetail: (detail) => windows.emit('detail', detail),
            onData: (id, output) => {
                windows.emit('terminalData', { id, data: output });
                operators?.output(id);
            },
            onExit: (id) => {
                windows.emit('terminalExit', { id });
                operators?.ended(id);
            },
            onStart: (id, viewer) => {
                // The window here empties itself only when it was started here.
                if (viewer !== HERE) windows.emit('terminalReset', { id, windowsBuild: windowsBuild() });
                operators?.started(id);
            },
            onSize: (id, size, owns) => {
                windows.emit('terminalSize', { id, ...size, isForeign: !owns(HERE) });
                operators?.sized(id, size);
            },
            onAttention: (session) => notices.attention(session),
            onPage: (page) => windows.emit('page', page),
            onNewIssues: (issues) => notices.newIssues(issues),
            onWatchEnd: (watch) => notices.watchEnded(watch),
            onHint: (from) => windows.emit('warning', t.app.hasAHint(from)),
            onFrame: (udid, frame) => windows.emit('simulatorFrame', { udid, data: frame }),
        },
        () => windows.isFocused(),
        new Secrets(data),
        app.getPreferredSystemLanguages(),
    );
    Menu.setApplicationMenu(menu());
    const desk = createDesk({
        app: info,
        role: process.env.VOER_TEST ? 'test' : info.bundle ? 'app' : 'source',
        data,
        mailCommand: () => hub.store.settings.mailCommand,
        ...(info.isDebuggable && process.env.VOER_GITHUB ? { github: { api: process.env.VOER_GITHUB, files: process.env.VOER_GITHUB }, ...(process.env.VOER_UPDATE_KEY ? { keys: [process.env.VOER_UPDATE_KEY] } : {}) } : {}),
        onUpdate: (state) => windows.emit('update', state),
        mayAsk: () => hub.store.settings.updateCheck,
        onRelease: ({ version }) => notices.newVersion(version),
    });
    const devices = new Devices({ store: new DeviceStore(data, deviceVault), asking: () => claudeAsking(hub.store.settings.claudeArgs), onChange: (state) => {
        windows.emit('devices', state);
        shared?.publish();
        orders?.changed();
        operators?.changed();
        previewServer?.changed();
    } });
    shared = new SharedSessions(devices, {
        state: () => hub.snapshot(),
        detail: (sessionId) => hub.transcripts.watch(sessionId),
        onRemotes: (remotes) => hub.setShared({ remotes }),
        onDetail: (detail) => windows.emit('detail', detail),
        isFocused: () => windows.isFocused(),
    });
    const log = new OrderLog(join(data, 'devices/orders.json'), (entries) => hub.setShared({ orders: entries }));
    hub.setShared({ orders: log.shown });
    const outbox = new Outbox({
        statusNow: (terminalId) => hub.statusNow(terminalId),
        hasQuestion: (terminalId) => hub.hasQuestion(terminalId),
        hasInput: (terminalId) => hub.terminals.hasInput(terminalId),
        exists: (terminalId) => hub.terminals.list().some((terminal) => terminal.id === terminalId),
        mayWork: (deviceId) => devices.mayWork(deviceId),
        paste: (terminalId, text) => void hub.terminals.insert(terminalId, text),
        enter: (terminalId) => hub.terminals.enter(terminalId),
        touchedAt: (terminalId) => hub.terminals.touchedAt(terminalId),
        onDone: (orderId, outcome) => log.settle(orderId, outcome),
    });
    const startIn = (project: string) => {
        const terminal = hub.terminals.create('claude', project, { project });
        hub.wake(terminal);
        return terminal;
    };
    orders = new Orders(devices, log, outbox, {
        sessions: () => hub.snapshot().sessions,
        terminals: () => hub.terminals.list(),
        projects: () => hub.snapshot().projects,
        hasInput: (terminalId) => hub.terminals.hasInput(terminalId),
        wake: (terminal) => hub.wake(terminal),
        start: startIn,
        abilities: () => ({ unreal: unrealVersions(), hasSimulator: hub.snapshot().simulators.length > 0, asking: claudeAsking(hub.store.settings.claudeArgs).how }),
        isUnreal: isUnrealProject,
        onOrder: (order) => notices.order(order),
    });
    const inbox = new Inbox(join(tmpdir(), 'voer', 'from-devices'));
    inbox.clean();
    setInterval(() => inbox.clean(), INBOX_CLEANED).unref();
    operators = new Operators(devices, {
        sessions: () => hub.snapshot().sessions,
        projects: () => hub.snapshot().projects,
        terminals: hub.terminals,
        startIn,
        inbox,
        onChange: (list) => hub.setShared({ operators: list }),
        onVisit: (deviceName, title) => notices.visit(deviceName, title),
    });
    const operating = operators;
    const windowWork = new WindowWork(devices, {
        state: () => hub.snapshot(),
        windowFor: (link, window) => operating.windowFor(link, window),
        isRepo: (path) => repoOf(path) === path,
        work: (sessionId) => hub.transcripts.work(sessionId),
        diff: diffOverview,
        patch: filePatch,
        picture: diffPicture,
        commits: readCommits,
        step: (sessionId, step) => hub.transcripts.step(sessionId, step),
    });
    previewServer = new PreviewServer(devices, (link, window, port) => windowWork.mayReach(link, window, port));
    const remotePreviews = new RemotePreviews(devices, previewServer.streams);
    const remoteTerminals = new RemoteTerminals(devices, (name, payload) => windows.emit(name, payload));
    const shares = createShares({
        data,
        devices,
        settings: () => hub.store.settings,
        onChange: (waiting) => {
            hub.setShared({ waitingFiles: waiting });
            windows.emit('shares', null);
        },
        onNews: (heading, words) => notices.files(heading, words),
    });
    hub.shares = shares.claude;
    hub.elsewhere = new MasterDevices(devices, shared, orders);
    powerMonitor.on('resume', () => devices.wake());
    const camera = new Camera();
    const focus = new FocusSession(join(data, 'focus'));
    const away = new AwayWatch({
        minutes: () => hub.store.settings.awayMinutes,
        isFocused: () => windows.isFocused(),
        idleSeconds: () => powerMonitor.getSystemIdleTime(),
        onReturn: (span) => windows.main?.webContents.send('returned', span),
    });
    setInterval(() => away.look(), AWAY_EVERY);
    const comeForward = () => {
        if (!process.env.VOER_HIDDEN) bringForward(windows.main, () => app.focus({ steal: true }));
    };
    app.on('second-instance', (_event, argv) => {
        const wish = system() === 'windows' ? quitWish(argv) : undefined;
        noteQuit(`second start: ${wish ?? 'no wish'}`);
        if (wish === QUIT_NOW) isEnding = true;
        // With a working session the app asks, so its window has to be visible.
        if (wish === undefined || (!isEnding && hub.sessions.busyCount() > 0)) comeForward();
        if (wish) app.quit();
    });
    app.on('activate', comeForward);
    const finish = async () => {
        noteQuit('finish');
        if (focus.needsRelease) await focus.release();
        const steps = platform.app.leftovers(app.getPath('exe'));
        // Looked up before, because whoever loses its parent afterwards is harder to find.
        await steps.look().catch(() => []);
        noteQuit('desk');
        desk.stop();
        noteQuit('devices');
        // Not waited for, the keychain may still be asking the person something.
        void devices.stop();
        remotePreviews.stop();
        noteQuit('hub');
        hub.stop();
        noteQuit('leftovers');
        await endLeftovers(steps);
        noteQuit('finished');
    };
    app.on('before-quit', () => noteQuit('before quit'));
    app.on('quit', () => noteQuit('quit'));
    // macOS shows an app as open as long as anything it started is alive. So it goes last.
    finishBeforeQuit(app, finish);
    connect({ hub, windows, notices, camera, focus, desk, devices, shared, orders, remoteTerminals, remoteWork: new RemoteWork(devices), remotePreviews, shareParts: shares });
    camera.guard(windows);
    showDockIcon(hub.store.settings.appIcon);
    windows.openMain();
    if (system() === 'windows') {
        noteRunning(data);
        openQuitLog(data);
    }
    windows.arrange(hub.store.settings);
    if (hub.store.settings.isSetUp) void hub.start();
    // Nothing goes online before the setup is finished.
    hub.onStarted(() => {
        desk.watch();
        void devices.start();
    });
}

/** Swaps the installed app for this one, without a window and next to the running one. */
async function swapInstead(plan: SwapPlan): Promise<void> {
    app.setPath('userData', join(plan.data, 'switch/profile'));
    app.dock?.hide();
    await app.whenReady();
    const { release } = plan;
    // Checked once more by the new version itself, time has passed since the download.
    const isDone = await swap(plan, { ...systemSteps, verify: (bundle) => (release ? platform.app.release.check(bundle, release.version) : undefined) }).catch(() => false);
    app.exit(isDone ? 0 : 1);
}

/** Whoever starts the finished app with this could use everything it may do. The fuses do not cover it. */
const REMOTE = ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address'];
const isControlled = REMOTE.some((name) => app.commandLine.hasSwitch(name)) && !info.isDebuggable;

app.on('window-all-closed', () => app.quit());

/** Started by the setup or the swap to end the running app. If none is running, there is nothing to do. */
async function quitOther(data: string): Promise<void> {
    // Without the lock someone is there. With it the app may still be on its way out and hold its files.
    const isGone = app.requestSingleInstanceLock() ? await isLeaving(data, app.getPath('exe')).then((isThere) => !isThere || waitForEnd(data)) : await waitForEnd(data);
    app.exit(isGone ? 0 : 1);
}

const plan = readPlan(process.argv);
if (isControlled) app.exit(1);
else if (plan) void swapInstead(plan);
else if (system() === 'windows' && quitWish(process.argv)) void quitOther(app.getPath('userData'));
else if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();
