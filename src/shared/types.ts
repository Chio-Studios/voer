import type { ProjectColor } from './project-color.ts';
import type { AppIcon } from './app-icons.ts';
import type { Theme } from './themes.ts';
import type { LanguageChoice, Speech } from './speech.ts';
import type { GitHubBuild, GitHubState } from './github.ts';
import type { Simulator } from './simulator.ts';
import type { SystemLoad } from './system.ts';
import type { Editor } from './setup.ts';
import type { Problem } from './problems.ts';
import type { CommandRun, WidgetEntry } from './widgets.ts';
import type { ShownImage } from './images.ts';
import type { Approval } from './approvals.ts';
import type { PushRule } from './push.ts';
import type { Relay } from './relay.ts';
import type { Watch } from './watches.ts';
import type { Operator, Order, RemoteSession } from './devices.ts';
import type { BranchCount } from './project.ts';

/** `asks`: Claude is waiting for an answer. `done`: finished and not looked at yet. `ready`: open and quiet. */
export type SessionState = 'busy' | 'asks' | 'done' | 'ready' | 'paused' | 'ended';

export type ToolMix = [read: number, edit: number, terminal: number, browser: number, team: number];

export interface SessionSummary {
    id: string;
    title: string;
    cwd: string;
    /** Git repos the session has worked in, the latest first. */
    repos: string[];
    startedAt: number;
    updatedAt: number;
    toolCount: number;
    messageCount: number;
    /** How often it read, edited, worked in the terminal, in the browser and in the team. */
    mix: ToolMix;
    /** The most used tools with their count. */
    topTools: [string, number][];
    /** Usage per day (`2026-12-23`), weighted like the prices: for comparing, not for billing. */
    usage: Record<string, number>;
    lastText: string;
    lastStep: string;
    state: SessionState;
    /** Terminal in this app; missing if the session runs elsewhere or not at all. */
    terminalId?: string;
    /** Runs in a foreign terminal, for example iTerm. */
    external: boolean;
    /** Paused or ended while a question was open. */
    hasOpenQuestion?: boolean;
    /** For a worker, the session it works for. */
    lead?: string;
    /** For a worker, what it is about, in a few words. */
    task?: string;
    /** Since when it has been working without a break, as far as the app has seen it. */
    busySince?: number;
    /** When it last finished. */
    finishedAt?: number;
    /** The session this one came from through `/clear`. */
    previous?: string;
}

export interface Step {
    id: string;
    at: number;
    tool: string;
    label: string;
    state: 'running' | 'ok' | 'error';
    durationMs?: number;
    images: number;
}

export interface StepDetail {
    input: string;
    output: string;
}

/** What a worker should do and what it last reported. */
export interface WorkerReport {
    brief: string;
    report: string;
}

export interface ShotRef {
    /** The tool the image comes from, or the message it was attached to. */
    stepId: string;
    from: 'user' | 'claude';
    index: number;
    at: number;
    label: string;
}

export interface ChatMessage {
    at: number;
    from: 'user' | 'claude';
    text: string;
}

export interface SessionDetail {
    id: string;
    steps: Step[];
    shots: ShotRef[];
    messages: ChatMessage[];
    ports: number[];
}

export interface OpenTerminal {
    id: string;
    kind: 'claude' | 'shell';
    cwd: string;
    /** The project it is about. Older sessions were started in the start folder nevertheless. */
    project?: string;
    title: string;
    sessionId?: string;
    /** For a terminal, the Claude window it is in. That is where to switch, it has no place of its own. */
    belongsTo?: string;
    /** The master has no tab, it lies in the drawer. */
    role?: 'master';
    running: boolean;
}

export interface Project {
    path: string;
    /** Main project, if this is a Git worktree. */
    worktreeOf?: string;
    name: string;
    /** Chosen by the person and stored with the project, worktrees have that of their main folder. */
    color?: ProjectColor;
    /** `owner/name` on GitHub, otherwise empty. */
    github: string;
    group: string;
    branch: string;
    changed: number;
    ahead: number;
    behind: number;
    lastCommit: string;
    lastCommitAt: number;
    /** Commits per day of the last four weeks, today is at the end. */
    commitDays: number[];
    /** Local branches; missing for worktrees, they share those of the main folder. */
    branches?: BranchCount;
}

/** `session`: only what this session has touched since its beginning, committed or not. */
/** `commit` is the last one, with an id behind it a specific one. */
export type DiffScope = 'session' | 'working' | 'unpushed' | 'commit' | `commit:${string}`;

