import { useRef } from 'react';
import type { RemoteSession } from '../../shared/devices.ts';
import { when } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { STATE_TEXT } from '../lib/tabs.ts';
import { useDevices } from '../lib/useLive.ts';
import { BackButton } from '../panels/BackButton.tsx';
import { Conversation } from '../panels/ChatPanel.tsx';
import { StepsPanel } from '../panels/StepsPanel.tsx';
import { ViewTools } from '../panels/ViewTools.tsx';
import { DeviceSign } from './DeviceSign.tsx';
import { RemoteWrite } from './RemoteWrite.tsx';
import { t } from '../../texts/index.ts';

function stateLine({ deviceName, isAway, state }: RemoteSession, lastSeenAt: number): string {
    if (isAway) return t.devices.lastState(deviceName, when(lastSeenAt));
    return state === 'asks' ? t.devices.asksThere(deviceName) : t.devices.runsOn(deviceName, STATE_TEXT[state]);
}

/** A session on another device to read along and, if that device allows it, to write to. Whatever it asks is answered over there. */
export function RemoteView({ id, isBeside = false }: { id: string; isBeside?: boolean }) {
    const session = useStore((state) => state.data.remotes.find((entry) => entry.key === id));
    const detail = useStore((state) => state.details[id]) ?? null;
    const device = useDevices()?.devices.find((entry) => entry.id === session?.deviceId);
    // One that was just started takes a moment until it is on the list.
    const wasSeen = useRef(false);
    if (session) wasSeen.current = true;
    const isAway = !session || session.isAway;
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
                {session && !isAway && <i className={`dot ${session.state}`} />}
                <span>{session ? stateLine(session, device?.lastSeenAt ?? session.updatedAt) : wasSeen.current ? t.devices.gone : t.devices.starting}</span>
                {session && device && (device.facts?.mayWork ? <RemoteWrite session={session} /> : <span>{t.devices.notAllowed(session.deviceName)}</span>)}
            </Conversation>
        </div>
    );
}
