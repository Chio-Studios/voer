import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectColor } from '../../shared/project-color.ts';
import type { AwaySpan, SpanWork } from '../../shared/away.ts';
import type { DayReview } from '../../shared/day.ts';
import type { GitHubState, GitHubTask, NewIssue } from '../../shared/github.ts';
import type { BackgroundShell, DayProject, OpenTerminal, Project, Service, SessionDetail, SessionSummary, Settings, ShownPage, Skill, Snapshot } from '../../shared/types.ts';
import { pickSpeech, type Speech } from '../../shared/speech.ts';
import { SpokenError, setSpeech } from '../../texts/index.ts';
import { readSpanWorks } from '../away/span-work.ts';
import { backgroundShells, readOutput, stopShell } from '../claude/background.ts';
import { ClaudeStatusFiles, originalStatusLine } from '../claude/claude-status.ts';
import { devScripts } from '../projects/dev-scripts.ts';
import { projectName } from '../projects/git.ts';
import { PROJECT_FILE, readProjectColor, withStoredColor, writeProjectColor } from '../projects/project-file.ts';
import { GitHubFeed } from '../github/github-feed.ts';
import { IssueWatch } from '../github/issues.ts';
import { readNotes } from '../widgets/knowledge.ts';
import { padFolder, Pads } from '../widgets/pads.ts';
import { PreviewControl } from '../preview/preview-control.ts';
import { callPreviewTool } from '../preview/preview-tools.ts';
import { McpServer, type ShareInput, type ShareTool } from '../claude/mcp-server.ts';
import type { ClaudeShares } from '../shares/ClaudeShares.ts';
import { descendants, readProcesses } from '../system/processes.ts';
import { findRepositories, mainFolderOf, readProjects } from '../projects/projects.ts';
import { readServices } from '../projects/services.ts';
import { claudeProblems, runningVersion } from '../claude/claude-check.ts';
import { liveSession, unreadableSessions } from '../claude/live-sessions.ts';
import { Hints } from '../claude/hints.ts';
import { platform } from '../platform/index.ts';
import { Master } from '../claude/master.ts';
import type { MasterDevices } from '../devices/MasterDevices.ts';
import { Relays } from '../claude/relay.ts';
import { Team } from '../claude/team.ts';
import { awaitsTrust, isInProject, projectSettings, skillArgs } from '../claude/workplace.ts';
import { CLAUDE, HOME, Store } from '../app/store.ts';
import { Simulators } from '../simulator/simulators.ts';
import { readSkills } from '../claude/skills.ts';
import { loadLoginPath } from '../lib/tools.ts';
import { Commands } from '../widgets/commands.ts';
import { heldBack, trustRepos } from '../lib/git-guard.ts';
import { explainHeldBack, explainPart, Problems } from '../app/problems.ts';
import { WidgetSources } from '../widgets/widget-sources.ts';
import { readDayReview } from '../day/day-review.ts';
import { readToday } from '../projects/today.ts';
import type { MadeWorktree, WorktreeWish } from '../../shared/project.ts';
import { addWorktree, createWorktree, removeWorktree, slug } from '../projects/worktrees.ts';
import { SystemReader } from '../system/system.ts';
import { RESUME_FILE, resumeInTurn, takeResumeList } from '../claude/resume.ts';
import { Terminals, type SizeListener } from '../claude/terminals.ts';
import { CleanupDesk } from './CleanupDesk.ts';
import { PreviewPages } from './PreviewPages.ts';
import { PushDesk } from './PushDesk.ts';
import { SessionBoard } from './SessionBoard.ts';
import { SnapshotStore } from './SnapshotStore.ts';
import { WorktreeDesk } from './WorktreeDesk.ts';
import { Transcripts } from '../transcripts/transcripts.ts';
import { ApprovalList } from '../approvals/approval-list.ts';
import { Approvals } from '../approvals/Approvals.ts';
import type { Watch } from '../../shared/watches.ts';
import { WatchList } from '../watches/WatchList.ts';
import { Watches } from '../watches/Watches.ts';
import { features, system } from '../../shared/platform.ts';
import { t } from '../../texts/index.ts';

/** Encrypted, remembered keys. As an interface, because they only work in Electron. */
export interface HubSecrets {
    get(key: string, origin: string): Promise<string>;
    set(key: string, origin: string, value: string): Promise<void>;
    /** Forgets everything that no longer belongs to any of these widgets. */
    prune(widgetIds: string[]): void;
}

