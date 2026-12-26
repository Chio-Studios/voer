import type { AwaySpan, SpanWork } from '../../shared/away.ts';
import { terminalOf } from '../../shared/approvals.ts';
import type { SessionSummary, Snapshot } from '../../shared/types.ts';
import { BUILD_TEXT, latestBuilds } from '../lib/builds.ts';
import { count } from '../lib/format.ts';
import { fiveHourLimit, isStuck } from '../lib/team.ts';
import { t } from '../../texts/index.ts';

export interface AwayRow {
    sessionId: string;
    title: string;
    project: string;
    /** `asks` is asking something, `stuck` is a silent worker. */
    kind: 'asks' | 'stuck' | 'finished' | 'working';
    /** Since when, for finished ones when. 0 means unknown. */
    at: number;
    text: string;
    hasApproval: boolean;
    work?: SpanWork;
}

/** Captured on returning, so that it still reads the same later. */
export interface AwayReport extends AwaySpan {
    rows: AwayRow[];
    others: string[];
}

type AwayData = Pick<Snapshot, 'sessions' | 'terminals' | 'projects' | 'approvals' | 'github' | 'builds' | 'statuses' | 'settings'>;

const MOST_TEXT = 220;

/** The last statement without code blocks and markup, at most two sentences. */
export function shortWords(text: string): string {
    const plain = text
        .replace(/```[\s\S]*?(```|$)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, '')
        .replace(/[*`]+/g, '')
        .split(/\n\s*\n|\n/)
        .map((line) => line.trim())
        .find((line) => line !== '');
    if (!plain) return '';
    const words = plain.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
    return words.length > MOST_TEXT ? `${words.slice(0, MOST_TEXT).trimEnd()} …` : words;
}

const isIn = (at: number | undefined, { from, to }: AwaySpan) => at !== undefined && at >= from && at <= to;

function others({ github, builds, statuses, projects }: AwayData, span: AwaySpan): { news: string[]; limit: string[] } {
    const issues = github.issues.filter((issue) => isIn(issue.createdAt, span)).length;
    const nameOf = (repo: string) => projects.find((project) => project.github === repo && !project.worktreeOf)?.name ?? repo.split('/').at(-1);
    const done = latestBuilds(builds).filter((build) => build.state !== 'running' && isIn(build.updatedAt, span));
    const byRepo = [...Map.groupBy(done, (build) => build.repo)].map(([repo, own]) => t.overview.buildOf(nameOf(repo) ?? repo, BUILD_TEXT[own.find((build) => build.state === 'failed')?.state ?? own[0]?.state ?? 'ok']));
    const limit = fiveHourLimit(statuses, span.to);
    return { news: [...(issues > 0 ? [count(issues, t.overview.newIssue, t.overview.newIssues)] : []), ...byRepo], limit: limit ? [t.overview.n5HourLimitAt(Math.round(limit.used))] : [] };
}

/** What happened during that time, `undefined` if none of it is new. */
export function awayReport(data: AwayData, span: AwaySpan): AwayReport | undefined {
    const { sessions, terminals, projects, approvals, settings } = data;
    const master = terminals.find((terminal) => terminal.role === 'master')?.sessionId;
    const leadOf = (session: SessionSummary) => sessions.find((entry) => entry.id === session.lead);
    const projectOf = ({ repos }: SessionSummary) => projects.find((project) => project.path === (repos.find((repo) => repo !== settings.workspace) ?? repos[0]))?.name ?? '';
    const row = (session: SessionSummary, kind: AwayRow['kind'], at: number, text: string): AwayRow => ({
        sessionId: session.id,
        title: session.lead ? t.overview.worker(session.title) : session.id === master ? t.overview.master : session.title,
        project: session.id === master ? '' : projectOf(session) || projectOf(leadOf(session) ?? session),
        kind,
        at,
        text,
        hasApproval: approvals.some((approval) => approval.state === 'open' && isIn(approval.createdAt, span) && (approval.sessionId === session.id || terminalOf(approval, terminals)?.sessionId === session.id)),
    });
    const rows = sessions.flatMap((session): AwayRow[] => {
        if (isStuck(session, span.to)) return [row(session, 'stuck', session.updatedAt, session.lastStep)];
        if (session.lead) return [];
        if (session.state === 'asks') return [row(session, 'asks', session.updatedAt, session.lastStep || t.overview.claudeIsWaiting)];
        if (session.state === 'busy') return [row(session, 'working', session.busySince ?? 0, session.lastStep)];
        return isIn(session.finishedAt, span) ? [row(session, 'finished', session.finishedAt ?? 0, shortWords(session.lastText))] : [];
    });
    const { news, limit } = others(data, span);
    const isNew = news.length > 0 || rows.some((entry) => entry.kind !== 'working' && entry.at >= span.from);
    return isNew ? { ...span, rows, others: [...news, ...limit] } : undefined;
}

/** “6 files, 3 commits”, empty if it changed nothing. */
export function workText(work: SpanWork | undefined): string {
    if (!work || work.files + work.commits === 0) return '';
    return [work.files > 0 && count(work.files, t.overview.file, t.overview.files), work.commits > 0 ? count(work.commits, t.overview.commit, t.overview.commits) : t.overview.nothingCommitted].filter(Boolean).join(', ');
}
