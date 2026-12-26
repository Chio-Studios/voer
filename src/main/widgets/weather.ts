import type { Weather } from '../../shared/widgets.ts';
import { pick, readRemoteJson } from './remote.ts';
import { language, t } from '../../texts/index.ts';

const KEEP = 10 * 60_000;
const known = new Map<string, { at: number; weather: Weather }>();
const number = (value: unknown) => (typeof value === 'number' ? value : 0);
const numbers = (value: unknown) => (Array.isArray(value) ? value.map(number) : []);

export function readForecast(place: string, data: unknown): Weather {
    const day = (name: string) => numbers(pick(data, `daily.${name}`));
    const dates = pick(data, 'daily.time');
    const [codes, lows, highs, rain] = [day('weather_code'), day('temperature_2m_min'), day('temperature_2m_max'), day('precipitation_probability_max')];
    return {
        place,
        temperature: number(pick(data, 'current.temperature_2m')),
        feels: number(pick(data, 'current.apparent_temperature')),
        wind: number(pick(data, 'current.wind_speed_10m')),
        code: number(pick(data, 'current.weather_code')),
        isDay: pick(data, 'current.is_day') !== 0,
        days: (Array.isArray(dates) ? dates : []).map((date, index) => ({ date: String(date), code: codes[index] ?? 0, low: lows[index] ?? 0, high: highs[index] ?? 0, rain: rain[index] ?? 0 })),
    };
}

/** Weather from Open-Meteo, without an account. Only the entered place is transmitted. */
export async function readWeather(place: string): Promise<Weather> {
    const name = place.trim();
    if (!name) throw new Error(t.computer.aPlaceIsStillMissing);
    const cached = known.get(`${language()} ${name}`);
    if (cached && Date.now() - cached.at < KEEP) return cached.weather;
    const found = await readRemoteJson(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '1', language: language() })}`);
    const [latitude, longitude] = [pick(found, 'results[0].latitude'), pick(found, 'results[0].longitude')];
    if (typeof latitude !== 'number' || typeof longitude !== 'number') throw new Error(t.computer.wasNotFound(name));
    const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'auto', forecast_days: '5' });
    const weather = readForecast(String(pick(found, 'results[0].name') ?? name), await readRemoteJson(`https://api.open-meteo.com/v1/forecast?${query}`));
    known.set(`${language()} ${name}`, { at: Date.now(), weather });
    return weather;
}