interface HubEvents {
    onSnapshot: (part: Partial<Snapshot>) => void;
    onDetail: (detail: SessionDetail) => void;
    onData: (id: string, data: string) => void;
    onExit: (id: string) => void;
    onSize: SizeListener;
    onStart: (id: string, viewer: string | undefined) => void;
    /** A session has finished or is asking something while nobody is looking at it. */
    onAttention: (session: SessionSummary) => void;
    /** Claude is showing a page. */
    onPage: (page: ShownPage) => void;
    onFrame: (udid: string, data: Buffer) => void;
    onNewIssues: (issues: NewIssue[]) => void;
    /** Something watched has finished. */
    onWatchEnd: (watch: Watch) => void;
    /** A session has left something for the master. */
    onHint: (from: string) => void;
}

const LIVE_EVERY = 900;
const SERVICES_EVERY = 6000;
const PROJECTS_EVERY = 15_000;
const NOTES_EVERY = 60_000;
const SYSTEM_EVERY = 4000;
const NO_GITHUB: GitHubState = { login: '', own: [], pulls: [], issues: [], boards: [], deploys: [], updatedAt: 0, warnings: [], error: '' };
const SIMULATORS_EVERY = 6000;
/** Size of a terminal nobody has open. */
const UNSEEN_COLUMNS = 150;
const UNSEEN_ROWS = 45;

function startSnapshot(settings: Settings, speech: Speech): Snapshot {
    return { sessions: [], remotes: [], operators: [], waitingFiles: 0, orders: [], terminals: [], projects: [], services: [], notes: [], shells: [], pages: [], previews: [], statuses: [], github: NO_GITHUB, freshIssues: [], builds: [], buildsAt: 0, projectsAt: 0, problems: [], claudeVersion: '', commands: [], approvals: [], relays: [], watches: [], simulators: [], system: null, settings, speech, home: HOME, editors: platform.editors.installed(), ready: false };
}

export function hasTranscript(folder: string, sessionId: string): boolean {
    return readdirSync(folder).some((project) => existsSync(join(folder, project, `${sessionId}.jsonl`)));
}

/** Wires up all sources and polls them at intervals. */
export class Hub {
    readonly transcripts: Transcripts;
    readonly terminals: Terminals;
    readonly store: Store;
    readonly sessions: SessionBoard;
    readonly pages: PreviewPages;
    private readonly folder: string;
    private readonly stand: SnapshotStore;
    readonly simulators: Simulators;
    private readonly mcp: McpServer;
    readonly preview = new PreviewControl({ onChange: (previews) => this.publish({ previews }), explainMissing: (terminalId) => this.pages.explainMissing(terminalId) });
    private readonly master: Master;
    /** The person's other devices, for the tools of the master. */
    elsewhere: MasterDevices | undefined;
    /** The shared folders of paired devices, for the tools of Claude. */
    shares: ClaudeShares | undefined;
    readonly team = new Team({ sessions: () => this.stand.current.sessions, terminals: () => this.terminals.list(), deliver: (terminalId, text, isSent) => this.terminals.deliver(terminalId, text, isSent) });
    readonly relays = new Relays({
        sessions: () => this.stand.current.sessions,
        terminals: () => this.terminals.list(),
        shells: () => this.stand.current.shells,
        messages: async (sessionId) => (await this.transcripts.watch(sessionId))?.messages ?? [],
        isReady: (terminalId) => this.terminals.isReady(terminalId),
        touchedAt: (terminalId) => this.terminals.touchedAt(terminalId),
        send: (terminalId, text) => this.terminals.send(terminalId, text),
        settings: () => this.store.settings,
        publish: (relays) => this.publish({ relays }),
    });
    private readonly systemReader = new SystemReader();
    readonly cleanup = new CleanupDesk(HOME, () => this.stand.current);
    private readonly statusFiles: ClaudeStatusFiles;
    readonly commands = new Commands((commands) => this.publish({ commands }));
    readonly sources: WidgetSources;
    readonly problems = new Problems((problems) => this.publish({ problems }));
    readonly github: GitHubFeed;
    readonly approvals: Approvals;
    readonly watches: Watches;
    private readonly hints: Hints;
    readonly worktrees = new WorktreeDesk({
        workspace: () => this.store.settings.workspace,
        terminals: () => this.terminals.list(),
        boundProject: (terminalId) => this.boundProject(terminalId),
        startClaude: (project) => this.newTerminal('claude', project),
        onCreated: async (path) => this.publish({ projects: await this.readProjects(path) }),
    });
    readonly pushes = new PushDesk({ state: () => this.stand.current, refresh: () => this.refreshProjects() });
    private readonly onHint: (from: string) => void;
    private readonly secrets: HubSecrets;
    private readonly languages: string[];
    private isStopped = false;
    /** A round of reading that began before a color was chosen must not bring back the old one. */
    private colorChanges = 0;
    private isStarted = false;
    private readonly waiting: (() => void)[] = [];

