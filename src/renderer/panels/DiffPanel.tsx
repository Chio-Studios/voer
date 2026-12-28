import { lastPart } from '../../shared/paths.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isPicture } from '../../shared/diff-image.ts';
import type { DiffFile, DiffOverview, DiffScope } from '../../shared/types.ts';
import { errorText } from '../lib/api.ts';
import { reviewText, type ReviewComment } from '../lib/diff.ts';
import { useElsewhere, useWorkSource, type WorkSource } from '../lib/work-source.ts';
import { count } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { notice, useStore } from '../lib/store.ts';
import { CodeSelection } from './CodeSelection.tsx';
import { COMMITS_AT_ONCE, CommitList } from './CommitList.tsx';
import { FileDiff } from './FileDiff.tsx';
import { Empty, Panel } from './Panel.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

const REFRESH = 4000;
const allScopes = (): [DiffScope, string][] => [
    ['session', t.panels.thisSession],
    ['working', t.panels.everythingOpen],
    ['unpushed', t.panels.notPushed2],
    ['commit', t.panels.lastCommit],
];

interface DiffPanelProps {
    repos: string[];
    /** With this the diff first only shows what this session has changed. */
    sessionId?: string | undefined;
    /** Id of a commit shown instead of the suggestion. */
    commit?: string | undefined;
    isActive: boolean;
    /** Sends text to the session; missing if none is running. */
    onSend?: (text: string) => Promise<boolean>;
    onInsert?: (text: string) => Promise<boolean>;
    /** In the project view: there the diff does not belong to the parts of the window. */
    onClose?: () => void;
}

const projectScopes = () => allScopes().filter(([scope]) => scope !== 'session');

/** What is shown the first time: the repo the session last worked on, or the first state that contains something. */
async function firstFilled(source: WorkSource, repos: string[], sessionId: string | undefined): Promise<DiffOverview | undefined> {
    const [first] = repos;
    if (!first) return undefined;
    if (sessionId) {
        for (const repo of repos) {
            const overview = await source.diff(repo, 'session', sessionId);
            if (overview.files.length > 0) return overview;
        }
        return source.diff(first, 'session', sessionId);
    }
    for (const [scope] of projectScopes()) {
        const overview = await source.diff(first, scope);
        if (overview.files.length > 0) return overview;
    }
    return source.diff(first, 'working');
}

/** The list of commits is not a diff, so it is only a choice here. */
type Tab = DiffScope | 'commits';

interface Choices {
    repo?: string;
    scope?: DiffScope;
}

