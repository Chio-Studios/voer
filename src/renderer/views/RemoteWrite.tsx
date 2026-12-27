import { useState } from 'react';
import type { RemoteSession } from '../../shared/devices.ts';
import { api, errorText } from '../lib/api.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** Enter sends, Shift and Enter makes a new line, as in Claude Code. The text stays if it was not accepted. */
export function RemoteWrite({ session }: { session: RemoteSession }) {
    const [text, setText] = useState('');
    const [said, setSaid] = useState('');
    const [isSending, setSending] = useState(false);
    const send = async () => {
        if (isSending || !text.trim()) return;
        setSending(true);
        setSaid(t.devices.sending);
        const answer = await api.request('sendRemote', session.key, text.trim()).catch((error: unknown) => errorText(error));
        const refusal = typeof answer === 'string' ? answer : answer.refusal && t.devices.refusals[answer.refusal];
        setSaid(refusal || t.devices.sent);
        if (!refusal) setText('');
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
                        setText(event.target.value);
                        setSaid('');
                    }}
                    onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        void send();
                    }}
                />
                <Button icon="send" variant="primary" disabled={isSending || !text.trim()} onClick={() => void send()}>
                    {t.devices.send}
                </Button>
            </div>
        </>
    );
}