    constructor(folder: string, events: HubEvents, isFocused: () => boolean, secrets: HubSecrets, languages: string[]) {
        this.folder = folder;
        this.languages = languages;
        this.store = new Store(folder);
        trustRepos(this.store.settings.trustedRepos);
        const speech = pickSpeech(this.store.settings.language, languages);
        setSpeech(speech);
        this.stand = new SnapshotStore(startSnapshot(this.store.settings, speech), events.onSnapshot);
        this.secrets = secrets;
        this.hints = new Hints(join(folder, 'hints.json'));
        this.onHint = events.onHint;
        this.github = new GitHubFeed({ state: () => this.stand.current, publish: (part) => {
                this.publish(part);
                if (part.github || part.builds) this.watches.checkGitHub();
            }, problems: this.problems, watch: new IssueWatch(join(folder, 'issues.json')), onNewIssues: events.onNewIssues, isWatching: () => this.watches.isWaitingForGitHub });
        this.watches = new Watches(new WatchList(join(folder, 'watches.json')), {
            state: () => this.stand.current,
            claude: () => ({ sessions: this.transcripts.sessions, live: this.sessions.live }),
            publish: (watches) => this.publish({ watches }),
            onEnd: events.onWatchEnd,
            stopShell: (pid) => this.stopShell(pid),
            cancelWakeup: (terminalId) => this.terminals.cancelWakeup(terminalId),
            touchedAt: (terminalId) => this.terminals.touchedAt(terminalId),
            carryOn: ({ id, running }, text) => {
                this.terminals.deliver(id, text, true);
                if (!running) this.terminals.start(id, 120, 40);
            },
        });
        this.sources = new WidgetSources(() => this.store.settings.widgets, secrets);
        this.statusFiles = new ClaudeStatusFiles(folder);
        this.sessions = new SessionBoard(this.stand, {
            transcripts: () => this.transcripts,
            terminals: () => this.terminals,
            isFocused,
            prunePreviews: (terminalIds) => this.preview.prune(terminalIds),
            onAttention: events.onAttention,
        });
        this.pages = new PreviewPages(this.stand, {
            settings: () => this.store.settings,
            terminals: () => this.terminals.list(),
            expectPage: (terminalId, url) => this.preview.expect(terminalId, url),
            onPage: events.onPage,
            isElsewhere: (terminalId) => this.sessions.isElsewhere(terminalId),
            openPanel: () => void this.saveSettings({ panels: { ...this.store.settings.panels, preview: true } }),
        });
        const list = new ApprovalList(join(folder, 'approvals.json'), (approvals) => this.publish({ approvals }));
        this.publish({ approvals: list.entries });
        this.approvals = new Approvals(list, {
            state: () => this.stand.current,
            closeIssue: (issue) => this.github.closeApproved(issue),
            openSession: (sessionId) => this.openSession(sessionId),
            handOver: (terminalId, text) => this.handOver(terminalId, text),
            newSession: (project, draft) => this.newTerminal('claude', project, draft),
            showPage: (terminalId, page) => void this.pages.show(terminalId, page, true),
            ownerName: () => this.ownerName,
        });
        this.simulators = new Simulators(events.onFrame);
        this.master = new Master({
            ownerName: () => this.ownerName,
            title: () => this.store.settings.masterTitle,
            sessions: () => this.stand.current.sessions,
            terminals: () => this.terminals.list(),
            messages: async (sessionId) => (await this.transcripts.watch(sessionId))?.messages ?? [],
            deliver: (terminalId, text, isSent) => this.terminals.deliver(terminalId, text, isSent),
            takeHints: () => this.hints.take(),
            startClaude: (project, draft, isDraftSent) => this.terminals.create('claude', project, { project, draft, isDraftSent }),
            wake: (terminalId, columns, rows) => void this.terminals.start(terminalId, columns, rows),
            projectRoots: () => this.store.settings.projectRoots,
        });
        this.mcp = new McpServer(folder, {
            ownerName: () => this.ownerName,
            isMaster: (terminalId) => this.terminals.master()?.id === terminalId,
            listSessions: async () => [this.master.list(), await this.elsewhere?.list()].filter(Boolean).join('\n\n'),
            readSession: (session, device) => (this.isElsewhere(device) ? this.otherDevices.read(device, session) : this.master.read(session)),
            sendToSession: (session, prompt, isSent, device) => (this.isElsewhere(device) ? this.otherDevices.send(device, session, prompt, isSent) : this.master.send(session, prompt, isSent)),
            startSession: (project, prompt, isSent, isExtra, device) => (this.isElsewhere(device) ? this.otherDevices.start(device, project, prompt, isSent, isExtra) : this.master.start(project, prompt, isSent, isExtra)),
            projectOf: (terminalId) => this.boundProject(terminalId),
            createWorktree: (terminalId, wish) => this.worktrees.create(terminalId, wish),
            worktreeEvent: async (terminalId, event, input) => {
                if (event !== 'Status') return this.worktrees.answer(terminalId, event, input);
                this.statusFiles.save(input);
                return '';
            },
            useShares: (terminalId, tool, input) => this.useShares(terminalId, tool, input),
            tellMaster: (terminalId, hint) => this.tellMaster(terminalId, hint),
            showSimulator: (terminalId, name, note) => this.pages.showSimulator(terminalId, name, note),
            showPreview: (terminalId, page) => this.pages.show(terminalId, page),
            showImages: (terminalId, choice) => this.pages.showImages(terminalId, choice),
            requestApproval: (terminalId, wish) => this.approvals.request(terminalId, wish),
            hidePreview: (terminalId, url) => (this.pages.hide(terminalId, url), 'No longer in the preview.'),
            listOpen: (terminalId) => this.pages.describeOpen(terminalId),
            usePreview: (terminalId, tool, input) => callPreviewTool(this.preview, terminalId, tool, input),
        });
        this.transcripts = new Transcripts(join(CLAUDE, 'projects'), join(folder, 'transcripts.json'), () => this.sessions.refresh(), events.onDetail, (error) => this.problems.report('transcripts', error));
        this.terminals = new Terminals(
            this.store.terminals,
            {
                onData: events.onData,
                onExit: events.onExit,
                onSize: events.onSize,
                onStart: events.onStart,
                onChange: () => {
                    this.store.saveTerminals(this.terminals.saved());
                    this.sessions.refresh();
                },
            },
            // Shortly after the start the transcripts have not been read yet, but they are already on disk.
            (sessionId) => hasTranscript(join(CLAUDE, 'projects'), sessionId),
            (terminalId) => this.claudeArgs(terminalId),
            (pid) => liveSession(join(CLAUDE, 'sessions'), pid)?.status,
        );
    }

