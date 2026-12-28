import { StateSign } from '../ui/StateSign.tsx';
import { useEffect, useRef } from 'react';
import type { RemoteSession } from '../../shared/devices.ts';
import { replaceView } from '../lib/actions.ts';
import { when } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { STATE_TEXT } from '../lib/tabs.ts';
import { useDevices } from '../lib/useLive.ts';
import { BackButton } from '../panels/BackButton.tsx';
import { Conversation } from '../panels/ChatPanel.tsx';
import { StepsPanel } from '../panels/StepsPanel.tsx';
import { ViewTools } from '../panels/ViewTools.tsx';
import { DeviceSign } from './DeviceSign.tsx';
import { RemoteWindow } from './RemoteWindow.tsx';
import { RemoteWrite } from './RemoteWrite.tsx';
import { t } from '../../texts/index.ts';

function stateLine({ deviceName, isAway, state }: RemoteSession, lastSeenAt: number, isOperated: boolean): string {
    if (isAway) return t.devices.lastState(deviceName, when(lastSeenAt));
    return state === 'asks' && !isOperated ? t.devices.asksThere(deviceName) : t.devices.runsOn(deviceName, STATE_TEXT[state]);
}

/** After `/clear` another session goes on in the same window, so the view moves along with it. */
function useRemoteSession(id: string): RemoteSession | undefined {
    const remotes = useStore((state) => state.data.remotes);
    const last = useRef<RemoteSession>(undefined);
    const own = remotes.find((entry) => entry.key === id);
    if (own) last.current = own;
    const window = last.current?.window?.id;
    const next = own ?? (window ? remotes.find((entry) => entry.deviceId === last.current?.deviceId && entry.window?.id === window) : undefined);
    useEffect(() => {
        if (next && next.key !== id) replaceView({ kind: 'remote', id }, { kind: 'remote', id: next.key });
    }, [next?.key, id]);
    return next;
}

/** A session on another device. If that device allows it, it is a window like any other, otherwise it is there to read along. */
export function RemoteView({ id, isBeside = false }: { id: string; isBeside?: boolean }) {
    const session = useRemoteSession(id);
    const detail = useStore((state) => state.details[session?.key ?? id]) ?? null;
    const device = useDevices()?.devices.find((entry) => entry.id === session?.deviceId);
    // One that was just started takes a moment until it is on the list.
    const wasSeen = useRef(false);
    if (session) wasSeen.current = true;
    const isAway = !session || session.isAway;
    const mayOperate = device?.facts?.mayOperate === true;
    const wasOperated = useRef(false);
    const isOperated = mayOperate && session?.window !== undefined && (!isAway || wasOperated.current);
    wasOperated.current = isOperated;
    const dot = session && !isAway && <StateSign state={session.state} steps={session.toolCount} />;
    const line = session ? stateLine(session, device?.lastSeenAt ?? session.updatedAt, isOperated) : wasSeen.current ? t.devices.gone : t.devices.starting;
    if (isOperated && session?.window) {
        return (
            <RemoteWindow
                session={session}
                window={session.window}
                detail={detail}
                isBeside={isBeside}
                state={
                    <>
                        {dot} {line}
                    </>
                }
            />
        );
    }
    return (
        <div className="view remote-view" data-away={isAway || undefined}>
            <StepsPanel detail={detail} isRemote />
            <Conversation
                id={id}
                detail={detail}
                empty={session?.isAway ? t.devices.notLoaded : t.devices.loading}
                heading={
                    <>
                        <BackButton isBeside={isBeside} />
                        <h2>{session?.title ?? t.devices.remoteSession}</h2>
                        {session && <DeviceSign name={session.deviceName} />}
                    </>
                }
                fact={session && [session.project, session.folder].filter(Boolean).join(', ')}
                tools={<ViewTools isBeside={isBeside} />}
            >
                {dot}
                <span>{line}</span>
                {session?.window && !mayOperate && <span>{t.devices.notOperable(session.deviceName)}</span>}
                {session && device && (device.facts?.mayWork ? <RemoteWrite session={session} /> : <span>{t.devices.notAllowed(session.deviceName)}</span>)}
            </Conversation>
        </div>
    );
}
