import { useEffect, useMemo, useState } from 'react';
import type { RemoteSession } from '../../shared/devices.ts';
import type { SearchHit, View } from '../../shared/types.ts';
import { showBeside, showView, viewOfSession } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { when } from '../lib/format.ts';
import { setState, useStore } from '../lib/store.ts';
import { DeviceSign } from './DeviceSign.tsx';
import { Picker, type PickerItem } from './Picker.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

const MIN_QUERY = 3;
const TYPING = 180;

/** Searches everything ever said as soon as one stops typing briefly. */
function useHits(query: string): { query: string; hits: SearchHit[] } {
    const [found, setFound] = useState<{ query: string; hits: SearchHit[] }>({ query: '', hits: [] });
    useEffect(() => {
        if (query.trim().length < MIN_QUERY) return setFound({ query: '', hits: [] });
        let isCurrent = true;
        const timer = setTimeout(() => void api.request('searchSessions', query).then((hits) => isCurrent && setFound({ query, hits })), TYPING);
        return () => {
            isCurrent = false;
            clearTimeout(timer);
        };
    }, [query]);
    return found;
}

function DeviceNote({ session }: { session: RemoteSession }) {
    return (
        <>
            {session.isAway && `${t.devices.awayShort} `}
            <DeviceSign name={session.deviceName} />
        </>
    );
}

/** `isBeside`: the choice opens beside what is open. Otherwise that works with ⌘ and Enter or ⌘ and click. */
export function Finder({ isBeside = false }: { isBeside?: boolean }) {
    const open = (view: View, isWanted: boolean) => (isBeside || isWanted ? showBeside(view) : showView(view));
    const [query, setQuery] = useState('');
    const found = useHits(query);
    const { sessions, remotes, projects, notes } = useStore((state) => state.data);
    const items = useMemo((): PickerItem[] => {
        const isOpen = (state: string) => state !== 'ended';
        return [
            ...[...sessions].sort((a, b) => Number(isOpen(b.state)) - Number(isOpen(a.state))).map((session) => ({ key: session.id, group: isOpen(session.state) ? t.panels.open2 : t.panels.earlierSessions, title: session.title, note: when(session.updatedAt), search: `${session.title} ${session.lastText} ${session.repos.join(' ')}`, icon: <StateSign state={session.state} />, choose: (isWanted: boolean) => open(viewOfSession(session), isWanted) })),
            ...remotes.map((session) => ({ key: session.key, group: t.devices.otherDevices, title: session.title, note: <DeviceNote session={session} />, search: `${session.title} ${session.lastText} ${session.project} ${session.deviceName}`, icon: <StateSign state={session.isAway ? 'paused' : session.state} />, choose: (isWanted: boolean) => open({ kind: 'remote', id: session.key }, isWanted) })),
            ...projects.map((project) => ({ key: project.path, group: t.panels.projects, title: project.name, note: project.branch, search: `${project.name} ${project.path}`, choose: (isWanted: boolean) => open({ kind: 'project', id: project.path }, isWanted) })),
            ...notes.map((note) => ({ key: note.id, group: t.panels.knowledge, title: note.title, note: note.folder, search: `${note.title} ${note.folder} ${note.excerpt}`, choose: (isWanted: boolean) => open({ kind: 'note', id: note.id }, isWanted) })),
        ];
    }, [sessions, remotes, projects, notes, isBeside]);
    const said = useMemo(
        () =>
            found.hits.flatMap(({ sessionId, text }, index): PickerItem[] => {
                const session = sessions.find((entry) => entry.id === sessionId);
                if (!session) return [];
                const choose = (isWanted: boolean) => {
                    setState({ find: { sessionId, text } });
                    open(viewOfSession(session), isWanted);
                };
                // The excerpt does not always show every word searched for, the message was found nevertheless.
                return [{ key: `${sessionId}:${index}`, group: t.panels.inConversations, title: text, note: `${session.title.slice(0, 40)}, ${when(session.updatedAt)}`, search: `${text} ${found.query} ${query}`, choose }];
            }),
        [found, sessions, query, isBeside],
    );
    return <Picker label={isBeside ? t.panels.openBeside : t.panels.searchEverything} placeholder={isBeside ? t.panels.whatShouldBeBesideIt : t.panels.sessionProjectNoteOrSomething} footer={isBeside ? undefined : <footer className="quiet">{t.panels.andEnterOpensItBeside}</footer>} items={[...items, ...said]} onQuery={setQuery} />;
}
