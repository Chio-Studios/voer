import { showDockIcon } from './dock-icon.ts';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { app, dialog, ipcMain, shell } from 'electron';
import { isProjectColor } from '../../shared/project-color.ts';
import type { RequestName, Requests } from '../../shared/api.ts';
import type { DiffScope, View } from '../../shared/types.ts';
import { plainOutput } from '../claude/background.ts';
import type { FocusSession } from '../focus/focus-session.ts';
import { readPlan } from '../day/day-files.ts';
import { hasShortcut } from '../focus/focus-shortcut.ts';
import { readBoard, readDetail } from '../github/github.ts';
import { readTaskBoards, setBoardStatus } from '../github/github-write.ts';
import { readRepoLabels } from '../github/issues.ts';
import { deviceHandlers } from '../devices/handlers.ts';
import type { Devices } from '../devices/Devices.ts';
import type { Orders } from '../devices/Orders.ts';
import type { RemotePreviews } from '../preview/RemotePreviews.ts';
import type { ShareParts } from '../shares/handlers.ts';
import { shareHandlers } from '../shares/handlers.ts';
import type { RemoteWork } from '../devices/RemoteWork.ts';
import type { RemoteTerminals } from '../devices/RemoteTerminals.ts';
import { HERE } from '../claude/SizeKeeper.ts';
import { isRemoteTerminal } from '../../shared/devices.ts';
import type { SharedSessions } from '../devices/SharedSessions.ts';
import type { Hub } from '../hub/Hub.ts';
import { loadLoginPath } from '../lib/tools.ts';
import { platform } from '../platform/index.ts';
import { previewPage } from '../preview/preview-page.ts';
import { devScripts } from '../projects/dev-scripts.ts';
import { folderSize, readProjectDisk } from '../projects/project-disk.ts';
import { readPushCommits } from '../projects/push.ts';
import { asDiffImage } from '../projects/diff-image.ts';
import { diffOverview, diffPicture, filePatch, readCommits } from '../projects/git.ts';
import { actDocker, openDocker, readDocker } from '../system/docker.ts';
import { blockSecret } from '../widgets/widget-sources.ts';
import { licenseFolder, readAbout } from './about.ts';
import { openInBrowser } from './browser.ts';
import type { Camera } from './camera.ts';
import type { createDesk } from './desk.ts';
import { createKnown } from './known.ts';
import type { Notices } from './notices.ts';
import { checkSetup, makeFolders } from './setup.ts';
import { foldersOn, HOME } from './store.ts';
import { capturePreview, saveImage, simulatorPicture, thumbnail } from './shots.ts';
import { startPlace } from './start-place.ts';
import type { Windows } from './windows.ts';
import { features } from '../../shared/platform.ts';
import { t } from '../../texts/index.ts';

type Handlers = { [K in RequestName]: (...args: Parameters<Requests[K]>) => ReturnType<Requests[K]> | Promise<ReturnType<Requests[K]>> };

const HANDS = join(import.meta.dirname, '../hands');

export interface HandlerParts {
    hub: Hub;
    windows: Windows;
    notices: Notices;
    camera: Camera;
    focus: FocusSession;
    desk: ReturnType<typeof createDesk>;
    devices: Devices;
    shared: SharedSessions;
    orders: Orders;
    remoteTerminals: RemoteTerminals;
    remoteWork: RemoteWork;
    shareParts: ShareParts;
    remotePreviews: RemotePreviews;
}

