import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/** A session without a window of its own: its conversation to read, and the way back in. */
export function ChatPanel({ session, detail }: { session: SessionSummary; detail: SessionDetail | null }) {
    const list = useRef<HTMLDivElement>(null);
    const isPinned = useRef(true);
    const [isAway, setAway] = useState(false);
    const find = useStore((state) => (state.find?.sessionId === session.id ? state.find : null));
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
        <Panel title={t.panels.conversation} className="terminal">
            <div ref={list} className="chat scroll" onScroll={onScroll}>
                {!detail && <Empty>{t.panels.readingTheTranscript}</Empty>}
                {detail &&
                    detail.messages.map((message, index) => {
                        const until = detail.messages[index + 1]?.at ?? Number.POSITIVE_INFINITY;
                        const shots = detail.shots.filter((shot) => shot.at >= message.at && shot.at < until);
                        return (
                            <Fragment key={index}>
                                <article className={message.from}>
                                    <time>{clock(message.at)}</time>
                                    <Markdown source={message.text} onLink={openLink} onCode={message.from === 'claude' ? (text) => setState({ handover: { text, from: session.id } }) : undefined} />
                                </article>
                                {shots.length > 0 && <Shots sessionId={detail.id} shots={shots} />}
                            </Fragment>
                        );
                    })}
            </div>
            {isAway && <ToEnd onClick={toEnd} />}
            <div className="strip">
                {session.lead ? (
                    <>
                        <span>{t.panels.aWorkerItGets}</span>
                        <Button icon="team" onClick={() => showSession(session.lead ?? '')}>
                            {t.panels.toTheLead}
                        </Button>
                    </>
                ) : session.external ? (
                    <span>{t.panels.currentlyRunningInAnotherTerminal}</span>
                ) : (
                    <Button icon="play" variant="primary" onClick={() => void resumeSession(session.id)}>
                        {t.panels.resumeHere}
                    </Button>
                )}
            </div>
        </Panel>
    );
}
