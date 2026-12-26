import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Skill } from '../../shared/types.ts';

/** The person's own skills from the home and the start folder. */
export function readSkills(folders: string[]): Skill[] {
    const found = new Map<string, Skill>();
    for (const folder of folders) {
        if (!existsSync(folder)) continue;
        for (const entry of readdirSync(folder)) {
            const file = join(folder, entry, 'SKILL.md');
            if (!existsSync(file)) continue;
            const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
            const value = (key: string) => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(head)?.[1]?.replace(/^["']|["']$/g, '').trim() ?? '';
            const name = value('name') || entry;
            found.set(name, { name, description: value('description') });
        }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
