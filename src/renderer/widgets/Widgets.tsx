import { useEffect, useState, type DragEvent, type FunctionComponent } from 'react';
import { createPortal } from 'react-dom';
import type { WidgetEntry, WidgetKind } from '../../shared/widgets.ts';
import { tint } from '../github/parts.tsx';
import { isWidgetHandle } from '../lib/scroll.ts';
import { useStore } from '../lib/store.ts';
import { SystemWidget } from '../system/SystemWidget.tsx';
import { Builds } from './Builds.tsx';
import { ClockWidget } from './Clock.tsx';
import { Countdown } from './Countdown.tsx';
import { CustomWidget } from './Custom.tsx';
import { Docker } from './Docker.tsx';
import { EntryProvider } from './entry.ts';
import { Evdina } from './Evdina.tsx';
import { FocusTimer } from './FocusTimer.tsx';
import { Health } from './Health.tsx';
import { cardOf, hostOf } from './hosts.ts';
import { KINDS, swapWidgets } from './kinds.ts';
import { saveWidgets } from './manage.ts';
import { measureNeeds } from './needs.ts';
import { Music } from './Music.tsx';
import { Pictures } from './Pictures.tsx';
import { Prompts } from './Prompts.tsx';
import { Servers } from './Servers.tsx';
import { Status } from './Status.tsx';
import { Today } from './Today.tsx';
import { Unsaved } from './Unsaved.tsx';
import { Usage } from './Usage.tsx';
import { WeatherWidget } from './WeatherWidget.tsx';
import { t } from '../../texts/index.ts';

const MEASURE_EVERY = 800;
const DRAG = 'application/x-widget';
const CONTENT: Record<WidgetKind, FunctionComponent> = { servers: Servers, prompts: Prompts, music: Music, usage: Usage, today: Today, system: SystemWidget, clock: ClockWidget, builds: Builds, docker: Docker, unsaved: Unsaved, timer: FocusTimer, countdown: Countdown, pictures: Pictures, weather: WeatherWidget, status: Status, evdina: Evdina, health: Health, custom: CustomWidget };

function Content({ entry }: { entry: WidgetEntry }) {
    const Kind = CONTENT[entry.kind];
    return (
        <EntryProvider value={entry}>
            <Kind />
        </EntryProvider>
    );
}

/** Columns over the full height beside the view. On narrow screens all are on top of each other in one. Dragged by the title they swap places. */
export function Widgets({ side }: { side: 'left' | 'right' | 'all' }) {
    const widgets = useStore((state) => state.data.settings.widgets);
    const [grabbed, setGrabbed] = useState('');
    const half = Math.ceil(widgets.length / 2);
    const shown = side === 'all' ? widgets : side === 'left' ? widgets.slice(0, half) : widgets.slice(half);
    if (shown.length === 0) return null;
    const drop = (event: DragEvent, id: string) => {
        const from = event.dataTransfer.getData(DRAG);
        event.preventDefault();
        if (from && from !== id) void saveWidgets(swapWidgets(widgets, from, id));
    };
    return (
        <aside className="widgets scroll" data-side={side} aria-label={t.widgets.widgets}>
            {shown.map((entry) => (
                <div
                    key={entry.id}
                    className="widget-slot"
                    style={tint(KINDS[entry.kind].color)}
                    draggable={grabbed === entry.id}
                    onPointerDown={(event) => setGrabbed(isWidgetHandle(event.target) ? entry.id : '')}
                    onDragStart={(event) => event.dataTransfer.setData(DRAG, entry.id)}
                    onDragOver={(event) => event.dataTransfer.types.includes(DRAG) && event.preventDefault()}
                    onDrop={(event) => drop(event, entry.id)}
                >
                    <Content entry={entry} />
                </div>
            ))}
        </aside>
    );
}

/** The same widgets as cards: the map determines the place, React draws the content. */
export function WidgetCards() {
    const widgets = useStore((state) => state.data.settings.widgets);
    useEffect(() => {
        const timer = setInterval(() => measureNeeds(widgets), MEASURE_EVERY);
        return () => clearInterval(timer);
    }, [widgets]);
    return widgets.map((entry) => createPortal(<Content entry={entry} />, hostOf(cardOf(entry.id)), entry.id));
}
