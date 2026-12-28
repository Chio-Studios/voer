import type { TerminalSize } from '../../shared/terminal.ts';

/** The window on this computer, all other viewers are devices. */
export const HERE = '';

/** A terminal has one size, no matter how many look at it. It belongs to whoever typed last. */
export class SizeKeeper {
    private readonly wanted = new Map<string, TerminalSize>();
    owner: string | undefined;

    get size(): TerminalSize | undefined {
        return this.owner === undefined ? undefined : this.wanted.get(this.owner);
    }

    owns(viewer: string): boolean {
        return this.owner === undefined || this.owner === viewer;
    }

    want(viewer: string, size: TerminalSize): void {
        this.wanted.set(viewer, size);
        this.owner ??= viewer;
    }

    /** Someone without a window of their own, for example a test, cannot own the size. */
    typed(viewer: string): void {
        if (this.wanted.has(viewer)) this.owner = viewer;
    }

    leave(viewer: string): void {
        this.wanted.delete(viewer);
        if (this.owner === viewer) this.owner = this.wanted.keys().next().value;
    }
}
