import { Fragment, useRef, useState, type PointerEvent, type ReactNode } from 'react';

interface Column {
    key: string;
    weight: number;
    min: number;
    content: ReactNode;
}

function saved(name: string): Record<string, number> {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(`columns:${name}`) ?? '{}');
        return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)) : {};
    } catch {
        return {};
    }
}

/** Columns side by side whose width is dragged at the line in between. The widths are remembered. */
export function Columns({ name, columns }: { name: string; columns: Column[] }) {
    const box = useRef<HTMLDivElement>(null);
    const [weights, setWeights] = useState(() => saved(name));
    const weightOf = (column: Column) => weights[column.key] ?? column.weight;

    const drag = (event: PointerEvent<HTMLDivElement>, left: Column, right: Column) => {
        const total = columns.reduce((sum, column) => sum + weightOf(column), 0);
        const width = box.current?.clientWidth ?? 1;
        const perPixel = total / width;
        const start = event.clientX;
        const [from, to] = [weightOf(left), weightOf(right)];
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        document.body.classList.add('resizing');
        let next = weights;
        const move = (current: globalThis.PointerEvent) => {
            const shift = Math.min(Math.max((current.clientX - start) * perPixel, left.min * perPixel - from), to - right.min * perPixel);
            next = { ...weights, [left.key]: from + shift, [right.key]: to - shift };
            setWeights(next);
        };
        const end = () => {
            handle.removeEventListener('pointermove', move);
            document.body.classList.remove('resizing');
            localStorage.setItem(`columns:${name}`, JSON.stringify(next));
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('lostpointercapture', end, { once: true });
    };

    return (
        <div ref={box} className="columns">
            {columns.map((column, index) => {
                const next = columns[index + 1];
                return (
                    <Fragment key={column.key}>
                        <div className="column" style={{ flexGrow: weightOf(column), minWidth: column.min }}>
                            {column.content}
                        </div>
                        {next && <div className="splitter" role="separator" aria-orientation="vertical" onPointerDown={(event) => drag(event, column, next)} />}
                    </Fragment>
                );
            })}
        </div>
    );
}
