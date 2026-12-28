import type { RemoteSession } from '../../shared/devices.ts';
import { lastPart } from '../../shared/paths.ts';
import type { GitHubIssue, GitHubPull, GitHubTask } from '../../shared/github.ts';
import type { SessionState, SessionSummary, Snapshot } from '../../shared/types.ts';
import { count, duration, shortPath, when } from '../lib/format.ts';
import { liveNow } from '../project/facts.ts';
import { BUILD_COLORS, BUILD_TEXT, buildState } from '../lib/builds.ts';
import { projectColor } from '../lib/colors.ts';
import type { View } from '../lib/store.ts';
import { checksText, projectOf, pullNote, shortRepo } from '../lib/github-text.ts';
import { needsYou, openTabs, STATE_TEXT } from '../lib/tabs.ts';
import { isStuck, teamChips, workersOf, workerText } from '../lib/team.ts';
import { isReadyToMerge, pullReason } from '../lib/waiting.ts';
import { filterTasks, isPull, isQuietUpdate, sortTasks, type TaskFilter, type TaskOrder } from '../lib/task-order.ts';
import { NO_PLACES, type Places, type Seat } from './places.ts';
import { byAlphabet, dateFormat } from '../../shared/words.ts';
import { t } from '../../texts/index.ts';

export type NodeKind = 'session' | 'project' | 'folder' | 'note' | 'task' | 'tool';
export type SortKey = 'recent' | 'state' | 'tools' | 'messages' | 'duration' | 'name';

export interface Bar {
    short: string;
    name: string;
    /** 0 to 1, for the length of the bar. */
    share: number;
    text: string;
}

export interface CardContent {
    glyph: SessionState | Exclude<NodeKind, 'task'> | 'issue' | 'pull';
    eyebrow: string;
    /** Name of the other device a session is on. */
    device?: string;
    /** Small detail at the top right, for example when. */
    tag: string;
    title: string;
    claim: string;
    meta: string;
    /** `meta` is the name of the project the card has its color from. */
    isProject?: boolean;
    /** Small colored details, for example labels or what is still open. */
    chips: { name: string; color: string }[];
    /** What the workers of a session are doing, most urgent first. Only shown where there is no room for `chips`. */
    team?: CardContent['chips'];
    /** How full the context of an open session is, 0 to 1. */
    context?: number;
    /** `mix` splits a whole into fixed kinds, `days` is a history. */
    chart: 'mix' | 'days';
    barsTitle: string;
    bars: Bar[];
    factors: Omit<Bar, 'short'>[];
    /** For a project: what is going on there, per row a glyph, the text and a number. */
    rows?: { icon: SessionState | 'session' | 'folder' | 'branch' | 'tool' | 'live'; text: string; amount: string }[];
    /** The project can be opened the way it last was. */
    canResume?: boolean;
    /** Shown on very small cards instead of the details. */
    dots?: string[];
    foot: string;
}

export interface MapNode {
    id: string;
    kind: NodeKind;
    state?: SessionState;
    /** Folder of a note. */
    parent?: string;
    /** For a worker, the session it stands with. */
    lead?: string;
    /** May be stuck or is finished; for a lead it applies to its workers. */
    alert?: 'stuck' | 'finished';
    view?: View;
    content: CardContent;
    /** Issue or PR on GitHub. */
    task?: GitHubTask & { url: string };
    /** Project of a session or task, for the grid. */
    project?: string;
    /** On another device; `away` if that is not connected. */
    remote?: 'here' | 'away';
    isOpen: boolean;
    /** Worked on today or open right now; stands large on the map. */
    isActive?: boolean;
    /** How much height a widget needs compared with the others. */
    weight?: number;
    /** What it is waiting for is good news, such as a PR that can be merged. */
    isGood?: boolean;
    /** Height in pixels that the content of a widget needs. */
    need?: number;
    /** Color of the project, if it has one. */
    color?: string;
    metrics: Record<SortKey, number>;
    scores: Record<SortKey, string>;
    search: string;
}

