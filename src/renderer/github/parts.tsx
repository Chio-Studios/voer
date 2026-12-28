import type { CSSProperties, ReactNode } from 'react';
import type { GitHubLabel } from '../../shared/github.ts';
import { projectColor } from '../lib/colors.ts';
import { projectOf } from '../lib/github-text.ts';
import { useStore } from '../lib/store.ts';

/** The same color as on the map. */
export function useRepoColor(): (repo: string) => string {
    const projects = useStore((state) => state.data.projects);
    const settings = useStore((state) => state.data.settings);
    return (repo) => projectColor({ projects, settings }, projectOf(projects, repo)?.path) ?? 'var(--fg3)';
}

export const tint = (color: string) => ({ '--tint': color }) as CSSProperties;

export function Tag({ color, title, children }: { color: string; title?: string; children: ReactNode }) {
    return (
        <span className="gh-tag" style={tint(color)} title={title}>
            {children}
        </span>
    );
}

/** Fields of a roadmap such as priority stand before the labels, nothing twice. */
export const withTags = (tags: GitHubLabel[], labels: GitHubLabel[]): GitHubLabel[] => [...tags, ...labels.filter(({ name }) => !tags.some((tag) => tag.name === name))];

/** Of “area:server” only “server” is shown, the full name is in the tooltip. */
export function Labels({ labels }: { labels: GitHubLabel[] }) {
    return labels.map(({ name, color }) => (
        <Tag key={name} color={color} title={name}>
            {name.split(':').at(-1)?.trim() || name}
        </Tag>
    ));
}
