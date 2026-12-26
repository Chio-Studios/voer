import { t } from '../../texts/index.ts';

const WIDTHS = [72, 54, 86, 63, 78, 48];

/** Placeholder while nothing is there yet; afterwards only the line at the title shows that it is loading. */
export function Loading({ rows = 4, label = t.lib.loading }: { rows?: number; label?: string }) {
    return (
        <div className="loading" role="status" aria-label={label}>
            {Array.from({ length: rows }, (_, index) => (
                <div key={index}>
                    <i />
                    <span style={{ width: `${WIDTHS[index % WIDTHS.length]}%` }} />
                </div>
            ))}
        </div>
    );
}
