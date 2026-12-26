import type { DayProject } from './types.ts';

export interface ClosedIssue {
    repo: string;
    number: number;
    title: string;
    url: string;
    closedAt: number;
}

export interface DayReview {
    /** `2026-12-24` */
    date: string;
    /** Where the written review is or would be. */
    path: string;
    /** Empty as long as nobody has written it. */
    text: string;
    projects: DayProject[];
    closed: ClosedIssue[];
    /** What could not be read, in plain words. */
    errors: string[];
}

/** The section “Tomorrow” from the last review. */
export interface DayPlan {
    /** Day of the review. */
    from: string;
    isForToday: boolean;
    text: string;
}

export const dayOf = (at: number) => new Date(at).toLocaleDateString('sv');