export interface Edge {
    from: string;
    to: string;
    verb: string;
    /** Only touched along the way, the map does not draw such connections in the background. */
    isMinor?: boolean;
}

export interface Graph {
    nodes: MapNode[];
    byId: Map<string, MapNode>;
    edges: Edge[];
    neighbors: Map<string, Set<string>>;
    /** All open issues and PRs, including those hidden on the map. */
    openTasks: number;
    places: Places;
}

export const mixNames = (): [short: string, name: string][] => [
    [t.map.read2, t.map.read],
    [t.map.edit2, t.map.edit],
    [t.map.term, t.map.terminal],
    [t.map.web, t.map.browser],
    [t.map.team, t.map.teamAndServices],
];

const DAY = 86_400_000;
const DAY_NAME = dateFormat({ weekday: 'short', day: '2-digit', month: '2-digit' });
const dayName = (at: number) => DAY_NAME.format(at);
const STATE_RANK: Record<SessionState, number> = { asks: 6, done: 5, busy: 4, ready: 3, paused: 2, ended: 1 };
const plain = (text: string) => text.replace(/[*`#]/g, '').trim();
/** The square root makes small shares visible too, the number next to it stays the real one. */
const share = (value: number, most: number) => (most > 0 ? Math.sqrt(value / most) : 0);

function alertOf(session: SessionSummary, workers: SessionSummary[], now: number): Pick<MapNode, 'alert'> {
    if ([session, ...workers].some((entry) => isStuck(entry, now))) return { alert: 'stuck' };
    return session.lead && session.state === 'ended' ? { alert: 'finished' } : {};
}

function workerChips(worker: SessionSummary, now: number): CardContent['chips'] {
    if (isStuck(worker, now)) return [{ name: t.map.mayBeStuck, color: 'var(--alert)' }];
    return worker.state === 'ended' ? [{ name: t.map.finished, color: 'var(--green)' }] : [];
}

/** Shows for a day that another device has worked in this session. */
function outsideChips(orders: Snapshot['orders'], sessionId: string): CardContent['chips'] {
    const last = orders.find((order) => order.session === sessionId && !order.refusal);
    return last && Date.now() - last.at < DAY ? [{ name: t.devices.from(last.deviceName), color: 'var(--blue)' }] : [];
}

function sessionNode(session: SessionSummary, data: Snapshot, project: string | undefined, now: number): MapNode {
    const most = Math.max(...session.mix, 1);
    const top = session.topTools[0]?.[1] ?? 1;
    const status = data.statuses.find((entry) => entry.sessionId === session.id);
    const span = Math.max(0, session.updatedAt - session.startedAt);
    const nameOf = (path: string) => data.projects.find((entry) => entry.path === path)?.name ?? '';
    // The one that gives the card its color comes first.
    const projects = [...new Set([...(project ? [project] : []), ...session.repos])].map(nameOf).filter(Boolean);
    const workers = workersOf(data.sessions, session.id);
    const team = teamChips(workers, now);
    const isLeadOpen = data.sessions.some((entry) => entry.id === session.lead && entry.state !== 'ended');
    return {
        id: session.id,
        kind: 'session',
        state: session.state,
        view: session.terminalId ? { kind: 'terminal', id: session.terminalId } : { kind: 'session', id: session.id },
        isOpen: session.state !== 'ended' || isLeadOpen,
        ...(session.lead ? { lead: session.lead } : {}),
        ...alertOf(session, workers, now),
        ...(project ? { project } : {}),
        content: {
            glyph: session.state,
            eyebrow: session.lead ? t.map.worker(workerText(session, now)) : STATE_TEXT[session.state],
            ...(team.length > 0 ? { team } : {}),
            tag: when(session.updatedAt),
            title: session.title,
            claim: session.state === 'busy' || session.state === 'asks' ? session.lastStep : plain(session.lastText),
            meta: session.task ?? projects.join(', '),
            ...(!session.task && project ? { isProject: true } : {}),
            chips: session.lead ? workerChips(session, now) : [...outsideChips(data.orders, session.id), ...team],
            ...(status && session.state !== 'ended' ? { context: status.contextUsed / 100 } : {}),
            chart: 'mix',
            barsTitle: t.map.toolMix,
            bars: mixNames().map(([short, name], index) => ({ short, name, share: share(session.mix[index] ?? 0, most), text: String(session.mix[index] ?? 0) })),
            factors: session.topTools.slice(0, 3).map(([name, amount]) => ({ name, share: share(amount, top), text: String(amount) })),
            foot: `${count(session.messageCount, t.map.message, t.map.messages)}, ${count(session.toolCount, t.map.tool, t.map.tools)}`,
        },
        metrics: { recent: session.updatedAt, state: STATE_RANK[session.state] * 1e14 + session.updatedAt, tools: session.toolCount, messages: session.messageCount, duration: span, name: 0 },
        scores: { recent: when(session.updatedAt), state: STATE_TEXT[session.state], tools: String(session.toolCount), messages: String(session.messageCount), duration: duration(span) || '0 s', name: '' },
        search: `${session.title} ${session.lastText} ${projects.join(' ')}`.toLowerCase(),
    };
}

/** A session on another device, in the words of that device. The project here only gives it its place in the grid. */
function remoteNode(session: RemoteSession, projects: Snapshot['projects']): MapNode {
    const { key, state, deviceName, isAway, updatedAt, toolCount, messageCount } = session;
    const most = Math.max(...session.mix, 1);
    const top = session.topTools[0]?.[1] ?? 1;
    const project = session.github ? projects.find((entry) => entry.github === session.github && !entry.worktreeOf)?.path : undefined;
    const span = Math.max(0, updatedAt - session.startedAt);
    const stateText = isAway ? t.devices.awayShort : STATE_TEXT[state];
    return {
        id: key,
        kind: 'session',
        state: isAway ? 'paused' : state,
        remote: isAway ? 'away' : 'here',
        view: { kind: 'remote', id: key },
        isOpen: true,
        ...(project ? { project } : {}),
        content: {
            glyph: isAway ? 'paused' : state,
            eyebrow: stateText,
            device: deviceName,
            tag: when(updatedAt),
            title: session.title,
            claim: state === 'busy' || state === 'asks' ? session.lastStep : plain(session.lastText),
            meta: session.project,
            ...(project ? { isProject: true } : {}),
            chips: session.workers > 0 ? [{ name: t.devices.workers(session.workers), color: 'var(--accent)' }] : [],
            ...(session.context === undefined ? {} : { context: session.context / 100 }),
            chart: 'mix',
            barsTitle: t.map.toolMix,
            bars: mixNames().map(([short, name], index) => ({ short, name, share: share(session.mix[index] ?? 0, most), text: String(session.mix[index] ?? 0) })),
            factors: session.topTools.map(([name, amount]) => ({ name, share: share(amount, top), text: String(amount) })),
            foot: session.folder,
        },
        metrics: { recent: updatedAt, state: isAway ? updatedAt : STATE_RANK[state] * 1e14 + updatedAt, tools: toolCount, messages: messageCount, duration: span, name: 0 },
        scores: { recent: when(updatedAt), state: stateText, tools: String(toolCount), messages: String(messageCount), duration: duration(span) || '0 s', name: '' },
        search: `${session.title} ${session.lastText} ${session.project} ${session.folder} ${deviceName}`.toLowerCase(),
    };
}

function projectLine({ open, worktrees, running }: { open: number; worktrees: number; running: number }): string {
    return [open > 0 && count(open, t.map.session, t.map.sessions), worktrees > 0 && count(worktrees, t.map.worktree, t.map.worktrees2), running > 0 && `${running} ${running === 1 ? t.map.running3 : t.map.running2}`].filter(Boolean).join(', ');
}

function projectNodes(data: Snapshot, now: number, resumable: Set<string>): MapNode[] {
    return data.projects.map((project): MapNode => {
        const sessions = data.sessions.filter((session) => session.repos.includes(project.path));
        const last = Math.max(project.lastCommitAt, ...sessions.map((session) => session.updatedAt));
        const most = Math.max(...project.commitDays, 1);
        const open = sessions.filter((session) => session.state !== 'ended' && !session.lead).sort((a, b) => STATE_RANK[b.state] - STATE_RANK[a.state]);
        const worktrees = data.projects.filter((entry) => entry.worktreeOf === project.path);
        const running = data.services.filter((service) => service.isDev && (service.repo === project.path || worktrees.some(({ path }) => path === service.repo)));
        const approvals = data.approvals.filter((entry) => entry.state === 'open' && entry.project === project.path).length;
        // Without GitHub everything is always only here, that is not worth a warning.
        const unsaved = project.github ? (project.branches?.unsaved ?? 0) : 0;
        const live = project.worktreeOf ? undefined : liveNow(data.github.deploys, project.github);
        const build = project.github && !project.worktreeOf ? buildState(data.builds, project.github, now) : undefined;
        const commits = project.commitDays.reduce((sum, amount) => sum + amount, 0);
        const tools = sessions.reduce((sum, session) => sum + session.toolCount, 0);
        const isActive = new Date(last).toDateString() === new Date(now).toDateString() || sessions.some((session) => session.state !== 'ended');
        const span = sessions.reduce((sum, session) => sum + session.updatedAt - session.startedAt, 0);
        return {
            id: project.path,
            kind: 'project',
            view: { kind: 'project', id: project.path },
            isOpen: true,
            isActive,
            content: {
                glyph: 'project',
                eyebrow: project.group || t.map.project,
                tag: project.branch,
                title: project.name,
                ...(resumable.has(project.path) ? { canResume: true } : {}),
                claim: '',
                meta: projectLine({ open: open.length, worktrees: worktrees.length, running: running.length }) || t.map.last2(!project.github ? t.map.onlyOnThisMac : unsaved + project.changed + project.ahead === 0 ? t.map.everythingSaved : '', when(last, now)),
                dots: [approvals > 0 && 'var(--alert)', open.some((session) => session.state === 'busy') && 'var(--accent)', open.some((session) => needsYou(session.state)) && 'var(--alert)', unsaved + project.changed > 0 && 'var(--project-yellow)', running.length > 0 && 'var(--green)'].filter((color) => color !== false),
                chips: [
                    ...(approvals > 0 ? [{ name: count(approvals, t.map.approval, t.map.approvals), color: 'var(--alert)' }] : []),
                    ...(unsaved > 1 || (unsaved > 0 && project.ahead === 0) ? [{ name: t.map.notSaved(count(unsaved, t.map.branch, t.map.branches2)), color: 'var(--project-yellow)' }] : []),
                    ...(build ? [{ name: t.map.build(BUILD_TEXT[build]), color: BUILD_COLORS[build] }] : []),
                    ...(project.changed + project.ahead > 0 ? [{ name: [project.changed > 0 && t.map.changed(project.changed), project.ahead > 0 && t.map.notPushed(project.ahead)].filter(Boolean).join(', '), color: 'var(--project-orange)' }] : []),
                ],
                chart: 'days',
                barsTitle: t.map.commitsIn4Weeks(commits),
                bars: project.commitDays.map((amount, index) => ({ short: '', name: dayName(now - (project.commitDays.length - 1 - index) * DAY), share: amount / most, text: String(amount) })),
                factors: [],
                rows: [
                    ...open.slice(0, 3).map((session) => ({ icon: session.state, text: session.title, amount: STATE_TEXT[session.state] })),
                    ...(open.length > 3 ? [{ icon: 'session' as const, text: t.map.and(count(open.length - 3, t.map.moreSession, t.map.moreSessions)), amount: '' }] : []),
                    ...(worktrees.length > 0 ? [{ icon: 'folder' as const, text: t.map.worktrees, amount: String(worktrees.length) }] : []),
                    ...(project.branches && project.branches.total > 1 ? [{ icon: 'branch' as const, text: t.map.branches, amount: String(project.branches.total) }] : []),
                    ...(running.length > 0 ? [{ icon: 'tool' as const, text: t.map.running(running.map(({ port }) => `:${port}`).join(', ')), amount: String(running.length) }] : []),
                    ...(live ? [{ icon: 'live' as const, text: t.map.live(live.name), amount: when(live.at, now) }] : []),
                ],
                foot: shortPath(project.path, data.home),
            },
            metrics: { recent: last, state: project.changed + project.ahead, tools, messages: sessions.length, duration: span, name: 0 },
            scores: { recent: when(last, now), state: t.map.open2(project.changed + project.ahead), tools: String(tools), messages: count(sessions.length, t.map.session, t.map.sessions), duration: duration(span) || '0 s', name: '' },
            search: `${project.name} ${project.path} ${project.lastCommit}`.toLowerCase(),
        };
    });
}

function noteNodes(data: Snapshot): MapNode[] {
    const incoming = new Map<string, number>();
    for (const note of data.notes) for (const link of note.links) incoming.set(link, (incoming.get(link) ?? 0) + 1);
    const folders = [...Map.groupBy(data.notes, (note) => note.folder)].map(([folder, notes]): MapNode => {
        const links = notes.reduce((sum, note) => sum + note.links.length, 0);
        const amount = count(notes.length, t.map.note, t.map.notes);
        return {
            id: `folder:${folder}`,
            kind: 'folder',
            isOpen: true,
            content: { glyph: 'folder', eyebrow: t.map.knowledge, tag: String(notes.length), title: folder, claim: notes.slice(0, 14).map((note) => note.title).join('\n'), meta: amount, chips: [], chart: 'mix', barsTitle: '', bars: [], factors: [], foot: `${amount}, ${count(links, t.map.link, t.map.links)}` },
            metrics: { recent: notes.length, state: links, tools: links, messages: notes.length, duration: links, name: 0 },
            scores: { recent: amount, state: String(links), tools: String(links), messages: amount, duration: String(links), name: '' },
            search: folder.toLowerCase(),
        };
    });
    const notes = data.notes.map((note): MapNode => {
        const from = incoming.get(note.id) ?? 0;
        const links = note.links.length + from;
        const text = count(links, t.map.link, t.map.links);
        const metrics = { recent: links, state: links, tools: note.links.length, messages: from, duration: note.excerpt.length, name: 0 };
        return {
            id: note.id,
            kind: 'note',
            parent: `folder:${note.folder}`,
            view: { kind: 'note', id: note.id },
            isOpen: true,
            content: { glyph: 'note', eyebrow: note.folder, tag: text, title: note.title, claim: note.excerpt, meta: note.folder, chips: [], chart: 'mix', barsTitle: '', bars: [], factors: [], foot: t.map.linksToMentionedIn(note.links.length, from) },
            metrics,
            scores: { recent: text, state: text, tools: String(note.links.length), messages: String(from), duration: String(note.excerpt.length), name: '' },
            search: `${note.title} ${note.folder} ${note.excerpt}`.toLowerCase(),
        };
    });
    return [...folders, ...notes];
}

function shellNodes(data: Snapshot): MapNode[] {
    return openTabs(data)
        .filter((tab) => tab.terminal?.kind === 'shell')
        .map((tab): MapNode => {
            const cwd = shortPath(tab.terminal?.cwd ?? '', data.home);
            return {
                id: tab.key,
                kind: 'session',
                state: tab.state,
                view: tab.view,
                isOpen: true,
                ...(tab.terminal?.project ? { project: tab.terminal.project } : {}),
                content: { glyph: tab.state, eyebrow: t.map.terminal, tag: STATE_TEXT[tab.state], title: tab.title, claim: cwd, meta: cwd, chips: [], chart: 'mix', barsTitle: '', bars: [], factors: [], foot: cwd },
                metrics: { recent: Date.now(), state: STATE_RANK[tab.state] * 1e14, tools: 0, messages: 0, duration: 0, name: 0 },
                scores: { recent: t.map.open, state: STATE_TEXT[tab.state], tools: '0', messages: '0', duration: '0 s', name: '' },
                search: `${tab.title} ${cwd}`.toLowerCase(),
            };
        });
}

/** With labels like “area:server” the last part counts. */
function chipsOf(entry: GitHubPull | GitHubIssue): CardContent['chips'] {
    const size = 'additions' in entry ? [{ name: `+${entry.additions} −${entry.deletions}`, color: 'var(--fg3)' }, ...(entry.hasConflict ? [{ name: t.map.conflict, color: 'var(--alert)' }] : [])] : entry.milestone ? [{ name: entry.milestone, color: 'var(--accent)' }] : [];
    return [...size, ...entry.labels.map(({ name, color }) => ({ name: name.split(':').at(-1)?.trim() || name, color }))];
}

interface TaskChoice {
    order: TaskOrder;
    filter: TaskFilter;
    showsUpdates: boolean;
}
const ALL_TASKS: TaskChoice = { order: 'important', filter: 'all', showsUpdates: true };

/** Open PRs and issues in the chosen order. A PR that needs something from you has the same color as a waiting session. */
function taskNodes({ github, projects }: Snapshot, now: number, { order, filter, showsUpdates }: TaskChoice): MapNode[] {
    const make = (entry: GitHubPull | GitHubIssue, kind: GitHubTask['kind'], more: { reason: string; note: string; tag: string; state?: SessionState; isGood?: boolean }): MapNode => {
        const project = projectOf(projects, entry.repo)?.path;
        const place = `${shortRepo(entry.repo)} #${entry.number}`;
        return {
            id: entry.url,
            kind: 'task',
            isOpen: true,
            view: { kind: 'task', id: entry.url },
            task: { kind, repo: entry.repo, number: entry.number, title: entry.title, url: entry.url },
            ...(more.state ? { state: more.state } : {}),
            ...(more.isGood ? { isGood: true } : {}),
            ...(project ? { project } : {}),
            content: { glyph: kind, eyebrow: `${kind === 'pull' ? 'PR' : t.map.issue} #${entry.number}`, tag: more.tag || when(entry.updatedAt, now), title: entry.title, claim: more.isGood ? t.map.readyToMerge : more.reason || more.note, meta: shortRepo(entry.repo), chips: chipsOf(entry), chart: 'mix', barsTitle: '', bars: [], factors: [], foot: t.map.last(place, when(entry.updatedAt, now)) },
            metrics: { recent: entry.updatedAt, state: (more.state ? 2e14 : kind === 'pull' ? 1e14 : 0) + entry.updatedAt, tools: 0, messages: 0, duration: 0, name: 0 },
            scores: { recent: when(entry.updatedAt, now), state: more.reason || (kind === 'pull' ? t.map.prOpen : entry.isMine ? t.map.yours : t.map.open), tools: '', messages: '', duration: '', name: '' },
            search: `github #${entry.number} ${entry.title} ${entry.repo} ${more.note}`.toLowerCase(),
        };
    };
    const ofPull = (pull: GitHubPull) => {
        const reason = pullReason(pull);
        return make(pull, 'pull', { reason, note: pullNote(pull), tag: pull.isDraft ? t.map.draft : checksText(pull.checks), ...(reason ? { state: pull.checks === 'failed' ? 'asks' : 'done', isGood: isReadyToMerge(pull) } : {}) });
    };
    const ofIssue = (issue: GitHubIssue) => make(issue, 'issue', { reason: '', note: count(issue.comments, t.map.comment, t.map.comments), tag: issue.isMine ? t.map.yours : '' });
    const shown = filterTasks([...github.pulls, ...github.issues], filter).filter((entry) => showsUpdates || !isQuietUpdate(entry));
    return sortTasks(shown, order).map((entry) => (isPull(entry) ? ofPull(entry) : ofIssue(entry)));
}

