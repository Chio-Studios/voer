import { Loading } from '../lib/Loading.tsx';
import { api } from '../lib/api.ts';
import { textOf, useEntry, useRefresh } from './entry.ts';
import { KINDS } from './kinds.ts';
import { weatherPath, weatherText } from './weather-text.ts';
import { Quiet, Widget } from './Widget.tsx';
import { t } from '../../texts/index.ts';
import { dateFormat } from '../../shared/words.ts';

const DAY = dateFormat({ weekday: 'short' });
const degrees = (value: number) => `${Math.round(value)}°`;

const Sign = ({ code, isDay }: { code: number; isDay?: boolean }) => (
    <svg viewBox="0 0 24 24" className="weather-sign" role="img" aria-label={weatherText(code)}>
        <path d={weatherPath(code, isDay)} />
    </svg>
);

export function WeatherWidget() {
    const entry = useEntry();
    const { data, error, isLoading } = useRefresh(() => api.request('weather', entry.id), 15 * 60_000, `${entry.id}${textOf(entry.config, 'place')}`);
    return (
        <Widget isLoading={isLoading} title={entry.title || data?.place || KINDS.weather.title} fact={data ? degrees(data.temperature) : ''}>
            {error && <Quiet>{error}</Quiet>}
            {!data && !error && <Loading />}
            {data && (
                <div className="weather">
                    <div>
                        <Sign code={data.code} isDay={data.isDay} />
                        <strong>{degrees(data.temperature)}</strong>
                        <span>
                            {weatherText(data.code)}
                            <small>
                                {t.widgets.feelsLike} {degrees(data.feels)}{t.widgets.wind} {Math.round(data.wind)} {t.widgets.kmH}
                            </small>
                        </span>
                    </div>
                    <ol>
                        {data.days.map(({ date, code, low, high, rain }, index) => (
                            <li key={date} title={t.widgets.rain2(weatherText(code), rain)}>
                                <b>{index === 0 ? t.widgets.today : DAY.format(new Date(`${date}T12:00:00`))}</b>
                                <Sign code={code} />
                                <span>{degrees(high)}</span>
                                <small>{degrees(low)}</small>
                                <small className="rain">{rain} %</small>
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </Widget>
    );
}
