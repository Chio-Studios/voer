import { useEffect, useRef } from 'react';
import type { SessionState } from '../../shared/types.ts';
import { sendWave, Steps } from '../lib/sign-life.ts';
import { SIGNS } from '../lib/sign-shapes.ts';

/** What a session is doing, the same sign as on its card. `steps` lets a wave run off with each step of its work. */
export function StateSign({ state, steps }: { state: SessionState; steps?: number }) {
    const sign = useRef<HTMLElement>(null);
    const life = useRef<Steps>(undefined);
    useEffect(() => {
        const counted = new Steps(() => sign.current && sendWave(sign.current));
        life.current = counted;
        return () => counted.stop();
    }, []);
    useEffect(() => {
        if (state === 'busy' && steps !== undefined) life.current?.see(steps);
        else life.current?.stop();
    }, [state, steps]);
    return (
        <i ref={sign} className={`sign ${state}`}>
            <svg viewBox="0 0 12 12" className="glyph" aria-hidden="true">
                <path d={SIGNS[state]} />
            </svg>
        </i>
    );
}
