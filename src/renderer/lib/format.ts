import { dateFormat, decimal } from '../../shared/words.ts';
import { t } from '../../texts/index.ts';

const TIME = dateFormat({ hour: '2-digit', minute: '2-digit' });
const DAY = dateFormat({ day: '2-digit', month: '2-digit' });

const LONG_DAY = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });

/** “Donnerstag, 24. Dezember” from `2026-12-24`. */
export const dayText = (date: string) => LONG_DAY.format(new Date(`${date}T12:00:00`));

export const clock = (at: number) => TIME.format(at);

export function when(at: number, now = Date.now()): string {
    if (!at) return '';
    const isToday = new Date(at).toDateString() === new Date(now).toDateString();
    return isToday ? t.format.today(TIME.format(at)) : `${DAY.format(at)} ${TIME.format(at)}`;
}

export function duration(ms: number): string {
    if (ms < 1000) return '';
    const seconds = Math.round(ms / 1000);
    if (seconds >= 3600) return t.format.hoursAndMinutes(Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60));
    return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** Duration without seconds: “4 h 17” or “3 d 4 h”. */
export function timeLeft(ms: number): string {
    const minutes = Math.max(0, Math.round(ms / 60_000));
    const hours = Math.floor(minutes / 60);
    if (hours >= 24) return t.format.daysAndHours(Math.floor(hours / 24), hours % 24);
    return hours > 0 ? t.format.hoursShort(hours, String(minutes % 60).padStart(2, '0')) : `${minutes} min`;
}

/** Short for tight spots: “59 min”, “4 h 32”, “1 day 4 h”, “6 days”. */
export function shortTimeLeft(ms: number): string {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days >= 2) return t.format.days(days);
    if (days === 1) return t.format.oneDayAndHours(hours % 24);
    return hours > 0 ? t.format.hoursShort(hours, String(minutes % 60).padStart(2, '0')) : t.format.minutes(minutes);
}

export const tokens = (amount: number) => (amount >= 1_000_000 ? t.format.millions(decimal(amount / 1_000_000, 1)) : `${Math.round(amount / 1000)}k`);
/** Memory counts in powers of two, disks don't; macOS does it the same way. */
export const memorySize = (bytes: number) => gigabytes((bytes / 1024 ** 3) * 1e9);

/** As the system shows it: 12 KB, 3.4 MB. */
export function fileSize(bytes: number): string {
    if (bytes < 1000) return `${bytes} B`;
    return bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${decimal(bytes / 1_000_000, 1)} MB`;
}

export function gigabytes(bytes: number): string {
    const amount = bytes / 1e9;
    return amount < 1 ? `${Math.round(amount * 1000)} MB` : `${decimal(amount, amount < 10 ? 1 : 0)} GB`;
}

export const shortPath = (path: string, home: string) => (home && path.startsWith(home) ? `~${path.slice(home.length)}` : path);
export const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** How long ago in one short word: “20 min”, “3 h”, “5 days”, “7 weeks”. */
export function age(at: number, now = Date.now()): string {
    const minutes = Math.max(1, Math.round((now - at) / 60_000));
    if (minutes < 60) return t.format.minutes(minutes);
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t.format.hours(hours);
    const days = Math.floor(hours / 24);
    if (days < 14) return days === 1 ? t.format.oneDay : t.format.days(days);
    if (days < 70) return t.format.weeks(Math.floor(days / 7));
    return days < 730 ? t.format.months(Math.floor(days / 30)) : t.format.years(Math.floor(days / 365));
}

/** “today”, “1 day ago”, “7 weeks ago”, “3 months ago”. */
export function daysAgo(at: number, now = Date.now()): string {
    const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
    const days = Math.max(0, Math.round((midnight(now) - midnight(at)) / 86_400_000));
    if (days === 0) return t.format.justToday;
    if (days < 14) return t.format.daysAgo(days);
    if (days < 70) return t.format.weeksAgo(Math.floor(days / 7));
    return days < 730 ? t.format.monthsAgo(Math.floor(days / 30)) : t.format.yearsAgo(Math.floor(days / 365));
}
