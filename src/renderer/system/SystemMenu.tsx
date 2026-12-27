import { useEffect, useState } from 'react';
import type { SystemLoad } from '../../shared/system.ts';
import { gigabytes } from '../lib/format.ts';
import { setState, useStore } from '../lib/store.ts';
import { HoverMenu } from '../views/HoverMenu.tsx';
import { CleanupList } from './CleanupList.tsx';
import { SystemPanel } from './SystemPanel.tsx';
import { diskLevel, levelsOf } from './levels.ts';
import { Choice } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

type Page = 'load' | 'cleanup';
const pages = (): [Page, string][] => [
    ['load', t.overview.load],
    ['cleanup', t.overview.freeUpSpace],
];

function Level({ name, value, isTight }: { name: string; value: string; isTight: boolean }) {
    return (
        <span className="bar-level" data-tight={isTight || undefined}>
            <small>{name}</small>
            <b>{value}</b>
        </span>
    );
}

/** Load at the top of the bar; the dropdown shows who causes it and what can be deleted. */
export function SystemMenu({ system }: { system: SystemLoad }) {
    const isWanted = useStore((state) => state.overlay === 'cleanup');
    const [page, setPage] = useState<Page>('load');
    useEffect(() => {
        if (isWanted) setPage('cleanup');
    }, [isWanted]);
    const { cpu, memory, disk } = levelsOf(system);
    const [main, ...others] = system.disks;
    const leave = () => {
        setPage('load');
        if (isWanted) setState({ overlay: null });
    };
    return (
        <HoverMenu
            className="system-menu"
            name={t.overview.computerCpuRamFree(cpu.share, memory.share, gigabytes(main.free))}
            isForced={isWanted}
            onClose={leave}
            label={
                <>
                    <Level name="CPU" value={`${cpu.share} %`} isTight={cpu.isTight} />
                    <Level name="RAM" value={`${memory.share} %`} isTight={memory.isTight} />
                    <Level name={main.name || t.overview.free} value={main.name ? t.overview.amountFree(gigabytes(main.free)) : gigabytes(main.free)} isTight={disk.isTight} />
                    {/* Another drive only when it runs full, the one with the projects is always there. */}
                    {others.filter((other) => diskLevel(other).isTight).map((other) => (
                        <Level key={other.name} name={other.name} value={t.overview.amountFree(gigabytes(other.free))} isTight />
                    ))}
                </>
            }
        >
            <header className="bar-drop-head">
                <Choice value={page} options={pages()} onChange={setPage} />
            </header>
            {page === 'load' ? (
                <div className="bar-drop-body scroll">
                    <SystemPanel system={system} />
                </div>
            ) : (
                <CleanupList />
            )}
        </HoverMenu>
    );
}
