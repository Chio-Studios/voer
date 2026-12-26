import { useNow } from './Clock.tsx';
import { daysUntil } from './dates.ts';
import { textOf, useEntry } from './entry.ts';
import { titleOf } from './kinds.ts';
import { Quiet, Widget } from './Widget.tsx';
import { t } from '../../texts/index.ts';
import { dateFormat } from '../../shared/words.ts';

const LONG = dateFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export function Countdown() {
    const entry = useEntry();
    const now = useNow(60_000);
    const date = textOf(entry.config, 'date');
    const days = daysUntil(date, now);
    if (days === undefined) {
        return (
            <Widget title={titleOf(entry)}>
                <Quiet>{t.widgets.aDateIsStillMissing}</Quiet>
            </Widget>
        );
    }
    const words = days === 0 ? t.widgets.today : days === 1 ? t.widgets.tomorrow : days === -1 ? t.widgets.yesterday : days > 0 ? t.widgets.days(days) : t.widgets.daysAgo(-days);
    return (
        <Widget title={titleOf(entry)} fact={words}>
            <div className="big-show">
                <strong className="big-text">{Math.abs(days) > 1 ? Math.abs(days) : words}</strong>
                <span>{Math.abs(days) > 1 ? (days > 0 ? t.widgets.daysUntil : t.widgets.daysSince) : ''} {LONG.format(new Date(`${date}T12:00:00`))}</span>
            </div>
        </Widget>
    );
}
