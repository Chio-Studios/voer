export interface Editor {
    id: string;
    name: string;
}

export interface SetupCheck {
    id: string;
    title: string;
    state: 'ok' | 'missing' | 'incomplete';
    isNeeded: boolean;
    note: string;
    /** Command to copy, empty if there is nothing to do. */
    command: string;
}
