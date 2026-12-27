import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { SetupCheck } from '../../shared/setup.ts';
import { isFields } from '../lib/fields.ts';
import { run } from '../lib/run.ts';
import { findTool } from '../lib/tools.ts';
import { platform } from '../platform/index.ts';
import { features } from '../../shared/platform.ts';
import { onDisk } from './store.ts';
import { t } from '../../texts/index.ts';

const firstLine = (text: string) => text.trim().split('\n')[0] ?? '';

function start(command: string, more: string[]): Promise<string> {
    const { file, args } = platform.programs.start(command, more);
    return run(file, args, { timeout: 10_000 });
}

const works = (command: string, args: string[]) => start(command, args).then(firstLine, () => undefined);
const succeeds = (command: string, args: string[]) => start(command, args).then(() => true, () => false);

async function checkTool({ id, title, isNeeded, why, command }: { id: string; title: string; isNeeded: boolean; why: string; command: string }): Promise<SetupCheck> {
    const path = findTool(id);
    const version = path && (await works(path, ['--version']));
    return version ? { id, title, isNeeded, state: 'ok', note: version, command: '' } : { id, title, isNeeded, state: 'missing', note: why, command };
}

/**
 * Only a clear “no” counts: older versions don't know the question, and with a key or another provider no sign-in is
 * needed. The profile of the shell may have written something before and after the answer.
 */
export function isSignedOut(output: string): boolean {
    try {
        const status: unknown = JSON.parse(/^\{[\s\S]*?^\}|^\{.*\}$/m.exec(output)?.[0] ?? '');
        return isFields(status) && status.loggedIn === false && status.apiProvider === 'firstParty';
    } catch {
        return false;
    }
}

async function checkClaude(): Promise<SetupCheck> {
    const check = await checkTool({ id: 'claude', title: 'Claude Code', isNeeded: true, why: t.app.withoutClaudeCodeNoSession, command: platform.setup.install.claude });
    const path = findTool('claude');
    if (check.state !== 'ok' || !path) return check;
    // Through the login shell like every session, a key is often only in its profile.
    const { file, args } = platform.shell.program(path, ['auth', 'status']);
    const answer = await run(file, args, { timeout: 10_000 }).catch((error: unknown) => (isFields(error) ? String(error.stdout ?? '') : ''));
    return isSignedOut(answer) ? { ...check, state: 'incomplete', note: t.app.installedButNotSigned, command: 'claude auth login' } : check;
}

/** The suggested layout for someone who starts fresh. What is already there stays as it is. */
export function makeFolders(home: string): { workspace: string; knowledge: string } {
    const workspace = onDisk(home, 'Developer') ?? join(home, 'Developer');
    const knowledge = onDisk(workspace, 'knowledge') ?? join(workspace, 'knowledge');
    for (const path of [join(workspace, 'projects'), knowledge]) mkdirSync(path, { recursive: true });
    return { workspace, knowledge };
}

async function checkGit(): Promise<SetupCheck> {
    const base = { id: 'git', title: 'Git', isNeeded: true };
    const version = (await platform.setup.hasGit()) ? await works('git', ['--version']) : undefined;
    return version ? { ...base, state: 'ok', note: version, command: '' } : { ...base, state: 'missing', note: t.app.forProjectsDiffAndWorktrees, command: platform.setup.install.git };
}

async function checkGitHub(): Promise<SetupCheck> {
    const check = await checkTool({ id: 'gh', title: 'GitHub', isNeeded: false, why: t.app.forIssuesPrsBuilds, command: platform.setup.install.github });
    const path = findTool('gh');
    if (check.state !== 'ok' || !path) return check;
    const isLoggedIn = await succeeds(path, ['auth', 'token']);
    return isLoggedIn ? check : { ...check, state: 'incomplete', note: t.app.installedButNotSigned, command: 'gh auth login --scopes project' };
}

export function checkSetup(): Promise<SetupCheck[]> {
    return Promise.all([
        checkClaude(),
        checkGit(),
        checkGitHub(),
        checkTool({ id: 'docker', title: 'Docker', isNeeded: false, why: t.app.onlyForTheDockerWidget, command: platform.setup.install.docker }),
        ...(features().simulator ? [checkTool({ id: 'axe', title: 'axe', isNeeded: false, why: t.app.onlyForUsingTheIos, command: 'brew install cameroncooke/axe/axe' })] : []),
    ]);
}
