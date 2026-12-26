import type { SystemLoad } from '../../shared/system.ts';
import { tint } from '../github/parts.tsx';
import { gigabytes, memorySize } from '../lib/format.ts';
import { linePoints, rememberLoad } from './history.ts';
import { levelsOf } from './levels.ts';
import { useSort } from '../widgets/sorting.ts';
import { Quiet, SortBar } from '../widgets/Widget.tsx';
import { t } from '../../texts/index.ts';

const SHOWN = 10;
const sorts = (): ['memory' | 'cpu', string][] => [
    ['memory', t.overview.byRam],
    ['cpu', t.overview.byCpu],
];

function Load({ label, note, share, isTight }: { label: string; note: string; share: number; isTight: boolean }) {
    return (
        <li className="usage-row" data-tight={isTight || undefined}>
            <span>{label}</span>
            <small>{note}</small>
            <i className="track">
                <i style={{ width: `${Math.min(100, share)}%` }} />
            </i>
        </li>
    );
}

const LINES = [
    ['cpu', 'CPU', 'var(--mix-1)'],
    ['memory', 'RAM', 'var(--mix-2)'],
] as const;

/** CPU and RAM of the last minutes in percent. */
function History({ system }: { system: SystemLoad }) {
    const history = rememberLoad(system);
    if (history.length < 3) return null;
    const now = history.at(-1)?.at ?? 0;
    return (
        <figure className="load-lines">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={t.overview.historyOfCpuAndRam}>
                <path className="grid" d="M0 50H100M0 0H100M0 100H100" />
                {LINES.map(([key, , color]) => (
                    <polyline key={key} points={linePoints(history, key, now)} style={{ stroke: color }} />
                ))}
            </svg>
            <figcaption>
                {LINES.map(([key, name, color]) => (
                    <span key={key} style={tint(color)}>
                        <i /> {name}
                    </span>
                ))}
                <em>{t.overview.last5Minutes}</em>
            </figcaption>
        </figure>
    );
}

export function SystemPanel({ system }: { system: SystemLoad }) {
    const [sort, setSort] = useSort('system', sorts());
    const { memoryUsed, memoryTotal, swapUsed, diskFree, diskTotal, groups } = system;
    const { cpu, memory, disk } = levelsOf(system);
    const top = [...groups].sort((a, b) => b[sort] - a[sort]).slice(0, SHOWN);
    return (
        <>
            <ul>
                <Load label="CPU" note={`${cpu.share} %`} {...cpu} />
                <Load label="RAM" note={t.overview.of(memorySize(memoryUsed), memorySize(memoryTotal))} {...memory} />
                <Load label={t.overview.diskSpace} note={t.overview.freeOf(gigabytes(diskFree), gigabytes(diskTotal))} {...disk} />
            </ul>
            <History system={system} />
            {swapUsed > 1024 ** 3 && <Quiet>{memorySize(swapUsed)} {t.overview.swappedOutTheMacGets}</Quiet>}
            <SortBar value={sort} options={sorts()} onChange={setSort} />
            <ul className="load-groups">
                {top.map((group) => (
                    <li key={group.label} title={group.label}>
                        <span>{group.label}</span>
                        <small>{Math.round(group.cpu)} %</small>
                        <small>{memorySize(group.memory)}</small>
                    </li>
                ))}
            </ul>
        </>
    );
}
