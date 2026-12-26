import { Loading } from '../lib/Loading.tsx';
import { useState } from 'react';
import { ShareBar } from '../lib/charts.tsx';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { openUrl } from '../lib/tasks.ts';
import { textOf, useEntry, useRefresh } from './entry.ts';
import { titleOf } from './kinds.ts';
import { Quiet, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { fullAddress } from '../../shared/address.ts';
import { t } from '../../texts/index.ts';

const parts = () => [
    ['errors', t.widgets.errors2, 'var(--mix-2)'],
    ['tickets', t.widgets.tickets2, 'var(--mix-1)'],
    ['feedback', t.widgets.feedback2, 'var(--mix-5)'],
] as const;

export function Evdina() {
    const entry = useEntry();
    const url = textOf(entry.config, 'url');
    const [isWaiting, setWaiting] = useState(false);
    const { data, error, reload, isLoading } = useRefresh(() => api.request('evdina', entry.id), 60_000, `${entry.id}${url}`);
    const login = async () => {
        setWaiting(true);
        await attempt(() => api.request('loginEvdina', entry.id));
        setWaiting(false);
        reload();
    };
    const products = data?.products ?? [];
    const sum = (part: 'errors' | 'tickets' | 'feedback') => products.reduce((total, product) => total + product[part].length, 0);
    const open = sum('errors') + sum('tickets') + sum('feedback');
    return (
        <Widget
            isLoading={isLoading}
            title={titleOf(entry)}
            fact={!data ? '' : data.state === 'login' ? t.widgets.signIn : open ? t.widgets.open2(open) : t.widgets.allQuiet}
            isAlert={sum('errors') > 0}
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
            {data?.state === 'login' && (
                <div className="widget-form">
                    <Quiet>{isWaiting ? t.widgets.confirmTheSign : t.widgets.theWidgetOnlyReads}</Quiet>
                    <Button icon="forward" variant="primary" disabled={isWaiting} onClick={() => void login()}>
                        {isWaiting ? t.widgets.waitingForTheBrowser : t.widgets.connect}
                    </Button>
                </div>
            )}
            {data?.state === 'on' && (
                <>
                    {open === 0 && <Quiet>{t.widgets.noErrorsInTheLast}</Quiet>}
                    <ShareBar label={t.widgets.openInEvdina} slices={parts().map(([part, name, color]) => ({ key: part, name, color, amount: sum(part) }))} />
                    {products.map((product) => (
                        <details key={product.name} open={parts().some(([part]) => product[part].length > 0)}>
                            <summary>
                                <b>{product.name}</b>
                                <small>{parts().flatMap(([part, name]) => (product[part].length ? [`${product[part].length} ${name}`] : [])).join(', ') || t.widgets.nothingOpen}</small>
                            </summary>
                            <ul className="day">
                                {product.errors.map(({ title, count }) => (
                                    <li key={title}>
                                        {t.widgets.errors} {title} ({count}x)
                                    </li>
                                ))}
                                {product.tickets.map(({ title }) => (
                                    <li key={title}>{t.widgets.tickets} {title}</li>
                                ))}
                                {product.feedback.map(({ title }) => (
                                    <li key={title}>{t.widgets.feedback} {title}</li>
                                ))}
                            </ul>
                        </details>
                    ))}
                </>
            )}
        </Widget>
    );
}
