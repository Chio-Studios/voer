import type { Problem, ProblemFix } from '../../shared/problems.ts';
import type { OwnPrograms } from '../lib/git-guard.ts';
import { platform } from '../platform/index.ts';
import { t } from '../../texts/index.ts';

type Explained = Omit<Problem, 'since' | 'detail'>;

const command = (label: string, line: string): ProblemFix => ({ kind: 'command', label, command: line });
const retry: ProblemFix = { kind: 'retry', get label() { return t.app.tryAgain; } };

const GITHUB: { pattern: RegExp; problem: Explained }[] = [
    { pattern: /ENOENT|command not found/i, problem: { id: 'github-missing', get title() { return t.app.githubCliIsMissing; }, get text() { return t.app.withoutGhThereAreNo; }, get fix() { return command(t.app.install, `${platform.setup.install.github} --scopes project`); } } },
    { pattern: /SAML/i, problem: { id: 'github-sso', get title() { return t.app.companyRequiresApproval; }, get text() { return t.app.anOrganizationUsesSingleSign; }, get fix() { return command(t.app.authorize, 'gh auth refresh --scopes project'); } } },
    { pattern: /required scopes|INSUFFICIENT_SCOPES/i, problem: { id: 'github-scopes', get title() { return t.app.roadmapsAreMissing; }, get text() { return t.app.theGithubAccessLacks; }, get fix() { return command(t.app.addPermission, 'gh auth refresh --scopes project'); } } },
    { pattern: /gh auth login|Bad credentials|HTTP 401/i, problem: { id: 'github-login', get title() { return t.app.notSignedInToGithub; }, get text() { return t.app.theSignInIsMissing; }, get fix() { return command(t.app.signIn, 'gh auth login --scopes project'); } } },
    { pattern: /rate limit/i, problem: { id: 'github-limit', get title() { return t.app.githubIsThrottling; }, get text() { return t.app.tooManyRequestsThisHour; } } },
    { pattern: /dial tcp|no such host|timed? ?out|network|ECONN|proxyconnect/i, problem: { id: 'github-offline', get title() { return t.app.githubIsUnreachable; }, get text() { return t.app.checkYourInternetVpn; }, fix: retry } },
];

export function explainGitHub(detail: string): Explained {
    return GITHUB.find(({ pattern }) => pattern.test(detail))?.problem ?? { id: 'github-other', title: t.app.githubReportsAnError, text: t.app.theLastKnownState, fix: retry };
}

const PARTS: Record<string, { title: string; text: string; fix?: ProblemFix }> = {
    skills: { get title() { return t.app.skillsAreMissing; }, get text() { return t.app.skillsAreMissingNote; }, get fix() { return command(t.app.askInStartFolder, 'claude'); } },
    transcripts: { get title() { return t.app.transcriptsCantBeRead; }, get text() { return t.app.maybeAnUpdateOfClaude; } },
    projects: { get title() { return t.app.projectsCantBeRead; }, get text() { return t.app.checkWhetherTheProjectFolders; } },
    services: { get title() { return t.app.devServersNotDetected; }, get text() { return t.app.openPortsCould; } },
    system: { get title() { return t.app.loadCantBeMeasured; }, get text() { return t.app.cpuRamAndDiskSpace; } },
    view: { get title() { return t.app.errorInTheInterface; }, get text() { return t.app.partOfTheAppMay; } },
};

/** Repos whose own programs the app does not start, each with the button to trust it. */
export function explainHeldBack(repos: OwnPrograms[], nameOf: (repo: string) => string): (Explained & { detail: string })[] {
    return repos.map(({ repo, commands, key }) => commands.length === 0 ? { id: `repo-${key}`, title: t.app.repoUnreadable(nameOf(repo)), text: t.app.repoUnreadableNote, detail: repo } : ({ id: `repo-${key}`, title: t.app.repoBringsPrograms(nameOf(repo)), text: t.app.repoBringsProgramsNote, detail: `${repo}\n${commands.join('\n')}`, fix: { kind: 'trust', label: t.app.trustRepo, key } }));
}

export function explainPart(part: string): Explained {
    const known = PARTS[part] ?? { title: t.app.errorIn(part), text: t.app.theAppKeepsRunning };
    return { id: part, ...known, ...(part === 'projects' ? { fix: { kind: 'setup', label: t.app.openSetup } as const } : {}) };
}

const MOST_DETAIL = 600;

export class Problems {
    private readonly open = new Map<string, Problem>();
    private readonly onChange: (problems: Problem[]) => void;

    constructor(onChange: (problems: Problem[]) => void) {
        this.onChange = onChange;
    }

    list(): Problem[] {
        return [...this.open.values()].sort((a, b) => b.since - a.since);
    }

    /** Replaces all problems of a source; an empty list means: fine again. */
    set(source: string, found: (Explained & { detail: string })[]): void {
        const before = JSON.stringify(this.list());
        const known = new Map(this.open);
        for (const key of known.keys()) if (key.startsWith(`${source}/`)) this.open.delete(key);
        for (const problem of found) {
            const key = `${source}/${problem.id}`;
            this.open.set(key, { ...problem, detail: problem.detail.trim().slice(0, MOST_DETAIL), since: known.get(key)?.since ?? Date.now() });
        }
        if (JSON.stringify(this.list()) !== before) this.onChange(this.list());
    }

    report(part: string, error: unknown): void {
        this.set(part, [{ ...explainPart(part), detail: error instanceof Error ? error.message : String(error) }]);
    }

    clear(part: string): void {
        this.set(part, []);
    }

    command(id: string): string {
        const fix = this.list().find((problem) => problem.id === id)?.fix;
        if (fix?.kind !== 'command') throw new Error(t.app.thisProblemNoLongerExists);
        return fix.command;
    }
}
