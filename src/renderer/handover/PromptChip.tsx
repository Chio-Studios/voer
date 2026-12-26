import { useEffect, useMemo, useState } from 'react';
import type { ChatMessage } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { promptsIn } from '../lib/prompts.ts';
import { notice, setState } from '../lib/store.ts';
import { Popover } from '../ui/Popover.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => notice(t.project.promptCopied));

/** Prompts Claude has written in this session. Only appears if there are any. */
export function PromptChip({ sessionId, messages }: { sessionId: string; messages: ChatMessage[] }) {
    const prompts = useMemo(() => promptsIn(messages), [messages]);
    if (prompts.length === 0) return null;
    return (
        <Popover icon="chat" label={t.project.prompts(prompts.length)} title={t.project.passOnPrompts} isMiddle>
            <ul className="handover-prompts">
                {prompts.map((text) => (
                    <li key={text}>
                        <p>{text}</p>
                        <div className="chips">
                            <Button icon="send" variant="primary" onClick={() => setState({ handover: { text, from: sessionId } })}>
                                {t.project.giveToASession}
                            </Button>
                            <Button icon="copy" onClick={() => copy(text)}>
                                {t.project.copy}
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
        </Popover>
    );
}

/** For the master: its conversation is not read anywhere else, so look after every new message. */
export function LoadedPromptChip({ sessionId, stamp }: { sessionId: string; stamp: number }) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    useEffect(() => {
        let isCurrent = true;
        void attempt(() => api.request('sessionDetail', sessionId)).then((detail) => isCurrent && setMessages(detail?.messages ?? []));
        return () => {
            isCurrent = false;
        };
    }, [sessionId, stamp]);
    return <PromptChip sessionId={sessionId} messages={messages} />;
}
