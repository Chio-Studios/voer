import type { Container, DockerState } from '../../shared/widgets.ts';
import { run } from '../lib/run.ts';
import { findTool } from '../lib/tools.ts';
import { isFields, textOf } from '../lib/fields.ts';
import { platform } from '../platform/index.ts';
import { t } from '../../texts/index.ts';

const UNITS: Record<string, number> = { B: 1, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, KB: 1000, MB: 1000 ** 2, GB: 1000 ** 3 };
export const DOCKER_ACTIONS = ['start', 'stop', 'restart'] as const;
export type DockerAction = (typeof DOCKER_ACTIONS)[number];

const lines = (output: string) => output.split('\n').filter(Boolean).flatMap((line) => {
    const value: unknown = JSON.parse(line);
    return isFields(value) ? [value] : [];
});

export function parseSize(text: string): number {
    const [, amount = '0', unit = 'B'] = /^([\d.]+)\s*([a-z]+)/i.exec(text.trim()) ?? [];
    return Number(amount) * (UNITS[unit.toUpperCase()] ?? 1);
}

/** Output of `docker ps` and `docker stats`, one JSON per line. */
export function parseContainers(list: string, stats: string): Container[] {
    const loads = new Map(lines(stats).map((entry) => [textOf(entry.Name), entry]));
    return lines(list).map((entry) => {
        const labels = textOf(entry.Labels);
        const label = (name: string) => new RegExp(`(?:^|,)${name.replaceAll('.', '\\.')}=([^,]*)`).exec(labels)?.[1] ?? '';
        const load = loads.get(textOf(entry.Names));
        const status = textOf(entry.Status);
        const health = /\((healthy|unhealthy)\)/.exec(status)?.[1] as Container['health'] | undefined;
        const ports = [...new Set([...textOf(entry.Ports).matchAll(/:(\d+(?:-\d+)?)->/g)].map(([, port]) => port))].join(', ');
        return { id: textOf(entry.ID), name: textOf(entry.Names), image: textOf(entry.Image), group: label('com.docker.compose.project'), folder: label('com.docker.compose.project.working_dir'), isRunning: entry.State === 'running', health: health ?? (status.includes('health: starting') ? 'starting' : 'none'), status, ports, cpu: Number.parseFloat(textOf(load?.CPUPerc)) || 0, memory: parseSize(textOf(load?.MemUsage)) };
    });
}

export async function readDocker(): Promise<DockerState> {
    const docker = findTool('docker');
    if (!docker) return { state: 'missing', containers: [] };
    try {
        const list = await run(docker, ['ps', '-a', '--format', '{{json .}}'], { timeout: 8000 });
        const hasRunning = list.includes('"State":"running"');
        const stats = hasRunning ? await run(docker, ['stats', '--no-stream', '--format', '{{json .}}'], { timeout: 12_000 }).catch(() => '') : '';
        return { state: 'on', containers: parseContainers(list, stats) };
    } catch {
        return { state: 'off', containers: [] };
    }
}

/** Starts, stops or restarts. Nothing is ever deleted here, data and volumes stay. */
export async function actDocker(ids: string[], action: DockerAction): Promise<void> {
    const docker = findTool('docker');
    if (!docker || !DOCKER_ACTIONS.includes(action)) throw new Error(t.computer.thatDoesNotWork);
    const known = new Set(parseContainers(await run(docker, ['ps', '-a', '--format', '{{json .}}']), '').map(({ id }) => id));
    if (ids.length === 0 || !ids.every((id) => known.has(id))) throw new Error(t.computer.thisContainerNoLongerExists);
    await run(docker, [action, ...ids], { timeout: 60_000 });
}

export const openDocker = () => platform.openDocker();
