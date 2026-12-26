import { useEffect } from 'react';
import type { AwaySpan } from '../../shared/away.ts';
import { api } from '../lib/api.ts';
import { getState, setState, useStore } from '../lib/store.ts';
import { awayReport, type AwayReport } from './report.ts';

const KEPT = 'away-report';

function isReport(value: unknown): value is AwayReport {
    return typeof value === 'object' && value !== null && 'from' in value && 'to' in value && 'rows' in value && Array.isArray(value.rows) && 'others' in value && Array.isArray(value.others);
}

/** The last report, even after a restart. */
export function keptReport(): AwayReport | undefined {
    try {
        const kept: unknown = JSON.parse(localStorage.getItem(KEPT) ?? 'null');
        return isReport(kept) ? kept : undefined;
    } catch {
        return undefined;
    }
}

async function makeReport(span: AwaySpan): Promise<boolean> {
    const report = awayReport(getState().data, span);
    if (!report) return false;
    const finished = report.rows.filter((row) => row.kind === 'finished').map((row) => row.sessionId);
    const works = await api.request('spanWork', finished, span).catch(() => []);
    const rows = report.rows.map((row) => ({ ...row, ...(works.find((work) => work.sessionId === row.sessionId) ? { work: works.find((work) => work.sessionId === row.sessionId) } : {}) }));
    localStorage.setItem(KEPT, JSON.stringify({ ...report, rows }));
    return true;
}

/** Shows once on returning what has happened. If something else is open, only afterwards. */
export function useAway(): void {
    const isWaiting = useStore((state) => state.isAwayWaiting);
    const isFree = useStore((state) => !state.overlay && !state.handover && !state.menu);
    useEffect(() => api.on('returned', (span) => void makeReport(span).then((isNew) => isNew && setState({ isAwayWaiting: true }))), []);
    useEffect(() => {
        if (isWaiting && isFree) setState({ isAwayWaiting: false, overlay: 'away' });
    }, [isWaiting, isFree]);
}
