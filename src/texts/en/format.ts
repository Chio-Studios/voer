import type { format as Form } from '../de/format.ts';

export const format: typeof Form = {
    today: (time: string) => `today ${time}`,
    hoursAndMinutes: (hours: number, minutes: number) => `${hours} h ${minutes} min`,
    daysAndHours: (days: number, hours: number) => `${days} d ${hours} h`,
    hoursShort: (hours: number, minutes: string) => `${hours} h ${minutes}`,
    days: (days: number) => `${days} days`,
    oneDayAndHours: (hours: number) => `1 day ${hours} h`,
    minutes: (minutes: number) => `${minutes} min`,
    millions: (amount: string) => `${amount}M`,
    justToday: 'today',
    daysAgo: (days: number) => `${days} ${days === 1 ? 'day' : 'days'} ago`,
    weeksAgo: (weeks: number) => `${weeks} weeks ago`,
    monthsAgo: (months: number) => `${months} months ago`,
    yearsAgo: (years: number) => `${years} years ago`,
};
