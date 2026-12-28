/** All icons for buttons, drawn on a grid of 12 by 12. */
const ICONS = {
    attach: 'M5 10.5H1.5V7M1.5 10.5 6 6M3 5V1.5h7.5V9H7',
    back: 'M7.5 2 3.5 6l4 4',
    branch: 'M3 1.5v9M3 7.5c4 0 6-1 6-4M9 1.6a1 1 0 1 0 0 2a1 1 0 1 0 0-2',
    browser: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M1.5 6h9M6 1.5C3.6 4 3.6 8 6 10.5C8.4 8 8.4 4 6 1.5',
    chat: 'M1.5 2h9v6.3H5.2L2.8 10.5V8.3H1.5Z',
    check: 'M1.8 6.4 4.7 9.3 10.2 3',
    clock: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M6 3.5V6l1.8 1.2',
    columns: 'M1.5 2h9v8h-9ZM6 2v8',
    copy: 'M4 4h6.5v6.5H4ZM8 4V1.5H1.5V8H4',
    desktop: 'M1.2 2h9.6v6.2H1.2ZM4 10.5h4M6 8.2v2.3',
    detach: 'M7 1.5h3.5V5M10.5 1.5 6 6M9 7v3.5H1.5V3H5',
    diff: 'M6 1.5v5M3.5 4h5M3.5 9.5h5',
    down: 'M2.5 4.5 6 8l3.5-3.5',
    download: 'M6 1.5V8M3 5.2 6 8l3-2.8M1.5 8v2.5h9V8',
    edit: 'M2 10 2.5 7.6 8.3 1.8 10.2 3.7 4.4 9.5Z',
    expand: 'M7.5 1.5h3v3M4.5 10.5h-3v-3M10.5 1.5 7 5M1.5 10.5 5 7',
    folder: 'M1.5 2.5H5L6 4h4.5v5.5h-9Z',
    forward: 'M4.5 2l4 4-4 4',
    home: 'M1.5 6 6 2l4.5 4M3 5v5h6V5',
    issue: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M6 5.4a.6.6 0 1 0 0 1.2a.6.6 0 1 0 0-1.2',
    lock: 'M2.5 5.5h7v5h-7ZM4 5.5V4a2 2 0 0 1 4 0v1.5',
    note: 'M2.5 1.5H7.5L9.5 3.5V10.5H2.5ZM4.3 5.5H7.7M4.3 7.7H7.7',
    overview: 'M1.5 1.5h3.7v3.7H1.5ZM6.8 1.5h3.7v3.7H6.8ZM1.5 6.8h3.7v3.7H1.5ZM6.8 6.8h3.7v3.7H6.8Z',
    pause: 'M4 2.5v7M8 2.5v7',
    phone: 'M3.4 1.2h5.2v9.6H3.4ZM5.3 9.2h1.4',
    pick: 'M2 2 5 10 6.4 6.4 10 5Z',
    picture: 'M1.5 2h9v8h-9ZM1.5 8.2 4.4 5.4 7 8 8.3 6.8 10.5 8.6M8 4.2h.1',
    pin: 'M4 1.5h4M4.7 1.5v3.3L3 7h6L7.3 4.8V1.5M6 7v3.8',
    play: 'M3.5 2v8l6-4Z',
    plus: 'M6 2v8M2 6h8',
    power: 'M6 1.2v4.6M3.4 3a4 4 0 1 0 5.2 0',
    preview: 'M1 6C2.6 3.6 4.2 2.6 6 2.6S9.4 3.6 11 6C9.4 8.4 7.8 9.4 6 9.4S2.6 8.4 1 6M6 4.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8',
    pull: 'M3 1.6a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4M3 4v4M3 8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4M9 8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4M9 8V4.6L6.4 2.6',
    reload: 'M10 6a4 4 0 1 1-1.2-2.8M10 1.5v2.3H7.7',
    reply: 'M4.5 2.5 1.5 5.5l3 3M1.5 5.5h6a3 3 0 0 1 3 3V10',
    search: 'M5 1.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M7.6 7.6 10.6 10.6',
    send: 'M1.5 6h8.5M6.8 2.8 10 6 6.8 9.2',
    settings: 'M1 3.5h5.2M9 3.5h2M7.6 2.1a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8M1 8.5h2M5.8 8.5H11M4.4 7.1a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8',
    sideRight: 'M1.5 2h9v8h-9ZM7.5 2v8',
    skip: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M2.8 9.2l6.4-6.4',
    sort: 'M1.5 3h9M1.5 6h6M1.5 9h3',
    steps: 'M1.5 3h1M4.5 3h6M1.5 6h1M4.5 6h6M1.5 9h1M4.5 9h6',
    stop: 'M3 3h6v6H3Z',
    swap: 'M1.5 4h8M7.3 1.8 9.5 4 7.3 6.2M10.5 8h-8M4.7 5.8 2.5 8l2.2 2.2',
    team: 'M4.3 1.8a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 1 0 0-3.6M1 10c0-2 1.4-3.2 3.3-3.2S7.6 8 7.6 10M8 2.2a1.6 1.6 0 0 1 0 3M9 7c1.3.4 2 1.4 2 3',
    terminal: 'M1.5 2.5 5 6 1.5 9.5M6 9.5h4.5',
    trash: 'M2 3h8M4.5 3V1.5h3V3M3 3l.5 7.5h5L9 3',
    up: 'M2.5 7.5 6 4l3.5 3.5',
    upload: 'M6 8V1.5M3 4.3 6 1.5l3 2.8M1.5 8v2.5h9V8',
    zoomOut: 'M4.5 1v3.5H1M7.5 1v3.5H11M4.5 11V7.5H1M7.5 11V7.5H11',
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
    return (
        <svg viewBox="0 0 12 12" className="glyph" aria-hidden="true">
            <path d={ICONS[name]} />
        </svg>
    );
}