interface Tool {
    id: string;
    title: string;
    weight?: number;
    need?: number | undefined;
    color?: string;
}

/** A widget as a card. React draws the content, see `widgets/hosts.ts`. */
function toolNode({ id, title, weight = 1, need, color }: Tool): MapNode {
    return {
        id,
        weight,
        ...(need ? { need } : {}),
        ...(color ? { color } : {}),
        kind: 'tool',
        isOpen: true,
        content: { glyph: 'tool', eyebrow: t.map.widget, tag: '', title, claim: '', meta: '', chips: [], chart: 'mix', barsTitle: '', bars: [], factors: [], foot: '' },
        metrics: { recent: 0, state: 0, tools: 0, messages: 0, duration: 0, name: 0 },
        scores: { recent: '', state: '', tools: '', messages: '', duration: '', name: '' },
        search: title.toLowerCase(),
    };
}

/** What a task is connected with: its project and the worktree it is being worked on in. */
function taskEdges(node: MapNode, { projects, github }: Snapshot): Edge[] {
    const { task } = node;
    if (!task) return [];
    const branch = task.kind === 'pull' ? github.pulls.find((pull) => pull.url === node.id)?.branch : undefined;
    const isWorkedOn = (project: Snapshot['projects'][number]) => project.github === task.repo && project.path !== node.project && (branch ? project.branch === branch : project.branch.startsWith(`issue/${task.number}-`));
    return [...(node.project ? [{ from: node.id, to: node.project, verb: t.map.openIn }] : []), ...projects.filter(isWorkedOn).map((project) => ({ from: node.id, to: project.path, verb: t.map.inProgressIn }))];
}

