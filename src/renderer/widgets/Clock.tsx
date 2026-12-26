import { useEffect, useState } from 'react';
import { isSet, textOf, useEntry } from './entry.ts';
import { titleOf } from './kinds.ts';
import { Quiet, Widget } from './Widget.tsx';
import { locale, t } from '../../texts/index.ts';

/** Redraws exactly when the next second or minute begins. */
export function useNow(every: number): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setTimeout(() => setNow(Date.now()), every - (Date.now() % every) + 15);
        return () => clearTimeout(timer);
    }, [now, every]);
    return now;
}

export function ClockWidget() {
    const entry = useEntry();
    const hasSeconds = isSet(entry.config, 'hasSeconds');
    const zone = textOf(entry.config, 'zone').trim();
    const now = useNow(hasSeconds ? 1000 : 60_000);
    let time = '';
    let date = '';
    try {
        const place = zone ? { timeZone: zone } : {};
        time = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', ...(hasSeconds ? { second: '2-digit' } : {}), ...place }).format(now);
        date = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', ...place }).format(now);
    } catch {
        return (
            <Widget title={titleOf(entry)}>
                <Quiet>{t.widgets.theTimeZone}{zone}{t.widgets.doesNotExistExampleAmerica}</Quiet>
            </Widget>
        );
    }
    return (
        <Widget title={entry.title || (zone ? (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ') : titleOf(entry))} fact={time}>
            <div className="big-show">
                <time className="big-text">{time}</time>
                <span>{date}</span>
            </div>
        </Widget>
    );
}
