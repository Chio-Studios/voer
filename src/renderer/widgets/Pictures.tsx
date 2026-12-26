import { Loading } from '../lib/Loading.tsx';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { isSet, numberOf, useEntry, useRefresh } from './entry.ts';
import { titleOf } from './kinds.ts';
import { Quiet, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

export function Pictures() {
    const entry = useEntry();
    const seconds = numberOf(entry.config, 'seconds', 12);
    const key = `${entry.id}${JSON.stringify(entry.config.paths)}`;
    const { data: amount, error, isLoading } = useRefresh(() => api.request('pictures', entry.id), 60_000, key);
    const [index, setIndex] = useState(0);
    const [isPaused, setPaused] = useState(false);
    const [picture, setPicture] = useState('');
    const place = amount ? ((index % amount) + amount) % amount : 0;
    useEffect(() => {
        if (!amount) return;
        let isCurrent = true;
        api.request('picture', entry.id, place).then(
            (next) => isCurrent && setPicture(next),
            // A broken picture should not stop the row.
            () => isCurrent && setTimeout(() => setIndex((current) => current + 1), 1500),
        );
        return () => {
            isCurrent = false;
        };
    }, [amount, place, key]);
    useEffect(() => {
        if (isPaused || !amount || amount < 2) return;
        const timer = setTimeout(() => setIndex(place + 1), Math.max(2, seconds) * 1000);
        return () => clearTimeout(timer);
    }, [isPaused, amount, place, seconds]);
    return (
        <Widget isLoading={isLoading} title={titleOf(entry)} fact={amount ? t.widgets.of2(place + 1, amount) : ''}>
            {error && <Quiet>{error}</Quiet>}
            {!picture && !error && amount !== 0 && <Loading rows={1} />}
            {amount === 0 && <Quiet>{t.widgets.thereAreNoPicturesHere}</Quiet>}
            {picture && Boolean(amount) && (
                <div className="slideshow" data-fill={isSet(entry.config, 'isFilled') || undefined}>
                    <img key={picture.slice(-60)} src={picture} alt="" draggable={false} />
                    <div>
                        <Button icon="back" aria-label={t.widgets.previousPicture} onClick={() => setIndex(place - 1)} />
                        <Button icon={isPaused ? 'play' : 'pause'} onClick={() => setPaused(!isPaused)}>
                            {isPaused ? t.widgets.play : t.widgets.pause}
                        </Button>
                        <span>
                            {place + 1} {t.widgets.of} {amount}
                        </span>
                        <Button icon="forward" aria-label={t.widgets.nextPicture} onClick={() => setIndex(place + 1)} />
                    </div>
                </div>
            )}
        </Widget>
    );
}
