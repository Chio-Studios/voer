import type { ProjectColor } from './project-color.ts';
import type { System } from './platform.ts';
import type { AboutInfo } from './about.ts';
import type { AwaySpan, SpanWork } from './away.ts';
import type { DayPlan, DayReview } from './day.ts';
import type { MailState, UpdateState } from './desk.ts';
import type { DevicesState, DeviceTest, OrderAnswer, WindowInfo } from './devices.ts';
import type { BoardColumn, BoardPlace, BoardWish, GitHubDetail, GitHubIssue, GitHubLabel, GitHubTask, IssueDraft, IssueState, TaskComment } from './github.ts';
import type { MadeWorktree, ProjectDisk, WorktreeWish } from './project.ts';
import type { PushProject, PushResult, PushWish } from './push.ts';
import type { SetupCheck } from './setup.ts';
import type { FolderCheck, Offer, Share, SharesState, TransferPlan, TransferResult, TransferWish, TrayView } from './shares.ts';
import type { DiffImage, ImageSide } from './diff-image.ts';
import type { TerminalSize } from './terminal.ts';
import type { ScreenSize, SimulatorApp, SimulatorInput } from './simulator.ts';
import type { CleanupItem } from './system.ts';
import type { BlockResult, DockerState, EvdinaData, StatusPage, Weather } from './widgets.ts';
import type { WatchTarget } from './watches.ts';
import type { CommitList, DayProject, DiffOverview, DiffScope, OpenTerminal, PadFile, SearchHit, SessionDetail, Settings, ShownPage, Skill, Snapshot, StepDetail, View, WorkerReport } from './types.ts';