    async finishSetup(): Promise<void> {
        if (this.store.settings.isSetUp) return;
        this.saveSettings({ isSetUp: true });
        await this.start();
    }

    /** Runs once the app is set up, right away if it is already. */
    onStarted(work: () => void): void {
        if (this.isStarted) work();
        else this.waiting.push(work);
    }

    async start(): Promise<void> {
        this.isStarted = true;
        for (const work of this.waiting.splice(0)) work();
        void loadLoginPath();
        await this.mcp.start();
        const master = this.terminals.master();
        if (master && this.store.settings.masterAutostart) this.terminals.start(master.id, 120, 40);
        void resumeInTurn(takeResumeList(join(this.folder, RESUME_FILE)), {
            terminals: () => this.terminals.list(),
            start: (id) => this.terminals.start(id, 120, 40),
            isReady: (id) => this.terminals.isReady(id),
            isStopped: () => this.isStopped,
        });
        this.repeat('sessions', LIVE_EVERY, async () => {
            this.sessions.readLive();
            const claudeVersion = runningVersion(this.sessions.live) || this.stand.current.claudeVersion;
            this.publish({ statuses: this.statusFiles.read(), claudeVersion });
            this.problems.set('claude', claudeProblems(claudeVersion, [...new Set(unreadableSessions(join(CLAUDE, 'sessions')))].concat(this.statusFiles.unreadable ? ['status line: context_window'] : [])));
            await this.relays.tick();
            this.watches.tick();
        });
        this.repeat('services', SERVICES_EVERY, () => this.refreshServices());
        this.repeat('system', SYSTEM_EVERY, () => this.refreshSystem());
        this.repeat('projects', PROJECTS_EVERY, async () => {
            await this.refreshProjects();
            void this.github.start();
        });
        if (features().simulator) this.repeat('simulators', SIMULATORS_EVERY, () => this.refreshSimulators());
        this.repeat('notes', NOTES_EVERY, async () => {
            this.refreshNotes();
            this.problems.set('skills', awaitsTrust(this.store.settings.workspace, CLAUDE) ? [{ ...explainPart('skills'), detail: this.store.settings.workspace }] : []);
        });
    }

