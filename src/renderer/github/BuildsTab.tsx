import { useMemo } from 'react';
import { latestBuilds } from '../lib/builds.ts';
import { shortRepo } from '../lib/github-text.ts';
import { Loading } from '../lib/Loading.tsx';
import { useStore } from '../lib/store.ts';
import { BuildRow, DeployRow } from './BuildRows.tsx';
import { matchesWords } from './groups.ts';
import { tint, useRepoColor } from './parts.tsx';
import { Split } from './Split.tsx';
import { t } from '../../texts/index.ts';

/** The latest runs of GitHub Actions per project, below them deploys and versions. */
export function BuildsTab() {
    const builds = useStore((state) => state.data.builds);
    const isFirst = useStore((state) => state.data.buildsAt === 0);
    const deploys = useStore((state) => state.data.github.deploys);
    const filter = useStore((state) => state.gitHubFilter);
    const colorOf = useRepoColor();
    const latest = useMemo(() => latestBuilds(builds).filter(({ repo, name, title, branch }) => matchesWords(filter, `${repo} ${name} ${title} ${branch}`)), [builds, filter]);
    const shipped = useMemo(() => deploys.filter(({ repo, name }) => matchesWords(filter, `${repo} ${name}`)), [deploys, filter]);
    const isSearching = filter.trim() !== '';
    return (
        <Split>
            <section className="gh-builds" aria-label={t.project.actions}>
                <h3>
                    {t.project.actions} <small>{latest.length}</small>
                </h3>
                {[...Map.groupBy(latest, ({ repo }) => repo)].map(([repo, runs]) => (
                    <section key={repo} className="gh-group" aria-label={shortRepo(repo)} style={tint(colorOf(repo))}>
                        <h4>
                            <i />
                            {shortRepo(repo)}
                        </h4>
                        <ul className="build-rows">
                            {runs.map((build) => (
                                <BuildRow key={build.id} build={build} hasRepo={false} />
                            ))}
                        </ul>
                    </section>
                ))}
                {isFirst && <Loading rows={6} />}
                {!isFirst && latest.length === 0 && <p className="quiet">{isSearching ? t.project.nothingFound : t.project.nothingHasRunHere}</p>}
            </section>
            <section className="gh-builds" aria-label={t.project.deploysAndVersions}>
                <h3>
                    {t.project.deploysAndVersions} <small>{shipped.length}</small>
                </h3>
                <ul className="build-rows">
                    {shipped.map((deploy) => (
                        <DeployRow key={`${deploy.repo}${deploy.kind}${deploy.name}`} deploy={deploy} />
                    ))}
                </ul>
                {shipped.length === 0 && <p className="quiet">{isSearching ? t.project.nothingFound : t.project.nothingInTheLastTwo}</p>}
            </section>
        </Split>
    );
}
