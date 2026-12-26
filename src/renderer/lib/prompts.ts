import { fencedBlocks } from '../../shared/fences.ts';
import type { ChatMessage } from '../../shared/types.ts';

const MOST = 8;
const SHORT = 80;
const NOT_PROMPTS = /^(ba|z)?sh$|^(ts|js)x?$|^(json|ya?ml|css|html|diff|sql|python|py|swift|console)$/i;

/** Texts Claude may have written for another session, the newest first. */
export function promptsIn(messages: ChatMessage[]): string[] {
    const prompts = messages
        .filter((message) => message.from === 'claude')
        .flatMap((message) => fencedBlocks(message.text))
        .filter(({ language, text }) => !NOT_PROMPTS.test(language) && text.length >= SHORT)
        .map(({ text }) => text);
    return [...new Set(prompts.reverse())].slice(0, MOST);
}