function useDiff(repos: string[], sessionId: string | undefined, isActive: boolean, commit: string | undefined) {
    const [overview, setOverview] = useState<DiffOverview>();
    const [error, setError] = useState('');
    const source = useWorkSource();
    const [choices, setChoices] = useState<Choices>(() => startWith(repos, commit));
    const context = `${sessionId ?? ''} ${repos.join(' ')}`;
    // As long as nothing is chosen the suggestion may move, until the session changes something for the first time.
    const load = useCallback(
        async (isCurrent: () => boolean) => {
            try {
                const repo = choices.repo && repos.includes(choices.repo) ? choices.repo : undefined;
                const next = repo && choices.scope ? await source.diff(repo, choices.scope, sessionId) : await firstFilled(source, repo ? [repo] : repos, sessionId);
                if (!isCurrent()) return;
                if (next && next.files.length > 0 && !choices.scope) setChoices({ repo: next.repo, scope: next.scope });
                setOverview((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
                setError('');
            } catch (reason) {
                if (isCurrent()) setError(errorText(reason));
            }
        },
        [context, choices, source],
    );
    useEffect(() => {
        setChoices(startWith(repos, commit));
        setOverview(undefined);
    }, [sessionId, repos[0], commit]);
    useEffect(() => {
        if (!isActive) return;
        let isMounted = true;
        const run = () => void load(() => isMounted);
        run();
        const timer = setInterval(run, REFRESH);
        return () => {
            isMounted = false;
            clearInterval(timer);
        };
    }, [load, isActive]);
    return { overview, error, choose: (next: Choices) => setChoices({ repo: overview?.repo ?? repos[0], scope: overview?.scope, ...next } as Choices) };
}

const startWith = ([repo]: string[], commit: string | undefined): Choices => (repo && commit ? { repo, scope: `commit:${commit}` } : {});

/** The view of another device is built anew every time, one's own comments should survive that. */
const unsent = new Map<string, ReviewComment[]>();

const NOT_LISTED = { isOpen: false, sha: '', amount: COMMITS_AT_ONCE };

const versionOf = (file: DiffFile) => `${file.path}:${file.status}:${file.added}:${file.removed}:${file.mark ?? ''}`;

function DiffFacts({ files }: { files: DiffFile[] }) {
    return (
        <>
            {count(files.length, t.panels.file, t.panels.files)}, <u>+{files.reduce((sum, file) => sum + file.added, 0)}</u> <s>-{files.reduce((sum, file) => sum + file.removed, 0)}</s>
        </>
    );
}

export function DiffPanel({ repos, sessionId, commit, isActive, onSend, onInsert, onClose }: DiffPanelProps) {
    const own = useStore((state) => state.data.projects);
    const elsewhere = useElsewhere();
    const projects = elsewhere ?? own;
    const { overview, error, choose } = useDiff(repos, sessionId, isActive, commit);
    const tabs: [Tab, string][] = [...(sessionId ? allScopes() : projectScopes()), ['commits', t.panels.commitList], ...(commit ? [[`commit:${commit}`, t.panels.selectedCommit] satisfies [Tab, string]] : [])];
    /** `list`: the commits are shown. Otherwise the one opened from there, empty without one. */
    const [listed, setListed] = useState<{ isOpen: boolean; sha: string; amount: number }>(NOT_LISTED);
    useEffect(() => setListed(NOT_LISTED), [sessionId, repos[0], commit]);
    const repo = overview?.repo ?? repos[0];
    const [seen, setSeen] = useState(() => new Set<string>());
    const [comments, changeComments] = useState<ReviewComment[]>(() => (elsewhere && unsent.get(sessionId ?? '')) ?? []);
    const setComments = (next: ReviewComment[]) => {
        if (elsewhere) unsent.set(sessionId ?? '', next);
        changeComments(next);
    };
    const content = useRef<HTMLDivElement>(null);
    const isFromList = !listed.isOpen && listed.sha !== '';
    // Until the chosen commit is there, the diff from before would stand below its way back.
    const isLoadingCommit = isFromList && overview?.scope !== `commit:${listed.sha}` && !error;
    const files = listed.isOpen || isLoadingCommit ? [] : (overview?.files ?? []);
    const project = projects.find((entry) => entry.path === repo);
    const amounts: Partial<Record<Tab, number>> = { working: project?.changed ?? 0, unpushed: project?.ahead ?? 0 };
    const nameOf = (path: string) => projects.find((project) => project.path === path)?.name || lastPart(path);

    const chooseTab = (tab: Tab) => {
        setListed(tab === 'commits' ? { ...NOT_LISTED, isOpen: true } : NOT_LISTED);
        if (tab !== 'commits') choose({ scope: tab });
    };
    /** A commit only exists in its own repo, so another one begins with its list again. */
    const chooseRepo = (path: string) => {
        if (isFromList) setListed({ ...NOT_LISTED, isOpen: true });
        choose({ repo: path, ...(isFromList ? { scope: 'commit' } : {}) });
    };

    const toggleSeen = (file: DiffFile) => {
        const next = new Set(seen);
        if (!next.delete(versionOf(file))) next.add(versionOf(file));
        setSeen(next);
    };
    const show = (path: string) => content.current?.querySelector(`[data-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: 'start' });
    const send = async () => {
        const text = reviewText(repo ?? '', comments);
        if (onSend) {
            if (!(await onSend(text))) return notice(t.panels.theClaudeWindow2);
            notice(t.panels.sentToClaude);
        } else {
            await navigator.clipboard.writeText(text);
            notice(t.panels.commentsCopied);
        }
        setComments([]);
    };

    return (
        <Panel title={t.panels.diff} {...(onClose ? { tools: <CloseButton className="panel-icon" aria-label={t.panels.closeDiff} onClick={onClose} /> } : { kind: 'diff' as const })} className="diff" fact={overview && !listed.isOpen && !isLoadingCommit && <DiffFacts files={files} />} bar={overview && <Choice label={t.panels.whatIsCompared} value={listed.isOpen || isFromList ? 'commits' : overview.scope} options={tabs.map(([key, name]) => [key, name, amounts[key]])} onChange={chooseTab} />}>
            {repos.length > 1 && (
                <div className="repos">
                    {repos.map((path) => (
                        <Button key={path} aria-pressed={path === repo} title={path} onClick={() => chooseRepo(path)}>
                            {nameOf(path)}
                        </Button>
                    ))}
                </div>
            )}
            {!repo && <Empty>{t.panels.thisSessionHasNotWorked}</Empty>}
            {repo && listed.isOpen && <CommitList key={repo} repo={repo} isActive={isActive} amount={listed.amount} opened={listed.sha} onMore={() => setListed({ ...listed, amount: listed.amount + COMMITS_AT_ONCE })} onShow={(sha) => {
                setListed({ ...listed, isOpen: false, sha });
                choose({ scope: `commit:${sha}` });
            }} />}
            {isFromList && (
                <div className="diff-title from-list">
                    <Button icon="back" onClick={() => setListed({ ...listed, isOpen: true })}>
                        {t.panels.allCommits}
                    </Button>
                    <span>{!isLoadingCommit && overview?.title}</span>
                </div>
            )}
            {isLoadingCommit && <Loading />}
            {error && !listed.isOpen && <Empty>{error}</Empty>}
            {overview && !listed.isOpen && !isFromList && (overview.scope.startsWith('commit') || overview.scope === 'unpushed') && <div className="diff-title">{overview.title}</div>}
            {overview && !listed.isOpen && !isLoadingCommit && files.length === 0 && <Empty>{overview.scope === 'session' ? t.panels.thisSessionHasNotChanged : t.panels.nothingChanged}</Empty>}
            {overview?.isCut && files.length > 0 && <div className="diff-title">{t.devices.patchCut}</div>}
            {files.length > 1 && (
                <ul className="files scroll">
                    {files.map((file) => (
                        <li key={file.path}>
                            <input type="checkbox" aria-label={t.panels.viewed(file.path)} checked={seen.has(versionOf(file))} onChange={() => toggleSeen(file)} />
                            <Button title={file.path} onClick={() => show(file.path)}>
                                <span dir="rtl">
                                    <bdi>{file.path}</bdi>
                                </span>
                                {!(file.binary && isPicture(file.path)) && <u>+{file.added}</u>}
                                {!(file.binary && isPicture(file.path)) && <s>-{file.removed}</s>}
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            <div ref={content} className="diff-content scroll" hidden={listed.isOpen}>
                <CodeSelection repo={repo ?? ''} onSend={onSend} onInsert={onInsert}>
                    {overview &&
                        repo &&
                        files.map((file) => (
                        <FileDiff
                            key={`${repo}:${overview.scope}:${file.path}`}
                            repo={repo}
                            scope={overview.scope}
                            sessionId={sessionId}
                            file={file}
                            isSeen={seen.has(versionOf(file))}
                            onSeen={() => toggleSeen(file)}
                            comments={comments.filter((comment) => comment.path === file.path)}
                            onComment={(comment) => setComments([...comments, comment])}
                            onRemove={(id) => setComments(comments.filter((comment) => comment.id !== id))}
                        />
                        ))}
                </CodeSelection>
            </div>
            {comments.length > 0 && (
                <div className="strip">
                    <Button icon={onSend ? 'send' : 'copy'} variant="primary" onClick={() => void send()}>
                        {onSend ? t.panels.sendComments(comments.length) : t.panels.copyComments(comments.length)}
                    </Button>
                    <Button icon="trash" onClick={() => setComments([])}>
                        {t.panels.discard}
                    </Button>
                </div>
            )}
        </Panel>
    );
}