/** Calls from the interface to the main process, one channel per name. */
export interface Requests {
    snapshot: () => Snapshot;
    /** Gets the master or creates it; there is only ever one. */
    openMaster: () => OpenTerminal;
    openSession: (sessionId: string) => OpenTerminal;
    /** `draft` is in Claude's input afterwards, it is not sent. */
    newTerminal: (options: { kind: OpenTerminal['kind']; project?: string; draft?: string }) => OpenTerminal;
    startTask: (options: { task: GitHubTask; project: string; inWorktree: boolean }) => OpenTerminal;
    /** New session in its own worktree of the project. */
    startBeside: (project: string) => OpenTerminal;
    projectDisk: (project: string) => ProjectDisk;
    /** Bytes; takes a while for large folders. */
    folderSize: (project: string) => number;
    makeWorktree: (wish: WorktreeWish) => MadeWorktree;
    /** Removes it only if nothing in it gets lost and nobody is working there. */
    dropWorktree: (path: string) => void;
    /** Projects with commits that are only on this Mac. */
    pushPlan: () => PushProject[];
    pushCommits: (project: string, branch: string) => { subject: string; at: number }[];
    /** Only after a click, never by force. */
    pushBranches: (project: string, wishes: PushWish[]) => PushResult[];
    devScripts: (project: string) => string[];
    startDev: (project: string, script: string) => OpenTerminal;
    stopService: (pid: number, port: number) => void;
    /** Writes text into Claude's input without sending it. */
    insertText: (terminalId: string, text: string) => boolean;
    startTerminal: (terminalId: string, cols: number, rows: number) => string;
    /** The terminal inside a Claude window, the app creates it the first time. */
    ownTerminal: (terminalId: string) => OpenTerminal;
    /** If something is still running in the terminal of a Claude window, it stays on its own. */
    closeTerminal: (terminalId: string) => void;
    markSeen: (sessionId: string) => void;
    /** Puts a prompt into the input of another session, even if it is paused. */
    handOver: (terminalId: string, text: string) => void;
    /** Has Claude save its progress and write a follow-up prompt for a fresh session. */
    startRelay: (terminalId: string) => void;
    /** Clears the context and sends the prompt. `isForced`: even if something of this session is still running. */
    goRelay: (terminalId: string, prompt: string, isForced: boolean) => void;
    cancelRelay: (terminalId: string) => void;
    sendText: (terminalId: string, text: string) => boolean;
    /** Which sessions are currently shown large; they thereby count as seen. */
    viewSessions: (sessionIds: string[]) => void;
    sessionDetail: (sessionId: string) => SessionDetail | null;
    workerReport: (sessionId: string) => WorkerReport | null;
    /** Both go to the lead as a task, who passes it on to its worker. */
    tellWorker: (sessionId: string, text: string) => void;
    stopWorker: (sessionId: string) => void;
    /** Files and commits per session within a time. */
    spanWork: (sessionIds: string[], span: AwaySpan) => SpanWork[];
    searchSessions: (query: string) => SearchHit[];
    refreshGitHub: () => void;
    board: (id: string) => BoardColumn[];
    /** These four write to GitHub, each only after a click. */
    createIssue: (draft: IssueDraft) => GitHubIssue;
    addComment: (task: GitHubTask, text: string) => TaskComment;
    setIssueState: (task: GitHubTask, state: IssueState) => void;
    setBoardStatus: (wish: BoardWish) => void;
    /** Only whoever clicks here can approve. Whether the linked issue closes with it is in the settings, unless the button said so. */
    passApproval: (id: string, closesIssue?: boolean) => void;
    /** Puts the text into the session's input. The answer is its window. */
    returnApproval: (id: string, feedback: string) => OpenTerminal;
    removeApproval: (id: string) => void;
    approvalTerminal: (id: string) => OpenTerminal;
    /** Puts the entry's page into the preview of its session. */
    showApprovalPage: (id: string) => void;
    taskBoards: (task: GitHubTask) => BoardPlace[];
    repoLabels: (repo: string) => GitHubLabel[];
    /** The drawer was open, the new issues count as seen. */
    seeIssues: () => void;
    taskDetail: (task: GitHubTask) => GitHubDetail;
    today: () => DayProject[];
    dayReview: () => DayReview;
    dayPlan: () => DayPlan | null;
    skills: () => Skill[];
    statusPage: (widgetId: string) => StatusPage;
    weather: (widgetId: string) => Weather;
    evdina: (widgetId: string) => EvdinaData;
    /** Opens the browser and waits for the approval there. */
    loginEvdina: (widgetId: string) => void;
    /** How many pictures the widget has. */
    pictures: (widgetId: string) => number;
    /** A picture as a `data:` address, scaled down to fit. */
    picture: (widgetId: string, index: number) => string;
    choosePictures: () => string[];
    blocks: (widgetId: string) => BlockResult[];
    /** An empty value deletes the key. */
    saveBlockSecret: (widgetId: string, blockId: string, value: string) => void;
    runCommand: (widgetId: string, blockId: string) => void;
    stopCommand: (widgetId: string, blockId: string) => void;
    docker: () => DockerState;
    actDocker: (ids: string[], action: 'start' | 'stop' | 'restart') => void;
    openDocker: () => void;
    refreshBuilds: () => void;
    /** Runs the command that solves it in a new terminal. */
    fixProblem: (problemId: string) => OpenTerminal;
    /** This repo may start the programs from its own Git settings. */
    trustRepo: (key: string) => void;
    reportViewError: (message: string) => void;
    /** Moves the three macOS buttons to the middle of the bar, `barHeight` in points of the window. */
    centerWindowButtons: (barHeight: number) => void;
    notifyUser: (title: string, text: string) => void;
    /** Is it focus time right now? Switches the macOS focus along with it if wanted. */
    focusTime: (isOn: boolean) => void;
    hasFocusShortcut: () => boolean;
    /** Opens the shortcut in the “Shortcuts” app, the person has to add it themselves. */
    addFocusShortcut: () => void;
    pads: () => PadFile[];
    readPad: (name: string) => string;
    /** The answer is what is in the file now. */
    savePad: (name: string, text: string, basis: string) => string;
    stepDetail: (sessionId: string, stepId: string) => StepDetail;
    shot: (sessionId: string, stepId: string, index: number) => string;
    diff: (repo: string, scope: DiffScope, sessionId?: string) => DiffOverview;
    /** Commits of the branch, the newest first. */
    commits: (repo: string, amount: number) => CommitList;
    patch: (repo: string, scope: DiffScope, path: string, sessionId?: string) => string;
    /** One side of a picture in the diff, `null` if there is none on this side. */
    diffImage: (repo: string, scope: DiffScope, path: string, side: ImageSide, sessionId?: string) => DiffImage | null;
    /** Saves a pasted image as a file and returns its path. */
    saveImage: (data: ArrayBuffer, type: string) => string;
    note: (path: string) => string;
    /** A Markdown file from a project. */
    doc: (path: string) => string;
    shellOutput: (pid: number) => string;
    /** The end of the output as plain text; `id` is the process id or the terminal. */
    consoleOutput: (kind: 'shell' | 'terminal', id: string) => string;
    stopShell: (pid: number) => void;
    /** Reports when it is finished. Only what is currently running can be watched. */
    watch: (target: WatchTarget) => void;
    /** Stops watching; for Claude's own it also ends what is being waited for. */
    endWatch: (id: string) => void;
    /** This window carries on when it is finished, empty for none. */
    setWatchNext: (id: string, terminalId: string) => void;
    watchOutput: (id: string) => string;
    hidePage: (terminalId: string, url: string) => void;
    /** An image from a selection by Claude as a `data:` address. */
    shownImage: (terminalId: string, url: string, index: number) => string;
    /** Reports which web page is the preview of this Claude window. */
    registerPreview: (terminalId: string, webContentsId: number) => void;
    clearPreviewMarks: (terminalId: string) => void;
    resetPreviewScheme: (terminalId: string) => void;
    openInEditor: (path: string, line?: number) => void;
    about: () => AboutInfo;
    /** Opens the folder with the licenses of Electron, Chromium and MediaPipe. */
    showLicenses: () => void;
    openExternal: (url: string) => void;
    /** The main window tells the detached ones what it shows. */
    follow: (view: View) => void;
    followed: () => View | null;
    /** For the window the page belongs to; the detached preview switches there for it. */
    openInPreview: (url: string, view: View) => void;
    saveSettings: (patch: Partial<Settings>) => Settings;
    /** Empty makes it automatic again. A worktree changes the color of its main project. */
    setProjectColor: (path: string, color: ProjectColor | '') => void;
    /** A picture of the preview, on request only a crop. */
    capturePreview: (webContentsId: number, area?: { x: number; y: number; width: number; height: number }) => string;
    /** Keeps the image stream running and has to come every few seconds. The first time with the last image as the answer. */
    watchSimulator: (udid: string, isFirst: boolean) => Uint8Array | null;
    simulatorInput: (udid: string, input: SimulatorInput) => void;
    simulatorSize: (udid: string) => ScreenSize;
    /** What is at a spot; comes from the app and is only information. */
    describeSimulator: (udid: string, x: number, y: number) => { text: string; rect?: { x: number; y: number; width: number; height: number } };
    /** Screenshot as a file, on request a crop in points. */
    simulatorPicture: (udid: string, area?: { x: number; y: number; width: number; height: number }) => string;
    simulatorApps: (udid: string) => SimulatorApp[];
    launchApp: (udid: string, app: string) => void;
    bootSimulator: (udid: string) => void;
    shutdownSimulator: (udid: string) => void;
    /** Asks macOS for the camera, the first time its own dialog appears. */
    allowCamera: () => boolean;
    /** Program and model of the hand detection, both are in the app. */
    handAssets: () => { wasm: Uint8Array; model: Uint8Array };
    /** Looks for what can be deleted safely. */
    checkSetup: () => SetupCheck[];
    /** Creates the suggested folders in the home folder and uses them. */
    makeFolders: () => void;
    /** Folders on other drives that look like the place for projects. */
    suggestedFolders: () => string[];
    finishSetup: () => void;
    findCleanup: () => CleanupItem[];
    /** Deletes exactly one item from the last search; the answer is its size. */
    removeCleanup: (id: string) => number;
    /** `from` is where it begins, otherwise in the first project folder. */
    chooseFolder: (from?: string) => string | null;
    updateState: () => UpdateState;
    /** Checks and builds the new version and then opens it as a test version. */
    buildUpdate: () => void;
    stopBuild: () => void;
    openTest: () => void;
    discardUpdate: () => void;
    /** Waits until no session is working, then swaps the app. */
    /** `isNow` does not wait for working sessions. */
    applyUpdate: (isNow?: boolean) => void;
    cancelApply: () => void;
    /** Asks GitHub whether there is a newer version. */
    lookForUpdate: () => void;
    downloadUpdate: () => void;
    stopDownload: () => void;
    /** The person has seen how the last swap ended. */
    forgetUpdate: () => void;
    mails: (isForced: boolean) => MailState;
    devicesState: () => DevicesState;
    /** Off closes the port and every connection, paired devices stay. */
    switchDevices: (isOn: boolean) => void;
    renameDevice: (name: string) => void;
    /** Lets one other device pair with this one for two minutes. */
    openPairing: () => void;
    /** How it goes on comes with the event `devices`. */
    pairDevice: (address: string) => void;
    /** The person has seen this code on both devices. */
    confirmPairing: (code: string) => void;
    cancelPairing: () => void;
    testDevice: (id: string) => DeviceTest;
    unpairDevice: (id: string) => void;
    /** The sessions of other devices that are visible, by their keys. What is new in them comes with the event `detail`. */
    watchRemote: (keys: string[]) => void;
    /** Whether this device may give tasks to Claude here. */
    allowDevice: (id: string, isAllowed: boolean) => void;
    /** Sends a prompt to a session of another device. That device decides. */
    sendRemote: (key: string, text: string) => OrderAnswer;
    startRemote: (deviceId: string, project: string, text: string) => OrderAnswer;
    /** Whether this device may operate this computer. Off ends it at once. */
    allowOperating: (id: string, isAllowed: boolean) => void;
    /** A terminal of another device is no longer visible here. */
    leaveTerminal: (terminalId: string) => void;
    /** So much of a terminal on another device is on the screen, only then more comes. */
    terminalDrawn: (terminalId: string, got: number) => void;
    /** What Claude has done in a window of another device; `window` is its device and its id. */
    remoteInfo: (window: string) => WindowInfo;
    remoteDiff: (window: string, repo: string, scope: DiffScope) => DiffOverview;
    remotePatch: (window: string, repo: string, scope: DiffScope, path: string) => string;
    remoteImage: (window: string, repo: string, scope: DiffScope, path: string, side: ImageSide) => DiffImage | null;
    remoteCommits: (window: string, repo: string, amount: number) => CommitList;
    remoteStep: (window: string, stepId: string) => StepDetail;
    /** Folders each device may use, what waits and what went where. */
    sharesState: () => SharesState;
    /** What is in a folder and what of it is private, before it is shared. */
    checkShare: (folder: string) => FolderCheck;
    saveShare: (deviceId: string, share: Omit<Share, 'id'> & { id?: string }) => void;
    removeShare: (deviceId: string, id: string) => void;
    setShares: (deviceId: string, part: { hasRules?: boolean; isFree?: boolean }) => void;
    /** What another device shares with this one. */
    sharesOn: (deviceId: string) => Offer;
    planTransfer: (wish: TransferWish) => TransferPlan;
    transferFiles: (wish: TransferWish, paths: string[]) => TransferResult;
    trayView: (id: string) => TrayView;
    /** `base` is the state of the file the person has seen. */
    acceptFile: (id: string, base: string) => void;
    discardFile: (id: string) => void;
    restoreFile: (id: string) => void;
    /** A file dialog, empty if nothing was chosen. */
    chooseFile: () => string;
    /** The area for a preview of pages over there, `home` is the project. In it `localhost` is the other device. */
    openRemotePreview: (window: string, home: string) => string;
    /** A picture of this preview as a file on the device of the terminal. */
    remotePicture: (terminalId: string, webContentsId: number, area?: { x: number; y: number; width: number; height: number }) => string;
    /** Copies a file to the device of this terminal. The answer is its path there. */
    sendFile: (terminalId: string, name: string, data: ArrayBuffer) => { path: string; system: System };
}

