import { getOptions } from '../map/options.ts';
import { cueFor, type Places } from './cues.ts';
import { sounds } from './sound.ts';
import { getState, subscribe } from './store.ts';

/** What a button sets off is heard first, then the button itself stays silent. */
const WAIT = 30;
/** A window that grew out of its card has already been heard. */
const JUST_HEARD = 700;
const QUIET = 0.6;

/** Makes buttons and windows audible. */
export function hearApp(): () => void {
    let before: Places = getState();
    const isOn = () => getOptions().hearsAll && sounds.enabled;
    const stop = subscribe(() => {
        const now = getState();
        const cue = cueFor(before, now);
        const isWindow = !before.view !== !now.view;
        before = now;
        if (!cue || !isOn() || (isWindow && performance.now() - sounds.heardAt < JUST_HEARD)) return;
        sounds.play(cue, QUIET);
    });
    const onClick = (event: MouseEvent) => {
        const button = event.target instanceof Element ? event.target.closest('button, summary, [role="switch"], input[type="checkbox"]') : null;
        if (!button || !isOn()) return;
        const at = performance.now();
        setTimeout(() => {
            if (sounds.heardAt < at) sounds.play(button.hasAttribute('aria-pressed') ? 'hover' : 'click', QUIET);
        }, WAIT);
    };
    addEventListener('click', onClick, true);
    return () => {
        stop();
        removeEventListener('click', onClick, true);
    };
}
