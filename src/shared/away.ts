/** From when to when nobody did anything in the app. */
export interface AwaySpan {
    from: number;
    to: number;
}

/** What a session got done within a time. */
export interface SpanWork {
    sessionId: string;
    files: number;
    commits: number;
}
