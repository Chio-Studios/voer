import type { Health } from '../../shared/widgets.ts';
import { Loading } from '../lib/Loading.tsx';
import { api } from '../lib/api.ts';
import { openUrl } from '../lib/tasks.ts';
import { textOf, useEntry, useRefresh } from './entry.ts';
import { KINDS } from './kinds.ts';
import { Quiet, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { fullAddress } from '../../shared/address.ts';
import { t } from '../../texts/index.ts';
import { decimal } from '../../shared/words.ts';

const TEXT: Record<Health, string> = { up: 'erreichbar', get down() { return t.widgets.unreachable; }, get pending() { return t.widgets.checking; }, get maintenance() { return t.widgets.maintenance; } };
const BEATS = 40;

export function Status() {
    const entry = useEntry();
    const url = textOf(entry.config, 'url');
    const { data, error, isLoading } = useRefresh(() => api.request('statusPage', entry.id), 30_000, `${entry.id}${url}`);
    const down = data?.monitors.filter(({ health }) => health === 'down') ?? [];
    return (
        <Widget
            isLoading={isLoading}
            title={entry.title || data?.title || KINDS.status.title}
            fact={!data ? '' : down.length ? t.widgets.down(down.length) : t.widgets.everythingIsRunning}
            isAlert={down.length > 0}
            tools={
                url && (
                    <Button icon="browser" onClick={() => openUrl(fullAddress(url))}>
                        {t.widgets.open}
                    </Button>
                )
            }
        >
            {error && <Quiet>{error}</Quiet>}
            {!data && !error && <Loading />}
            {data?.incident && <p className="task-failed status-incident">{data.incident}</p>}
            <ul className="monitors">
                {data?.monitors.map(({ name, health, ping, uptime, beats }) => (
                    <li key={name} data-health={health}>
                        <i className="dot" />
                        <b>{name}</b>
                        <small>{[TEXT[health], ping !== undefined && health === 'up' && `${Math.round(ping)} ms`, uptime !== undefined && t.widgets.upToday(decimal(uptime * 100, 2))].filter(Boolean).join(', ')}</small>
                        <span className="beats">
                            {beats.slice(-BEATS).map((beat, index) => (
                                <i key={index} data-health={beat.health} title={[TEXT[beat.health], beat.ping !== undefined && `${Math.round(beat.ping)} ms`].filter(Boolean).join(', ')} />
                            ))}
                        </span>
                    </li>
                ))}
            </ul>
        </Widget>
    );
}