    private get ownerName(): string {
        return this.store.settings.ownerName || platform.setup.firstName() || 'the person at the computer';
    }

    /** The notepads are in the knowledge folder, where Claude finds them too; without one, with the app's data. */
    get pads(): Pads {
        return new Pads(padFolder(this.store.settings.knowledgeRoots, CLAUDE, this.folder));
    }

    private isElsewhere(device: string): boolean {
        return device !== '' && !this.elsewhere?.isHere(device);
    }

    private get otherDevices(): MasterDevices {
        if (!this.elsewhere) throw new Error('There are no other devices.');
        return this.elsewhere;
    }

    private async useShares(terminalId: string, tool: ShareTool, { device, folder, path, query, to, file, name, start }: ShareInput): Promise<string> {
        const { shares } = this;
        if (!shares) throw new Error('There are no other devices.');
        const terminal = this.terminals.list().find((entry) => entry.id === terminalId);
        const session = this.stand.current.sessions.find((entry) => entry.id === terminal?.sessionId);
        const caller = { terminalId, isMaster: terminal?.role === 'master', name: session?.title ?? terminal?.title ?? '', project: terminal?.project ?? '' };
        if (tool === 'list_shared') return shares.list(caller, device, folder);
        if (tool === 'search_shared') return shares.search(caller, device, query);
        if (tool === 'read_shared') return shares.read(caller, device, folder, path, start);
        if (tool === 'fetch_shared') return shares.fetch(caller, device, folder, path, to);
        if (tool === 'send_shared') return shares.send(caller, device, folder, file, path);
        return shares.compare(caller, device, name);
    }

    /** Starts a session without anyone having to look at it. */
    wake({ id }: OpenTerminal): void {
        this.terminals.start(id, UNSEEN_COLUMNS, UNSEEN_ROWS);
    }

    /** What Claude Code says about itself right now. The state on the map is up to a second old. */
    statusNow(terminalId: string): string {
        const pid = this.terminals.pidOf(terminalId);
        return pid === undefined ? '' : (liveSession(join(CLAUDE, 'sessions'), pid)?.status ?? '');
    }

    /** From the transcript, also if Claude Code itself does not say that it is waiting. */
    hasQuestion(terminalId: string): boolean {
        const session = this.stand.current.sessions.find((entry) => entry.terminalId === terminalId);
        return session === undefined || session.state === 'asks' || session.hasOpenQuestion === true;
    }

    /** What the connection to the other devices contributes. */
    setShared(part: Partial<Pick<Snapshot, 'remotes' | 'orders' | 'operators' | 'waitingFiles'>>): void {
        this.publish(part);
    }

    snapshot(): Snapshot {
        return this.stand.current;
    }

    refreshNotes(): void {
        const { knowledgeRoots, hiddenFolders } = this.store.settings;
        this.publish({ notes: readNotes(knowledgeRoots, hiddenFolders) });
    }

    saveSettings(patch: Partial<Settings>): Settings {
        const settings = this.store.saveSettings(patch);
        if (patch.trustedRepos) trustRepos(settings.trustedRepos);
        if (patch.widgets) this.secrets.prune(settings.widgets.map((widget) => widget.id));
        const speech = pickSpeech(settings.language, this.languages);
        setSpeech(speech);
        this.publish({ speech, settings });
        if (patch.issueAlerts !== undefined) void this.github.checkIssues().catch(() => undefined);
        if (patch.knowledgeRoots || patch.hiddenFolders) this.refreshNotes();
        if (patch.projectRoots && settings.isSetUp) void this.refreshProjects().then(() => this.github.refresh());
        return settings;
    }