function createHandlers({ hub, windows, notices, camera, focus, desk, devices, shared, orders, remoteTerminals, remoteWork, shareParts, remotePreviews }: HandlerParts): Handlers {
    const known = createKnown(() => hub.snapshot());
    const workOf = async (scope: DiffScope, sessionId?: string) => (scope === 'session' && sessionId ? ((await hub.transcripts.work(sessionId)) ?? undefined) : undefined);
    let followed: View | null = null;
    const terminalsOf = (id: string) => (isRemoteTerminal(id) ? remoteTerminals : hub.terminals);
    return {
        ...desk.handlers,
        ...deviceHandlers(devices, shared, orders, remoteTerminals, remoteWork),
        ...shareHandlers(shareParts),
        handOver: (id, text) => hub.handOver(id, String(text).slice(0, 100_000)),
        snapshot: () => hub.snapshot(),
        openMaster: () => hub.openMaster(),
        openSession: (sessionId) => hub.openSession(sessionId),
        newTerminal: ({ kind, project, draft }) => hub.newTerminal(kind, project, draft),
        startTask: (options) => hub.startTask({ ...options, project: known.repo(options.project), task: known.task(options.task) }),
        startBeside: (project) => hub.worktrees.startBeside(known.repo(project)),
        projectDisk: (project) => readProjectDisk(known.repo(project), hub.snapshot().projects),
        folderSize: (project) => folderSize(known.repo(project)),
        makeWorktree: ({ project, name, base, task, startsClaude }) => hub.makeWorktree({ project: known.repo(project), name: String(name), base: known.branch(base), startsClaude: startsClaude === true, ...(task ? { task: known.task(task) } : {}) }),
        dropWorktree: (path) => hub.dropWorktree(known.repo(path)),
        pushPlan: () => hub.pushes.plan(),
        pushCommits: (project, branch) => readPushCommits(known.repo(project), known.localBranch(branch)),
        pushBranches: (project, wishes) => hub.pushes.push(known.repo(project), wishes),
        devScripts: (project) => devScripts(known.repo(project)),
        startDev: (project, script) => hub.startDev(known.repo(project), script),
        stopService: (pid, port) => hub.stopService(pid, port),
        insertText: (id, text) => terminalsOf(id).insert(id, text),
        startTerminal: async (id, cols, rows) => {
            if (!isRemoteTerminal(id)) return hub.terminals.start(id, cols, rows, HERE);
            // It draws itself with events, also again after a broken connection.
            await remoteTerminals.open(id, cols, rows);
            return '';
        },
        ownTerminal: (id) => hub.terminals.own(id),
        closeTerminal: (id) => hub.closeTerminal(id),
        markSeen: (sessionId) => hub.sessions.markSeen(sessionId),
        startRelay: (id) => hub.relays.start(id),
        goRelay: (id, prompt, isForced) => hub.relays.go(id, String(prompt), isForced === true),
        cancelRelay: (id) => hub.relays.cancel(id),
        sendText: (id, text) => terminalsOf(id).send(id, text),
        viewSessions: (sessionIds) => hub.sessions.view(sessionIds),
        sessionDetail: (sessionId) => hub.transcripts.watch(sessionId),
        workerReport: (sessionId) => hub.transcripts.report(sessionId),
        tellWorker: (sessionId, text) => hub.team.tell(sessionId, String(text)),
        stopWorker: (sessionId) => hub.team.stop(sessionId),
        spanWork: (sessionIds, span) => hub.spanWork(sessionIds, span),
        searchSessions: async (query) => (await hub.transcripts.search(query)) ?? [],
        refreshGitHub: () => hub.github.refresh(),
        board: (id) => readBoard(id),
        createIssue: (draft) => hub.github.create(draft),
        addComment: (task, text) => hub.github.comment(known.task(task), text),
        setIssueState: (task, state) => hub.github.setIssueState(known.task(task), state),
        setBoardStatus: (wish) => setBoardStatus(wish),
        passApproval: (id, closes) => hub.approvals.pass(id, typeof closes === 'boolean' ? closes : undefined),
        returnApproval: (id, feedback) => hub.approvals.giveBack(id, String(feedback)),
        removeApproval: (id) => hub.approvals.remove(id),
        approvalTerminal: (id) => hub.approvals.terminal(id),
        showApprovalPage: (id) => hub.approvals.showPage(id),
        taskBoards: (task) => readTaskBoards(known.task(task)),
        repoLabels: (repo) => readRepoLabels(known.ownRepo(repo)),
        seeIssues: () => hub.seeIssues(),
        taskDetail: (task) => readDetail(known.task(task)),
        today: () => hub.today(),
        dayReview: () => hub.dayReview(),
        dayPlan: () => readPlan(hub.store.settings.dayFolder),
        skills: () => hub.skills(),
        statusPage: (id) => hub.sources.status(id),
        weather: (id) => hub.sources.weather(id),
        evdina: (id) => hub.sources.evdina(id),
        loginEvdina: (id) => hub.sources.loginEvdina(id, openInBrowser),
        pictures: (id) => hub.sources.pictures(id).length,
        picture: (widgetId, index) => thumbnail(hub.sources.pictures(widgetId)[index]),
        choosePictures: async () => {
            if (!windows.main) return [];
            const { filePaths } = await dialog.showOpenDialog(windows.main, { properties: ['openFile', 'openDirectory', 'multiSelections'], filters: [{ name: t.app.images, extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'avif', 'tif', 'tiff'] }] });
            return filePaths;
        },
        blocks: (id) => hub.sources.blocks(id),
        saveBlockSecret: (id, block, value) => hub.sources.saveBlockSecret(id, block, String(value).trim()),
        runCommand: (id, block) => hub.runCommand(id, block),
        stopCommand: (id, block) => hub.commands.stop(blockSecret(id, block)),
        docker: () => readDocker(),
        actDocker: (ids, action) => actDocker(ids, action),
        openDocker: () => openDocker(),
        fixProblem: (id) => hub.fixProblem(id),
        trustRepo: (key) => hub.trustRepo(String(key)),
        reportViewError: (message) => hub.problems.report('view', String(message)),
        refreshBuilds: () => hub.github.refreshBuilds(),
        centerWindowButtons: (barHeight) => windows.centerButtons(barHeight),
        notifyUser: (title, text) => notices.fromApp(title, text),
        focusTime: (isOn) => focus.want(isOn === true),
        hasFocusShortcut: () => hasShortcut(),
        addFocusShortcut: () => focus.addShortcut(),
        pads: () => hub.pads.list(),
        readPad: (name) => hub.pads.read(name),
        savePad: (name, text, basis) => hub.pads.save(name, text, basis),
        stepDetail: (sessionId, stepId) => hub.transcripts.step(sessionId, stepId),
        shot: (sessionId, stepId, index) => hub.transcripts.shot(sessionId, stepId, index),
        diff: async (repo, scope, sessionId) => diffOverview(known.repo(repo), scope, await workOf(scope, sessionId)),
        commits: (repo, amount) => readCommits(known.repo(repo), amount),
        patch: async (repo, scope, path, sessionId) => filePatch(known.repo(repo), scope, path, await workOf(scope, sessionId)),
        diffImage: async (repo, scope, path, side, sessionId) => {
            const found = await diffPicture(known.repo(repo), scope, String(path), side === 'before' ? 'before' : 'after', await workOf(scope, sessionId));
            return found ? asDiffImage(found) : null;
        },
        saveImage,
        shellOutput: (pid) => hub.shellOutput(pid),
        consoleOutput: (kind, id) => (kind === 'shell' ? hub.shellOutput(Number(id)) : plainOutput(hub.terminals.tail(id, 40_000))),
        stopShell: (pid) => hub.stopShell(pid),
        watch: (target) => hub.watches.add(target),
        endWatch: (id) => hub.watches.end(String(id)),
        setWatchNext: (id, terminalId) => hub.watches.setNext(String(id), String(terminalId)),
        watchOutput: (id) => hub.watches.output(String(id)),
        hidePage: (terminalId, url) => hub.pages.hide(terminalId, url),
        shownImage: (terminalId, url, index) => hub.pages.readImage(terminalId, url, index),
        registerPreview: (terminalId, id) => {
            const page = previewPage(id);
            if (page && hub.terminals.list().some((terminal) => terminal.id === terminalId)) hub.preview.register(terminalId, page);
        },
        clearPreviewMarks: async (terminalId) => void (await hub.preview.clear(terminalId)),
        resetPreviewScheme: async (terminalId) => void (await hub.preview.scheme(terminalId, 'system')),
        note: (path) => readFileSync(known.note(path), 'utf8'),
        doc: (path) => readFileSync(known.doc(path), 'utf8'),
        openInEditor: async (path, line) => {
            const full = resolve(path);
            const { home, projects } = hub.snapshot();
            const places = [home, ...(features().drives ? projects.map((project) => project.path) : [])];
            if (!places.some((place) => full === place || full.startsWith(place + sep))) throw new Error(t.app.onlyFilesInYourOwn);
            await platform.editors.open(hub.store.settings.editor, full, line).catch(() => shell.showItemInFolder(full));
        },
        about: () => readAbout(app.getAppPath(), app.getVersion()),
        showLicenses: () => shell.showItemInFolder(licenseFolder(app.getAppPath())),
        openExternal: openInBrowser,
        follow: (view) => {
            followed = view;
            windows.emit('follow', view);
        },
        followed: () => followed,
        openInPreview: (url, view) => {
            followed = view;
            windows.emit('follow', view);
            windows.emit('openPage', { url, at: Date.now(), viewId: view.id });
            windows.show('preview');
        },
        setProjectColor: (path, color) => hub.setProjectColor(known.repo(String(path)), isProjectColor(color) ? color : undefined),
        saveSettings: (patch) => {
            const settings = hub.saveSettings(patch);
            windows.arrange(settings);
            showDockIcon(settings.appIcon);
            return settings;
        },
        capturePreview,
        openRemotePreview: (window, home) => remotePreviews.open(String(window), String(home)),
        remotePicture: async (terminalId, id, area) => {
            const path = await capturePreview(id, area);
            return path && (await remoteTerminals.sendFile(terminalId, basename(path), readFileSync(path))).path;
        },
        watchSimulator: (udid, isFirst) => {
            const last = hub.simulators.watch(udid);
            return isFirst && last ? last : null;
        },
        simulatorInput: (udid, input) => hub.simulators.send(udid, input),
        simulatorSize: (udid) => hub.simulators.size(udid),
        describeSimulator: (udid, x, y) => hub.simulators.describe(udid, x, y),
        simulatorPicture: (udid, area) => simulatorPicture(hub.simulators, udid, area),
        simulatorApps: (udid) => hub.simulators.apps(udid),
        launchApp: (udid, app) => hub.simulators.launch(udid, app),
        bootSimulator: async (udid) => {
            await hub.simulators.boot(udid);
            await hub.refreshSimulators();
        },
        shutdownSimulator: async (udid) => {
            await hub.simulators.shutdown(udid);
            await hub.refreshSimulators();
        },
        checkSetup: async () => {
            await loadLoginPath();
            return checkSetup();
        },
        makeFolders: () => {
            const { projectRoots, knowledgeRoots } = hub.snapshot().settings;
            const { workspace, knowledge } = makeFolders(HOME);
            hub.saveSettings({ workspace, projectRoots: [...new Set([...projectRoots, workspace])], knowledgeRoots: [...new Set([knowledge, ...knowledgeRoots])] });
        },
        suggestedFolders: async () => foldersOn(await platform.files.otherRoots()),
        finishSetup: () => hub.finishSetup(),
        findCleanup: () => hub.cleanup.find(),
        removeCleanup: (id) => hub.cleanup.remove(id),
        allowCamera: () => camera.allow(),
        handAssets: async () => {
            const [wasm, model] = await Promise.all([readFile(join(HANDS, 'vision.wasm')), readFile(join(HANDS, 'hand_landmarker.task'))]);
            return { wasm, model };
        },
        chooseFile: async () => {
            if (!windows.main) return '';
            const { filePaths } = await dialog.showOpenDialog(windows.main, { properties: ['openFile'] });
            return filePaths[0] ?? '';
        },
        chooseFolder: async (from) => {
            const { settings } = hub.snapshot();
            if (!windows.main) return null;
            const { filePaths } = await dialog.showOpenDialog(windows.main, { properties: ['openDirectory', 'createDirectory'], defaultPath: startPlace(String(from ?? ''), HOME, settings.projectRoots[0]) });
            return filePaths[0] ?? null;
        },
    };
}

/** Accepts requests only from our own interface. */
export function connect(parts: HandlerParts): void {
    const { hub, windows, remoteTerminals } = parts;
    const terminalsOf = (id: string) => (isRemoteTerminal(id) ? remoteTerminals : hub.terminals);
    for (const [name, handler] of Object.entries(createHandlers(parts))) {
        ipcMain.handle(name, (event, ...args) => {
            if (!windows.isOwnPage(event)) throw new Error(t.app.notAllowed);
            return Reflect.apply(handler, undefined, args);
        });
    }
    ipcMain.on('write', (event, id: string, data: string) => windows.isOwnPage(event) && terminalsOf(id).write(id, data));
    ipcMain.on('resize', (event, id: string, cols: number, rows: number) => windows.isOwnPage(event) && terminalsOf(id).resize(id, cols, rows));
}
