import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { closeGitHub } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { gitHubSide, masterSideFor, opposite } from '../lib/drawers.ts';
import { keys } from '../lib/keys.ts';
import { Loading } from '../lib/Loading.tsx';
import { setState, useStore, type GitHubTab } from '../lib/store.ts';
import { setOptions, useOptions } from '../map/options.ts';
import { Empty } from '../panels/Panel.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { DrawerHandle, DrawerTools, usePin } from '../ui/Drawer.tsx';
import { useDrawerWidth } from '../ui/useDrawerWidth.ts';
import { BuildsTab } from './BuildsTab.tsx';
import { FindBar } from './FindBar.tsx';
import { RoadmapTab } from './RoadmapTab.tsx';
import { rowOf, walkRows } from './rows.ts';
import { TasksTab } from './TasksTab.tsx';
import { t } from '../../texts/index.ts';

/** From this width on the details stand beside the list. */
const WIDE = 820;
const BOARD = 'github-board';

const tabs = (): [GitHubTab, string][] => [
    ['tasks', t.project.tasks],
    ['builds', t.project.builds],
    ['roadmap', t.project.roadmap],
];

function useIsWide(element: RefObject<HTMLElement | null>): boolean {
    const [isWide, setWide] = useState(false);
    useLayoutEffect(() => {
        const own = element.current;
        if (!own) return;
        const look = () => setWide(own.offsetWidth >= WIDE);
        const observer = new ResizeObserver(look);
        look();
        observer.observe(own);
        return () => observer.disconnect();
    }, [element]);
    return isWide;
}

/** When the details close, the keyboard returns to their row. */
function useReturnToRow(drawer: RefObject<HTMLElement | null>): void {
    const task = useStore((state) => state.gitHubTask);
    const before = useRef(task);
    useEffect(() => {
        const last = before.current;
        before.current = task;
        const active = document.activeElement;
        if (!last || task || !drawer.current || (active && active !== document.body)) return;
        (rowOf(drawer.current, last) ?? drawer.current).focus();
    }, [task, drawer]);
}

/** Opened from the map, the row may be far down. */
function useShowRow(drawer: RefObject<HTMLElement | null>): void {
    const task = useStore((state) => state.gitHubTask);
    useEffect(() => {
        if (task && drawer.current) rowOf(drawer.current, task)?.scrollIntoView({ block: 'nearest' });
    }, [task, drawer]);
}

/** An entry that was closed in the meantime leaves no details behind that Esc would have to close. */
function useForgetGone(): void {
    const isGone = useStore(({ gitHubTask, data: { github } }) => gitHubTask !== '' && github.updatedAt > 0 && ![...github.pulls, ...github.issues].some(({ url }) => url === gitHubTask));
    useEffect(() => {
        if (isGone) setState({ gitHubTask: '' });
    }, [isGone]);
}

/** On its own, so that dragging the width does not draw the whole list again. */
const Content = memo(function Content({ isWide }: { isWide: boolean }) {
    const tab = useStore((state) => state.gitHubTab);
    const boards = useStore((state) => state.data.github.boards);
    const error = useStore((state) => state.data.github.error);
    const isFirst = useStore((state) => state.data.github.updatedAt === 0);
    const [wanted, setWanted] = useState(() => localStorage.getItem(BOARD) ?? '');
    const board = (boards.find(({ id }) => id === wanted) ?? boards[0])?.id ?? '';
    const choose = (id: string) => {
        localStorage.setItem(BOARD, id);
        setWanted(id);
    };
    return (
        <>
            <FindBar board={board} onBoard={choose} />
            {error && <Empty>{error}</Empty>}
            {!error && isFirst && <Loading rows={8} />}
            {tab === 'tasks' && !isFirst && <TasksTab isWide={isWide} />}
            {tab === 'builds' && <BuildsTab />}
            {tab === 'roadmap' && !isFirst && (board ? <RoadmapTab key={board} id={board} isWide={isWide} /> : <Empty>{t.project.noRoadmap}</Empty>)}
        </>
    );
});

/** PRs, issues, builds and roadmaps above whatever is open, or fixed beside it. Creating, commenting and closing issues and changing the roadmap status works here, everything else on GitHub itself. */
export function GitHubDrawer() {
    const hasOwn = useStore((state) => state.data.github.own.length > 0);
    const tab = useStore((state) => state.gitHubTab);
    const { masterSide } = useOptions();
    const side = gitHubSide(masterSide);
    const drawer = useRef<HTMLElement>(null);
    const [isPinned, pin] = usePin('github');
    const { width, handle } = useDrawerWidth('github', side, drawer);
    const isWide = useIsWide(drawer);
    const [before] = useState(() => document.activeElement);
    useReturnToRow(drawer);
    useShowRow(drawer);
    useForgetGone();
    useEffect(() => {
        drawer.current?.focus();
        return () => {
            void api.request('seeIssues');
            if (before instanceof HTMLElement && document.activeElement === document.body) before.focus();
        };
    }, []);
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        // Elsewhere Esc in a text field belongs to Claude Code. A started comment stays.
        if (event.key === 'Escape' && event.target instanceof HTMLTextAreaElement) {
            event.stopPropagation();
            setState({ gitHubTask: '' });
        } else if (drawer.current) walkRows(event, drawer.current, isWide);
    };
    return (
        <aside ref={drawer} className="drawer github-drawer" data-side={side} data-pinned={isPinned || undefined} tabIndex={-1} aria-label="GitHub" style={{ width }} onKeyDown={onKeyDown}>
            <DrawerHandle label={t.project.widthOfGithub} {...handle} />
            <header>
                <h2>{t.project.github}</h2>
                <Choice label={t.project.whatToShow} value={tab} options={tabs()} onChange={(gitHubTab) => setState({ gitHubTab, gitHubTask: '' })} />
                <span className="gap" />
                {hasOwn && (
                    <Button icon="plus" variant="primary" aria-label={t.project.newIssue} title={`${t.project.newIssue} (${keys('⌘N')})`} onClick={() => setState({ overlay: 'issue' })}>
                        <span className="gh-long">{t.project.newIssue}</span>
                    </Button>
                )}
                <DrawerTools side={side} isPinned={isPinned} onSide={() => setOptions({ masterSide: masterSideFor(opposite(side)) })} onPin={pin} />
                <CloseButton className="panel-icon" aria-label={t.project.closeGithub} title={t.project.gOrEsc} onClick={closeGitHub} />
            </header>
            <Content isWide={isWide} />
        </aside>
    );
}