    /** Stored with the project if possible, otherwise in the settings. */
    async setProjectColor(path: string, color: ProjectColor | undefined): Promise<void> {
        const main = mainFolderOf(path);
        if (!main) throw new Error(t.app.notAGitRepo);
        const isStored = await writeProjectColor(main, color);
        this.colorChanges++;
        const isOf = (project: Project) => project.path === main || project.worktreeOf === main;
        const own = new Set([main, path, ...this.stand.current.projects.filter(isOf).map((project) => project.path)]);
        const others = Object.fromEntries(Object.entries(this.store.settings.projectColors).filter(([key]) => !own.has(key)));
        this.saveSettings({ projectColors: isStored || !color ? others : { ...others, [main]: color } });
        this.publish({ projects: this.stand.current.projects.map((project) => (isOf(project) ? withStoredColor(project) : project)) });
        const stored = readProjectColor(main);
        // The file counts first, so the choice would have no effect.
        if (stored && stored !== color) throw new SpokenError(() => t.git.colorCannotBeChanged(PROJECT_FILE));
    }

    fixProblem(id: string): OpenTerminal {
        const { workspace } = this.store.settings;
        return this.terminals.create('shell', workspace, { title: t.sessions.fixProblem, command: this.problems.command(id) });
    }

    runCommand(widgetId: string, blockId: string): void {
        const { key, command, cwd } = this.sources.command(widgetId, blockId, this.stand.current.projects.map((project) => project.path));
        this.commands.start(key, command, cwd);
    }

    seeIssues(): void {
        this.publish({ freshIssues: [] });
    }

    openMaster(): OpenTerminal {
        const { workspace, masterTitle } = this.store.settings;
        return this.terminals.master() ?? this.terminals.create('claude', workspace, { role: 'master', title: masterTitle });
    }

    private claudeArgs(terminalId: string): string[] {
        const { settings } = this.store;
        const terminal = this.terminals.list().find((entry) => entry.id === terminalId);
        const places = { claude: CLAUDE, data: this.folder, scratch: platform.claude.scratch() };
        const isBound = terminal !== undefined && isInProject(terminal, settings.workspace);
        // `configFor` assigns the key, the file for the hooks needs it.
        const config = this.mcp.configFor(terminalId);
        const callFile = this.mcp.hookFileFor(terminalId);
        const own = this.statusFiles.settings(settings.ownStatusLine ? originalStatusLine(CLAUDE) : '', { ...(isBound ? projectSettings(terminal.cwd, settings, places) : {}), hooks: platform.claude.hooks(callFile) }, callFile);
        // `--add-dir` takes everything up to the next option, so it is never at the end.
        return [...(isBound ? skillArgs(settings.workspace, places) : []), '--mcp-config', config, '--settings', own, ...this.masterArgs(terminalId), ...settings.claudeArgs];
    }

    private boundProject(terminalId: string): string | undefined {
        const { workspace, staysInProject } = this.store.settings;
        const terminal = this.terminals.list().find((entry) => entry.id === terminalId);
        return staysInProject && terminal && isInProject(terminal, workspace) ? terminal.cwd : undefined;
    }

    private tellMaster(terminalId: string, { project, text }: { project: string; text: string }): string {
        const terminal = this.terminals.list().find((entry) => entry.id === terminalId);
        const from = this.stand.current.sessions.find((entry) => entry.id === terminal?.sessionId)?.title ?? terminal?.title ?? t.sessions.aSession;
        this.hints.add({ from, project, text });
        this.onHint(from);
        return 'The master reads it as soon as it gets the current state.';
    }

    private masterArgs(terminalId: string): string[] {
        const { masterRemote, masterTitle } = this.store.settings;
        if (this.terminals.master()?.id !== terminalId) return [];
        return ['--name', masterTitle, ...(masterRemote ? ['--remote-control', masterTitle] : [])];
    }

    openSession(sessionId: string): OpenTerminal {
        const open = this.terminals.ofSession(sessionId);
        if (open) return open;
        if (this.sessions.live.some((entry) => entry.sessionId === sessionId)) throw new Error(t.sessions.thisSessionIsAlreadyRunning);
        const session = this.transcripts.sessions.find((entry) => entry.id === sessionId);
        if (!session) throw new Error(t.sessions.thisSessionNoLongerExists);
        return this.terminals.create('claude', session.cwd, { sessionId, title: session.title || t.sessions.untitled });
    }