export type RequestName = keyof Requests;

export interface Events {
    snapshot: Partial<Snapshot>;
    detail: SessionDetail;
    /** `isReplay`: drawn once more, its queries have been answered long ago. `got`: to be reported with `terminalDrawn`. */
    terminalData: { id: string; data: string; isReplay?: boolean; got?: number };
    /** An empty screen before everything is drawn again. `windowsBuild` is 0 on a Mac. */
    terminalReset: { id: string; windowsBuild: number };
    /** `isForeign`: another device determines it. */
    terminalSize: TerminalSize & { id: string; isForeign: boolean };
    terminalExit: { id: string };
    simulatorFrame: { udid: string; data: Uint8Array };
    /** A shortcut of the app that was pressed in the preview. */
    shortcut: string;
    follow: View;
    update: UpdateState;
    devices: DevicesState;
    /** Something about shared files has changed, `sharesState` has it. */
    shares: null;
    warning: string;
    /** Someone is back at the app after a break. */
    returned: AwaySpan;
    /** A click on a macOS notification wants the drawer open. */
    openGitHub: null;
    /** A page that should open in the preview, whichever window that is in. */
    openPage: { url: string; at: number; viewId: string };
    /** Claude has just put a page into the preview. */
    page: ShownPage;
    /** `false` as long as the window is minimized or completely behind others. */
    inSight: boolean;
}

export interface Bridge {
    system: System;
    /** Third part of the version of Windows, 0 on the Mac. */
    build: number;
    request<K extends RequestName>(name: K, ...args: Parameters<Requests[K]>): Promise<ReturnType<Requests[K]>>;
    on<K extends keyof Events>(name: K, listener: (payload: Events[K]) => void): () => void;
    write(terminalId: string, data: string): void;
    resize(terminalId: string, cols: number, rows: number): void;
    pathOf(file: File): string;
}
