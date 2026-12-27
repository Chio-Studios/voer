import { useState } from 'react';
import type { RemoteSession } from '../../shared/devices.ts';
import { api, errorText } from '../lib/api.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** What was typed per session, so that looking at something else does not lose it. */
const drafts = new Map<string, string>();

/** Enter sends, Shift and Enter makes a new line, as in Claude Code. The text stays if it was not accepted. */
export function RemoteWrite({ session }: { session: RemoteSession }) {
    const [text, setText] = useState(() => drafts.get(session.key) ?? '');
    const canSend = !session.isAway && session.state !== 'asks';
    const write = (next: string) => {
        drafts.set(session.key, next);
        setText(next);
    };
    const [said, setSaid] = useState('');
    const [isSending, setSending] = useState(false);
    const send = async () => {
        if (isSending || !canSend || !text.trim()) return;
        setSending(true);
        setSaid(t.devices.sending);
        const answer = await api.request('sendRemote', session.key, text.trim()).catch((error: unknown) => errorText(error));
        const refusal = typeof answer === 'string' ? answer : answer.refusal && t.devices.refusals[answer.refusal];
        setSaid(refusal || (typeof answer !== 'string' && answer.isWaiting ? t.devices.sentWaits : t.devices.sent));
        if (!refusal) write('');
        setSending(false);
    };
    return (
        <>
            {said && <span role="status">{said}</span>}
            <div className="remote-write">
                <textarea
                    rows={2}
                    value={text}
                    aria-label={t.devices.writeTo(session.deviceName)}
                    placeholder={t.devices.writeTo(session.deviceName)}
                    onChange={(event) => {
                        write(event.target.value);
                        setSaid('');
                    }}
                    onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        void send();
                    }}
                />
                <Button icon="send" variant="primary" disabled={isSending || !canSend || !text.trim()} onClick={() => void send()}>
                    {t.devices.send}
                </Button>
            </div>
        </>
    );
}