/** Notes that carry a project in their file name belong to it. */
function noteProject(noteId: string, projects: Snapshot['projects']): string | undefined {
    const file = lastPart(noteId).toLowerCase();
    return projects.find((project) => project.name.length > 3 && (file === `${project.name.toLowerCase()}.md` || file.startsWith(`${project.name.toLowerCase()}-`)))?.path;
}

/** Nothing to see yet: no project and no open session besides the master. Before the first search nobody knows. */
export function isBlank({ projectsAt, projects, sessions, terminals }: Pick<Snapshot, 'projectsAt' | 'projects' | 'sessions' | 'terminals'>): boolean {
    const master = terminals.find((terminal) => terminal.role === 'master')?.sessionId;
    return projectsAt > 0 && projects.length === 0 && sessions.every((session) => session.state === 'ended' || session.id === master);
}

/** Everything on the map that has a place as a session: own ones, those of other devices, and plain terminals. */
export function seatsOf({ sessions, remotes, terminals }: Pick<Snapshot, 'sessions' | 'remotes' | 'terminals'>): Seat[] {
    const open = new Set(sessions.filter(({ state }) => state !== 'ended').map(({ id }) => id));
    return [
        ...sessions.map(({ id, state, lead, startedAt, updatedAt, terminalId, previous }) => ({ id, state, startedAt, updatedAt, ...(terminalId ? { window: terminalId } : {}), ...(previous ? { previous } : {}), isOpen: state !== 'ended' || (lead !== undefined && open.has(lead)) })),
        ...remotes.map(({ key, state, startedAt, updatedAt, deviceId, isAway, window }) => ({ id: key, state, startedAt, updatedAt, ...(window ? { window: `${deviceId}/${window.id}` } : {}), isOpen: state !== 'ended', device: { id: deviceId, isAway } })),
        ...terminals.filter(({ kind }) => kind === 'shell').map(({ id }) => ({ id, state: 'ready' as const, startedAt: Number.MAX_SAFE_INTEGER, updatedAt: 0, isOpen: true })),
    ];
}

