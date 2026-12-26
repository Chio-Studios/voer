import { useLayoutEffect, useRef } from 'react';
import type { SessionDetail } from '../../shared/types.ts';
import { useStore } from '../lib/store.ts';
import { Shots } from './Shots.tsx';

/** The images of the conversation right below the terminal, which can't show any itself. The newest is on the right, they are turned off in the bar at the bottom. */
export function ShotStrip({ detail }: { detail: SessionDetail | null }) {
    const isOn = useStore((state) => state.data.settings.showShots);
    const row = useRef<HTMLDivElement>(null);
    const amount = detail?.shots.length ?? 0;
    useLayoutEffect(() => {
        if (row.current) row.current.scrollLeft = row.current.scrollWidth;
    }, [amount, isOn]);
    if (!detail || amount === 0 || !isOn) return null;
    return (
        <div ref={row} className="shot-strip">
            <Shots sessionId={detail.id} shots={detail.shots} previews={12} />
        </div>
    );
}