export interface DiffFile {
    path: string;
    status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';
    added: number;
    removed: number;
    binary: boolean;
    /** A picture that was only moved: its path before. */
    movedFrom?: string;
    /** Only for pictures: another text means another version, before or after. */
    mark?: string;
}

export interface DiffOverview {
    repo: string;
    scope: DiffScope;
    title: string;
    files: DiffFile[];
    /** From another device, and not all files did fit. */
    isCut?: boolean;
}

export interface ListedCommit {
    sha: string;
    subject: string;
    author: string;
    at: number;
    isMerge: boolean;
}

export interface CommitList {
    /** `unpushed`: only what is not on the server. `pushed`: everything is there. `alone`: there is no state on the server to compare with. */
    kind: 'unpushed' | 'pushed' | 'alone';
    commits: ListedCommit[];
    /** How many there are altogether. */
    total: number;
}

export interface Service {
    port: number;
    pid: number;
    command: string;
    cwd: string;
    /** The Git repo the service runs from, otherwise its folder. */
    repo: string;
    title: string;
    isPage: boolean;
    /** Started from a project. Everything else runs permanently and is never ended here. */
    isDev: boolean;
}

/** A shell that a Claude window has running in the background. */
export interface BackgroundShell {
    pid: number;
    sessionId: string;
    label: string;
    command: string;
    startedAt: number;
    ports: number[];
    /** File with the output, empty if unknown. */
    output: string;
    /** Claude Code's id for it, missing if its start is not in any transcript. */
    taskId?: string;
}

/** Where the lines in the console come from: background shell, own terminal or the page itself. */
export interface ConsoleSource {
    kind: 'shell' | 'terminal' | 'page';
    id: string;
    label: string;
}

/** A page Claude wants to show in the preview. */
export interface ShownPage {
    terminalId: string;
    url: string;
    title: string;
    note: string;
    at: number;
    /** A selection of images instead of a web page. */
    images?: ShownImage[];
    /** The person should pick one of the images, otherwise they are only there to look at. */
    isChoice?: boolean;
}

export type PreviewWidth = 'full' | 'phone';
export type PreviewScheme = 'system' | 'light' | 'dark';

/** A preview that Claude is using or has used until just now. */
export interface PreviewUse {
    terminalId: string;
    isActing: boolean;
    /** How many spots Claude has marked there. */
    marks: number;
    scheme: PreviewScheme;
    /** Width Claude has switched to, and when. */
    width?: { value: PreviewWidth; at: number };
}

export interface Limit {
    /** Percent. */
    used: number;
    resetsAt: number;
}

export interface PromptCache {
    isWarm: boolean;
    expiresAt: number;
}

export interface ClaudeStatus {
    sessionId: string;
    updatedAt: number;
    model: string;
    effort: string;
    contextUsed: number;
    contextTokens: number;
    contextSize: number;
    cost: number;
    durationMs: number;
    added: number;
    removed: number;
    fiveHours?: Limit;
    week?: Limit;
    cache?: PromptCache;
}

export interface Note {
    id: string;
    path: string;
    title: string;
    folder: string;
    excerpt: string;
    links: string[];
}

/** What is shown large. `terminal` is a window of this app, `session` a transcript without its own window, `task` an issue or PR with its address, `doc` a Markdown file from a project with its path, `remote` a session on another device with its key. */
export type View = { kind: 'terminal' | 'session' | 'project' | 'note' | 'task' | 'doc' | 'remote'; id: string };

export interface Skill {
    name: string;
    description: string;
}

/** The person's own text snippet for Claude's input. */
export interface PromptTemplate {
    id: string;
    title: string;
    text: string;
}

/** A radio station with the address of its stream. */
export interface Station {
    name: string;
    url: string;
}

export interface PadFile {
    /** File name without extension: the project name in lower case or `general`. */
    name: string;
    path: string;
    updatedAt: number;
}

export interface SearchHit {
    sessionId: string;
    text: string;
}

export interface DayProject {
    path: string;
    name: string;
    commits: string[];
    sessions: { id: string; title: string }[];
}

export type PanelKind = 'steps' | 'diff' | 'preview';
/** Parts that may go into a window of their own. */
export type DetachableKind = Exclude<PanelKind, 'steps'>;

export type BarHeight = 'auto' | 'compact' | 'tall';

