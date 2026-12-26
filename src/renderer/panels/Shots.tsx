import { useEffect, useState } from 'react';
import type { ShotRef } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { clock } from '../lib/format.ts';
import { Button } from '../ui/Button.tsx';
import { ImageViewer } from '../ui/ImageViewer.tsx';
import { t } from '../../texts/index.ts';

const KEEP = 40;
const cache = new Map<string, string>();

const nameOf = (shot: ShotRef) => shot.label || t.panels.fromYou;

function useShot(sessionId: string, shot: ShotRef | undefined): string {
    const key = shot ? `${shot.stepId}:${shot.index}` : '';
    const [loaded, setLoaded] = useState({ key: '', url: '' });
    useEffect(() => {
        if (!shot || cache.has(key)) return;
        let isCurrent = true;
        void api.request('shot', sessionId, shot.stepId, shot.index).then((url) => {
            cache.set(key, url);
            const oldest = cache.keys().next().value;
            if (cache.size > KEEP && oldest !== undefined) cache.delete(oldest);
            if (isCurrent) setLoaded({ key, url });
        });
        return () => {
            isCurrent = false;
        };
    }, [sessionId, key, shot]);
    return cache.get(key) ?? (loaded.key === key ? loaded.url : '');
}

function Thumbnail({ sessionId, shot, onOpen }: { sessionId: string; shot: ShotRef; onOpen: () => void }) {
    const url = useShot(sessionId, shot);
    return (
        <Button data-from={shot.from} title={`${clock(shot.at)} ${nameOf(shot)}`} onClick={onOpen}>
            {url && <img src={url} alt={nameOf(shot)} />}
        </Button>
    );
}

function Gallery({ sessionId, shots, start, onClose }: { sessionId: string; shots: ShotRef[]; start: number; onClose: () => void }) {
    const [index, setIndex] = useState(start);
    const shot = shots[index];
    const url = useShot(sessionId, shot);
    if (!shot) return null;
    return <ImageViewer url={url} label={nameOf(shot)} caption={`${clock(shot.at)}, ${nameOf(shot)}`} index={index} amount={shots.length} onStep={setIndex} onClose={onClose} />;
}

export function Shots({ sessionId, shots, previews = 6 }: { sessionId: string; shots: ShotRef[]; previews?: number }) {
    const [open, setOpen] = useState<number>();
    const first = Math.max(0, shots.length - previews);
    return (
        <div className="shots">
            {shots.slice(first).map((shot, index) => (
                <Thumbnail key={`${shot.stepId}:${shot.index}`} sessionId={sessionId} shot={shot} onOpen={() => setOpen(first + index)} />
            ))}
            {shots.length > previews && (
                <Button icon="picture" className="all" onClick={() => setOpen(shots.length - 1)}>
                    {t.panels.all} {shots.length} {t.panels.images}
                </Button>
            )}
            {open !== undefined && <Gallery sessionId={sessionId} shots={shots} start={open} onClose={() => setOpen(undefined)} />}
        </div>
    );
}
