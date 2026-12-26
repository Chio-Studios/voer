import { dateFormat } from '../../shared/words.ts';
import { useEffect, useState } from 'react';
import { clock } from '../lib/format.ts';

const DAY = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' });
const LONG_DAY = dateFormat({ dateStyle: 'full' });

/** In full screen the clock of the menu bar is missing. */
export function Clock() {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setTimeout(() => setNow(Date.now()), 60_000 - (Date.now() % 60_000) + 20);
        return () => clearTimeout(timer);
    }, [now]);
    return (
        <time className="clock bar-text" title={LONG_DAY.format(now)}>
            <b>{clock(now)}</b>
            <small>{DAY.format(now)}</small>
        </time>
    );
}
