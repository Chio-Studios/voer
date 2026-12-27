import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { SessionDetail, SessionSummary } from '../../shared/types.ts';
import { resumeSession, showSession } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { clock } from '../lib/format.ts';
import { notice, setState, useStore } from '../lib/store.ts';
import { Markdown } from '../lib/markdown.tsx';
import { Empty, Panel } from './Panel.tsx';
import { ToEnd } from './ToEnd.tsx';
import { Shots } from './Shots.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const plain = (text: string) => text.replace(/\s+/g, ' ').toLowerCase();
const openLink = (target: string) => void api.request('openExternal', target);

/** How a session can go on that has no window of its own. */
function WayIn({ session }: { session: SessionSummary }) {
    if (session.lead) {
        return (
            <>
                <span>{t.panels.aWorkerItGets}</span>
                <Button icon="team" onClick={() => showSession(session.lead ?? '')}>
                    {t.panels.toTheLead}
                </Button>
            </>
        );
    }
    if (session.external) return <span>{t.panels.currentlyRunningInAnotherTerminal}</span>;
    return (
        <Button icon="play" variant="primary" onClick={() => void resumeSession(session.id)}>
            {t.panels.resumeHere}
        </Button>
    );
}

export function ChatPanel({ session, detail }: { session: SessionSummary; detail: SessionDetail | null }) {
    return (
        <Conversation id={session.id} detail={detail} empty={t.panels.readingTheTranscript}>
            <WayIn session={session} />
        </Conversation>
    );
}

interface ConversationProps {
    id: string;
    detail: SessionDetail | null;
    /** Stands there as long as nothing has been read. */
    empty: string;
    heading?: ReactNode;
    fact?: ReactNode;
    tools?: ReactNode;
    /** The line below the conversation. */
    children: ReactNode;
}

/** A conversation to read, it follows its end. */
export function Conversation({ id, detail, empty, heading, fact, tools, children }: ConversationProps) {
    const list = useRef<HTMLDivElement>(null);
    const isPinned = useRef(true);
    const [isAway, setAway] = useState(false);
    const find = useStore((state) => (state.find?.sessionId === id ? state.find : null));
    const toEnd = () => {
        if (list.current) list.current.scrollTop = list.current.scrollHeight;
    };
    // Whoever is reading further up should not be yanked down with every new line.
    useLayoutEffect(() => {
        if (isPinned.current) toEnd();
    }, [detail]);
    useEffect(() => {
        if (!find || !detail) return;
        const words = plain(find.text.replace(/^…|…$/g, ''));
        const at = detail.messages.findLastIndex((message) => plain(message.text).includes(words));
        const hit = at >= 0 ? list.current?.querySelectorAll('article')[at] : undefined;
        if (hit) {
            isPinned.current = false;
            hit.scrollIntoView({ block: 'center' });
            hit.animate({ outlineColor: ['var(--accent)', 'transparent'], outlineStyle: ['solid', 'solid'], outlineWidth: ['2px', '2px'] }, { duration: 2600 });
        } else notice(t.panels.thatSpotIsFurtherUp);
        setState({ find: null });
    }, [find, detail]);
    const onScroll = () => {
        const element = list.current;
        if (!element) return;
        isPinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60;
        setAway(!isPinned.current);
    };
    return (
        <Panel title={t.panels.conversation} heading={heading} fact={fact} tools={tools} className="terminal">
            <div ref={list} className="chat scroll" onScroll={onScroll}>
                {!detail && <Empty>{empty}</Empty>}
                {detail &&
                    detail.messages.map((message, index) => {
                        const until = detail.messages[index + 1]?.at ?? Number.POSITIVE_INFINITY;
                        const shots = detail.shots.filter((shot) => shot.at >= message.at && shot.at < until);
                        return (
                            <Fragment key={index}>
                                <article className={message.from}>
                                    <time>{clock(message.at)}</time>
                                    <Markdown source={message.text} onLink={openLink} onCode={message.from === 'claude' ? (text) => setState({ handover: { text, from: id } }) : undefined} />
                                </article>
                                {shots.length > 0 && <Shots sessionId={detail.id} shots={shots} />}
                            </Fragment>
                        );
                    })}
            </div>
            {isAway && <ToEnd onClick={toEnd} />}
            <div className="strip">{children}</div>
        </Panel>
    );
}
