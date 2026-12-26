/** What it takes to get a window in front of someone. As an interface, because it only exists in Electron. */
interface Front {
    isMinimized(): boolean;
    restore(): void;
    show(): void;
    focus(): void;
}

/** Someone has opened the app once more, maybe a second copy from another folder: the existing window comes, hidden or not. */
export function bringForward(window: Front | undefined, focusApp: () => void): void {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    focusApp();
    window.focus();
}