    /** Both start in the chosen project, without a project in the workspace folder. */
    newTerminal(kind: OpenTerminal['kind'], project?: string, draft?: string): OpenTerminal {
        const { workspace } = this.store.settings;
        const focus = project && project !== workspace ? project : undefined;
        return this.terminals.create(kind, focus ?? workspace, { ...(focus ? { project: focus } : {}), ...(draft ? { draft } : {}) });
    }

    async closeTerminal(id: string): Promise<void> {
        const inside = this.terminals.list().find((entry) => entry.belongsTo === id);
        const pid = inside && this.terminals.pidOf(inside.id);
        if (inside && pid !== undefined) {
            const processes = await readProcesses();
            if (descendants(processes, pid).some((child) => child !== pid)) this.terminals.release(inside.id);
        }
        this.terminals.close(id);
        this.mcp.forget(id);
    }

    handOver(terminalId: string, text: string): void {
        const terminal = this.terminals.list().find((entry) => entry.id === terminalId);
        const session = this.stand.current.sessions.find((entry) => entry.id === terminal?.sessionId);
        // With an open question the text lands in the selection instead of the input.
        if (session?.state === 'asks') throw new Error(t.sessions.isWaitingForAnAnswer(session.title));
        this.terminals.handOver(terminalId, text);
    }

    /** A session with an issue or PR as its task; it is in the input and waits for Enter. */
    async startTask({ task, project, inWorktree }: { task: GitHubTask; project: string; inWorktree: boolean }): Promise<OpenTerminal> {
        const worktree = inWorktree ? await addWorktree(project, this.store.settings.workspace, task) : undefined;
        const place = worktree ? t.sessions.workOnlyInTheWorktree(worktree.path, worktree.branch) : t.sessions.project2(project);
        const command = `gh ${task.kind === 'issue' ? 'issue' : 'pr'} view ${task.number} --repo ${task.repo} --comments`;
        const draft = t.sessions.firstRead(task.kind === 'issue' ? 'Issue' : 'Pull Request', task.repo, task.number, task.title, place, command);
        if (worktree) this.publish({ projects: await this.readProjects(worktree.path) });
        return this.newTerminal('claude', worktree?.path ?? project, draft);
    }

    /** A worktree from the project view, on request with Claude started in it. */
    async makeWorktree({ project, name, base, task, startsClaude }: WorktreeWish): Promise<MadeWorktree> {
        const { workspace } = this.store.settings;
        if (!task && !/[\p{L}\p{N}]/u.test(name)) throw new Error(t.sessions.giveTheWorktreeAName);
        const short = slug(name);
        const { path } = task ? await addWorktree(project, workspace, task, base) : await createWorktree(project, workspace, { name: short, branch: short, base });
        this.publish({ projects: await this.readProjects(path) });
        if (!startsClaude) return { path };
        return { path, terminal: task ? await this.startTask({ task, project, inWorktree: true }) : this.newTerminal('claude', path) };
    }

    async dropWorktree(path: string): Promise<void> {
        const project = this.stand.current.projects.find((entry) => entry.path === path);
        if (!project?.worktreeOf) throw new Error(t.sessions.thisIsNotAWorktree);
        if (this.cleanup.isActive(path)) throw new Error(t.sessions.someoneIsWorkingHereRight);
        await removeWorktree(path);
        this.publish({ projects: this.stand.current.projects.filter((entry) => entry.path !== path) });
    }

    /** Starts a dev server in its own terminal, where its output is shown too. */
    startDev(project: string, script: string): OpenTerminal {
        if (!devScripts(project).includes(script)) throw new Error(t.sessions.thisCommandDoesNotExist);
        return this.terminals.create('shell', project, { project, title: `${projectName(project).name}: ${script}`, command: platform.shell.typed(script) });
    }

    async stopService(pid: number, port: number): Promise<void> {
        const processes = await readProcesses();
        const services = await this.readServices(processes);
        if (!services.some((service) => service.isDev && service.pid === pid && service.port === port)) throw new Error(t.sessions.thisServiceIsNoLonger);
        const owner = this.terminals.ownerOf((root) => descendants(processes, root).includes(pid));
        const isShell = this.terminals.list().some((terminal) => terminal.id === owner && terminal.kind === 'shell');
        // In our own terminal Ctrl+C also ends the wrapper around it, for example turbo.
        if (owner && isShell) {
            this.terminals.write(owner, '\x03');
            if (system() === 'windows') setTimeout(() => this.terminals.confirmStop(owner), 700);
        }
        else process.kill(pid, 'SIGTERM');
        setTimeout(() => void this.refreshServices(), 1500);
    }

