/** Whole calendar days until a date (`2027-05-15`), negative if it is past. */
export function daysUntil(date: string, now: number): number | undefined {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
    const target = new Date(`${date}T12:00:00`).getTime();
    if (Number.isNaN(target)) return undefined;
    return Math.round((target - new Date(now).setHours(12, 0, 0, 0)) / 86_400_000);
}