/** `hideEnded` leaves out ended sessions, except `keep`, which is currently open. */
export function buildGraph(data: Snapshot, now = Date.now(), { hideEnded = false, keep = '', hideTasks = false, hideNotes = false, tools = [] as Tool[], resumable = new Set<string>(), taskChoice = ALL_TASKS, places = NO_PLACES } = {}): Graph {
    const { workspace } = data.settings;
    const known = new Set(data.projects.map((project) => project.path));
    const terminals = new Map(data.terminals.map((terminal) => [terminal.sessionId, terminal.project]));
    const edges: Edge[] = [];
    // The master is always there, the button in the bar shows its state.
    const master = data.terminals.find((terminal) => terminal.role === 'master')?.sessionId;
    const shown = data.sessions.filter((session) => session.id !== master && (!hideEnded || session.state !== 'ended' || session.lead || session.id === keep));
    const sessions = shown.map((session) => {
        // Every session starts in the start folder, it says nothing about what it is working on.
        const own = [...new Set([...(terminals.get(session.id) ? [terminals.get(session.id) ?? ''] : []), ...session.repos])].filter((repo) => known.has(repo));
        const focused = own.length > 1 ? own.filter((repo) => repo !== workspace) : own;
        focused.slice(0, 3).forEach((repo, index) => edges.push({ from: session.id, to: repo, verb: index === 0 ? t.map.workingOn : t.map.touches, isMinor: index > 0 }));
        if (session.lead) edges.push({ from: session.id, to: session.lead, verb: t.map.worksFor });
        if (session.previous) edges.push({ from: session.id, to: session.previous, verb: t.map.follows });
        return sessionNode(session, data, focused[0], now);
    });
    for (const project of data.projects) if (project.worktreeOf) edges.push({ from: project.path, to: project.worktreeOf, verb: t.map.worktreeOf });
    const notes = hideNotes ? [] : data.notes;
    for (const note of notes) {
        for (const link of note.links) edges.push({ from: note.id, to: link, verb: t.map.linksTo });
        const project = noteProject(note.id, data.projects);
        if (project) edges.push({ from: note.id, to: project, verb: t.map.belongsTo });
    }
    const tasks = hideTasks ? [] : taskNodes(data, now, taskChoice);
    edges.push(...tasks.flatMap((node) => taskEdges(node, data)));
    const remotes = data.remotes.map((session) => remoteNode(session, data.projects));
    for (const node of remotes) if (node.project) edges.push({ from: node.id, to: node.project, verb: t.map.workingOn });
    const nodes = [...sessions, ...remotes, ...shellNodes(data), ...projectNodes(data, now, resumable), ...tasks, ...noteNodes({ ...data, notes }), ...tools.map(toolNode)];
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const neighbors = new Map(nodes.map((node) => [node.id, new Set<string>()]));
    const valid = edges.filter((edge) => byId.has(edge.from) && byId.has(edge.to) && edge.from !== edge.to);
    for (const { from, to } of valid) {
        neighbors.get(from)?.add(to);
        neighbors.get(to)?.add(from);
    }
    for (const node of nodes) {
        const color = projectColor(data, node.kind === 'project' ? node.id : node.project);
        if (color && node.kind !== 'tool') node.color = color;
    }
    [...nodes].sort((a, b) => byAlphabet(b.content.title, a.content.title)).forEach((node, index) => (node.metrics.name = index));
    return { nodes, byId, edges: valid, neighbors, openTasks: hideTasks ? 0 : data.github.pulls.length + data.github.issues.length, places };
}

/** Largest value first; open sessions win a tie. */
export function sorted(nodes: MapNode[], key: SortKey): MapNode[] {
    return [...nodes].sort((a, b) => b.metrics[key] - a.metrics[key] || Number(b.isOpen) - Number(a.isOpen) || b.metrics.recent - a.metrics.recent);
}

const GROUP: Record<SessionState, number> = { asks: 0, done: 0, busy: 1, ready: 1, paused: 1, ended: 2 };

/** Whoever needs something from you first, then everything open, ended ones last; within that the chosen sort order applies. Workers come right after their session. */
export function openFirst(nodes: MapNode[]): MapNode[] {
    const groupOf = ({ state }: MapNode) => (state ? GROUP[state] : 0);
    const ids = new Set(nodes.map((node) => node.id));
    const workers = Map.groupBy(nodes, ({ lead }) => (lead && ids.has(lead) ? lead : ''));
    return (workers.get('') ?? []).toSorted((a, b) => groupOf(a) - groupOf(b)).flatMap((node) => [node, ...(workers.get(node.id) ?? [])]);
}

export const isWaiting = (node: MapNode) => node.state !== undefined && needsYou(node.state);