    skills(): Skill[] {
        return readSkills([join(CLAUDE, 'skills'), join(this.store.settings.workspace, '.claude/skills')]);
    }

    today(): Promise<DayProject[]> {
        return readToday(this.stand.current.projects, this.stand.current.sessions, this.store.settings.workspace);
    }

    dayReview(): Promise<DayReview> {
        const { settings, github } = this.stand.current;
        return readDayReview({ folder: settings.dayFolder, own: github.own, projects: () => this.today() });
    }

    /** What these sessions changed and committed during that time. */
    spanWork(sessionIds: string[], span: AwaySpan): Promise<SpanWork[]> {
        const wanted = this.stand.current.sessions.filter((session) => sessionIds.includes(session.id));
        return readSpanWorks(wanted, span, (sessionId) => this.transcripts.work(sessionId));
    }

    private repeat(part: string, every: number, work: () => Promise<void>): void {
        const round = async () => {
            if (this.isStopped) return;
            try {
                await work();
                this.problems.clear(part);
            } catch (error) {
                this.problems.report(part, error);
            }
            setTimeout(round, every);
        };
        void round();
    }

    stop(): void {
        this.isStopped = true;
        this.commands.stopAll();
        this.terminals.stopAll();
        this.mcp.stop();
        this.simulators.stop();
        platform.processes.stop();
    }

    async refreshSimulators(): Promise<void> {
        this.publish({ simulators: await this.simulators.list() });
    }

    shellOutput(pid: number): string {
        const { output } = this.shell(pid);
        return output ? readOutput(output) : '';
    }

    async stopShell(pid: number): Promise<void> {
        stopShell(await readProcesses(), this.shell(pid));
        await this.refreshServices();
    }

    private shell(pid: number): BackgroundShell {
        const shell = this.stand.current.shells.find((entry) => entry.pid === pid);
        if (!shell) throw new Error(t.sessions.thisShellIsNoLonger);
        return shell;
    }

    private async refreshSystem(): Promise<void> {
        const { sessions, services, projects } = this.stand.current;
        const names = new Map(projects.map((project) => [project.path, project.name]));
        this.publish({ system: await this.systemReader.read(this.store.settings.workspace, { live: this.sessions.live, sessions, services, projectName: (repo) => names.get(repo) ?? projectName(repo).name }) });
    }

    private readServices(processes: Awaited<ReturnType<typeof readProcesses>>): Promise<Service[]> {
        const { workspace } = this.store.settings;
        const projects = new Set(this.stand.current.projects.map((project) => project.path).filter((path) => path !== workspace));
        const started = new Map([...this.terminals.folders(), ...this.sessions.live.map(({ pid, cwd }): [number, string] => [pid, cwd])]);
        return readServices({ ownPid: process.pid, processes, projects, started });
    }

    private async refreshServices(): Promise<void> {
        const processes = await readProcesses();
        const services = await this.readServices(processes);
        this.publish({ services, shells: backgroundShells(processes, this.sessions.live, this.transcripts.sessions, services) });
        this.watches.readClaude();
    }

    /** Only after a click. From then on Git runs in this repo as it does everywhere else. */
    async trustRepo(key: string): Promise<void> {
        if (!heldBack().some((entry) => entry.key === key)) return;
        this.saveSettings({ trustedRepos: [...this.store.settings.trustedRepos, key] });
        await this.refreshProjects();
    }

    private async refreshProjects(): Promise<void> {
        this.publish({ projects: await this.readProjects(), projectsAt: this.stand.current.projectsAt || Date.now() });
        this.problems.set('repos', explainHeldBack(heldBack(), (repo) => projectName(repo).name));
    }

    private async readProjects(...more: string[]): Promise<Project[]> {
        const { colorChanges } = this;
        const fromSessions = more.concat( this.stand.current.sessions.flatMap((session) => session.repos));
        const projects = await readProjects(findRepositories(this.store.settings.projectRoots, fromSessions));
        return colorChanges === this.colorChanges ? projects : projects.map(withStoredColor);
    }

    private publish(part: Partial<Snapshot>): void {
        this.stand.publish(part);
    }
}