export interface Settings {
    theme: Theme;
    /** Only accent and warning stay colored, everything else is gray. */
    fewColors: boolean;
    /** Icon in the Dock. */
    appIcon: AppIcon;
    sound: boolean;
    /** The master and sessions without a project start here; skills and memory come from here. */
    workspace: string;
    projectRoots: string[];
    knowledgeRoots: string[];
    /** Folder names that never appear on the map. */
    hiddenFolders: string[];
    /** Additional arguments for every Claude window, for example `--model`. */
    claudeArgs: string[];
    /** Size of the whole interface, 1 is normal. */
    /** Sessions in a project only change files there. */
    staysInProject: boolean;
    /** Every project has its own sign-ins in the preview. */
    separateLogins: boolean;
    /** Height of the bars; “auto” depends on the width of the window. */
    bars: BarHeight;
    textScale: number;
    /** Text size in the terminals in pixels. */
    terminalSize: number;
    panels: Record<PanelKind, boolean>;
    detached: DetachableKind[];
    language: LanguageChoice;
    /** Color name per project path. */
    projectColors: Record<string, string>;
    templates: PromptTemplate[];
    /** The person's own radio stations, the app brings none. */
    stations: Station[];
    /** All widgets in their order. */
    widgets: WidgetEntry[];
    /** Also reach the master from a phone and through claude.ai (Remote Control). */
    masterRemote: boolean;
    /** The first setup is done, nothing starts before that. */
    isSetUp: boolean;
    /** Empty means as in the macOS account. */
    ownerName: string;
    /** Id from `Snapshot.editors`, empty means the first one found. */
    editor: string;
    /** Command that lists unread mail, empty means no mail in the overview. */
    mailCommand: string;
    /** It appears there under this name. */
    masterTitle: string;
    /** Start the master when the app starts. */
    masterAutostart: boolean;
    /** Also show the person's own status line in the Claude window. */
    ownStatusLine: boolean;
    /** Show images from the conversation below the terminal. */
    showShots: boolean;
    /** Announce new issues in the app and in macOS. */
    issueAlerts: boolean;
    /** Repos that may start programs from their own Git settings, as keys from `git-guard.ts`. */
    trustedRepos: string[];
    /** Ask GitHub once a day whether there is a new version of the app. */
    updateCheck: boolean;
    /** Repos (`owner/repo`) in which approving something closes its issue. */
    closesIssues: string[];
    /** Repos (`owner/repo`) in which the app never closes an issue. */
    keepIssuesOpen: string[];
    /** Folder with the written day reviews (`day-2026-12-24.md`), empty means none. */
    dayFolder: string;
    /** Time such as `18:00` at which the review opens by itself; empty means never. */
    dayReviewAt: string;
    /** The person's own task for the handoff to a fresh session, empty means the built-in one. */
    relayText: string;
    /** Clear and carry on after the follow-up prompt without asking. */
    relayAuto: boolean;
    /** After this many minutes of break the app shows what has happened in the meantime; 0 means never. */
    awayMinutes: number;
    /** What a push causes, per repo or `owner/repo:branch`. Without an entry the app detects it itself. */
    pushRules: Record<string, PushRule>;
}

export interface Snapshot {
    sessions: SessionSummary[];
    /** Open sessions of the person's other devices. */
    remotes: RemoteSession[];
    /** Which windows of this computer are open on other devices. */
    operators: Operator[];
    /** Files from or for other devices that wait for a decision. */
    waitingFiles: number;
    /** What other devices wanted done here, the latest first. */
    orders: Order[];
    terminals: OpenTerminal[];
    projects: Project[];
    services: Service[];
    notes: Note[];
    shells: BackgroundShell[];
    pages: ShownPage[];
    previews: PreviewUse[];
    statuses: ClaudeStatus[];
    builds: GitHubBuild[];
    /** When it was last checked, 0 before the first time. */
    buildsAt: number;
    projectsAt: number;
    problems: Problem[];
    /** Version of the running Claude Code, empty until one has run. */
    claudeVersion: string;
    commands: CommandRun[];
    github: GitHubState;
    /** Addresses of the issues added since the last look into the drawer. */
    freshIssues: string[];
    approvals: Approval[];
    relays: Relay[];
    /** What is being waited for, and what has just finished. */
    watches: Watch[];
    simulators: Simulator[];
    /** Load of the computer, missing until the first measurement. */
    system: SystemLoad | null;
    settings: Settings;
    speech: Speech;
    home: string;
    editors: Editor[];
    ready: boolean;
}
