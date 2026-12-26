export interface Problem {
    id: string;
    title: string;
    text: string;
    /** The original message, for looking it up. */
    detail: string;
    since: number;
    fix?: ProblemFix;
}

export type ProblemFix = { kind: 'command'; label: string; command: string } | { kind: 'setup'; label: string } | { kind: 'retry'; label: string } | { kind: 'trust'; label: string; key: string };
