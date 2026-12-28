import { isInSight, onInSight } from './in-sight.ts';
import { Pulses, type Fade } from './pulses.ts';

const EVERY = 1000 / 15;
/** While nothing pulses it is enough to look now and then. */
const LOOK_EVERY = 250;

export function calmPulses(): void {
    const pulses = new Pulses();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const round = () => {
        const hasAny = pulses.step(document.getAnimations() as (Animation & Fade)[], performance.now());
        timer = setTimeout(round, hasAny ? EVERY : LOOK_EVERY);
    };
    const follow = () => {
        clearTimeout(timer);
        if (isInSight()) round();
    };
    onInSight(follow);
    follow();
}
