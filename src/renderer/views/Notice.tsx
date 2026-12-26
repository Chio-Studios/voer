import { useStore } from '../lib/store.ts';

/** Short message above everything, disappears by itself. */
export function Notice() {
    const text = useStore((state) => state.notice);
    return (
        <div className="notice" role="status" hidden={!text}>
            {text}
        </div>
    );
}
