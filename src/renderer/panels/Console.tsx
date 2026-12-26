import type { WebviewTag } from 'electron';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { ConsoleSource } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { consoleSources, consoleText } from '../lib/console.ts';
import { notice, useStore } from '../lib/store.ts';
import type { AskTarget } from './AskBox.tsx';
import { ToEnd } from './ToEnd.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const REFRESH = 1200;
const MAX_LINES = 400;
const PROBLEM = /\b(error|fehler|failed|exception|unhandled|ERR_\w+|✗|⨯)\b/i;
const WARNING = /\b(warn(ing)?|deprecated)\b/i;
const PAGE: ConsoleSource = { kind: 'page', id: '', get label() { return t.panels.page; } };
const keyOf = ({ kind, id }: ConsoleSource) => `${kind}:${id}`;

/** What the page itself writes to its browser console, from the moment the preview is open. */
export function usePageLog(web: RefObject<WebviewTag | null>, isReady: boolean): string[] {
    const [lines, setLines] = useState<string[]>([]);
    useEffect(() => {
        const view = web.current;
        if (!view || !isReady) return;
        const add = (event: Event & { message?: string; level?: number | string }) => {
            const mark = event.level === 3 || event.level === 'error' ? 'Error: ' : event.level === 2 || event.level === 'warning' ? 'Warning: ' : '';
            setLines((current) => [...current, `${mark}${(event.message ?? '').slice(0, 2000)}`].slice(-MAX_LINES));
        };
        const clear = (event: Event & { isMainFrame?: boolean; isSameDocument?: boolean }) => event.isMainFrame && !event.isSameDocument && setLines([]);
        view.addEventListener('console-message', add);
        view.addEventListener('did-start-navigation', clear);
        return () => {
            view.removeEventListener('console-message', add);
            view.removeEventListener('did-start-navigation', clear);
        };
    }, [web, isReady]);
    return lines;
}

function useOutput(source: ConsoleSource, pageLog: string[]): string[] {
    const [text, setText] = useState('');
    const { kind, id } = source;
    useEffect(() => {
        setText('');
        if (kind === 'page') return;
        let isCurrent = true;
        const load = () =>
            void api.request('consoleOutput', kind, id).then(
                (next) => isCurrent && setText(next),
                () => undefined,
            );
        load();
        const timer = setInterval(load, REFRESH);
        return () => {
            isCurrent = false;
            clearInterval(timer);
        };
    }, [kind, id]);
    return useMemo(() => (kind === 'page' ? pageLog : text.replace(/\s+$/, '').split('\n').slice(-MAX_LINES)), [kind, pageLog, text]);
}

/** The output of the servers below the preview: dev server, Metro and the page's console. */
export function Console({ repos, sessionId, port, pageLog, onSend, onInsert }: AskTarget & { repos: string[]; sessionId: string | undefined; port: number | undefined; pageLog: string[] }) {
    const { shells, terminals, services } = useStore((state) => state.data);
    const sources = useMemo(() => [...consoleSources({ shells, terminals, services }, { repos, sessionId, port }), PAGE], [shells, terminals, services, repos, sessionId, port]);
    const [chosen, setChosen] = useState('');
    const source = sources.find((entry) => keyOf(entry) === chosen) ?? sources[0] ?? PAGE;
    const lines = useOutput(source, pageLog);
    const list = useRef<HTMLDivElement>(null);
    const isPinned = useRef(true);
    const [isAway, setAway] = useState(false);
    const toEnd = () => {
        if (list.current) list.current.scrollTop = list.current.scrollHeight;
    };
    useLayoutEffect(() => {
        if (isPinned.current) toEnd();
    }, [lines]);
    const give = async () => {
        const marked = getSelection();
        const isInside = marked && !marked.isCollapsed && list.current?.contains(marked.anchorNode);
        const text = consoleText(source.label, isInside ? marked.toString().split('\n') : lines);
        if (onInsert) await onInsert(text);
        else await navigator.clipboard.writeText(text);
        notice(onInsert ? t.panels.nowInClaudesInput : t.panels.copiedNoClaudeIsRunning);
    };
    return (
        <section className="console" aria-label={t.panels.console}>
            <header>
                {sources.map((entry) => (
                    <Button key={keyOf(entry)} aria-pressed={entry === source} title={entry.label} onClick={() => setChosen(keyOf(entry))}>
                        {entry.label}
                    </Button>
                ))}
                <span className="gap" />
                <Button icon={onSend ? 'send' : 'copy'} disabled={lines.length === 0} title={t.panels.theSelectionOrTheEnd} onClick={() => void give()}>
                    {onSend ? t.panels.toClaude : t.panels.copy}
                </Button>
            </header>
            <div
                ref={list}
                className="console-lines scroll"
                onScroll={({ currentTarget: element }) => {
                    isPinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 30;
                    setAway(!isPinned.current);
                }}
            >
                {lines.every((line) => !line) && <p className="quiet">{t.panels.noOutputYet}</p>}
                {lines.map((line, index) => (
                    <div key={index} data-level={PROBLEM.test(line) ? 'problem' : WARNING.test(line) ? 'warning' : undefined}>
                        {line || ' '}
                    </div>
                ))}
            </div>
            {isAway && <ToEnd onClick={toEnd} />}
        </section>
    );
}
