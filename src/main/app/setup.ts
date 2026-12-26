import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { SetupCheck } from '../../shared/setup.ts';
import { isFields } from '../lib/fields.ts';
import { run } from '../lib/run.ts';
import { findTool, loginShell } from '../lib/tools.ts';
import { onDisk } from './store.ts';
import { t } from '../../texts/index.ts';

const firstLine = (text: string) => text.trim().split('\n')[0] ?? '';

let ownFirstName: string | undefined;

export function firstNameOfUser(): string {
    if (ownFirstName !== undefined) return ownFirstName;
    try {
        ownFirstName = execFileSync('/usr/bin/id', ['-F'], { timeout: 2000 }).toString().trim().split(/\s+/)[0] ?? '';
    } catch {
        ownFirstName = '';
    }
    return ownFirstName;
}

const works = (command: string, args: string[]) => run(command, args, { timeout: 10_000 }).then(firstLine, () => undefined);
const succeeds = (command: string, args: string[]) => run(command, args, { timeout: 10_000 }).then(() => true, () => false);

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
    const check = await checkTool({ id: 'claude', title: 'Claude Code', isNeeded: true, why: t.app.withoutClaudeCodeNoSession, command: 'curl -fsSL https://claude.ai/install.sh | bash' });
    const path = findTool('claude');
    if (check.state !== 'ok' || !path) return check;
    // Through the login shell like every session, a key is often only in its profile.
    const answer = await run(loginShell(), ['-lic', 'exec "$1" auth status', 'claude', path], { timeout: 10_000 }).catch((error: unknown) => (isFields(error) ? String(error.stdout ?? '') : ''));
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
    const hasTools = (await works('/usr/bin/xcode-select', ['-p'])) !== undefined;
    const version = hasTools ? await works('git', ['--version']) : undefined;
    return version ? { ...base, state: 'ok', note: version, command: '' } : { ...base, state: 'missing', note: t.app.forProjectsDiffAndWorktrees, command: 'xcode-select --install' };
}

async function checkGitHub(): Promise<SetupCheck> {
    const check = await checkTool({ id: 'gh', title: 'GitHub', isNeeded: false, why: t.app.forIssuesPrsBuilds, command: 'brew install gh && gh auth login' });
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
        checkTool({ id: 'docker', title: 'Docker', isNeeded: false, why: t.app.onlyForTheDockerWidget, command: 'brew install --cask docker' }),
        checkTool({ id: 'axe', title: 'axe', isNeeded: false, why: t.app.onlyForUsingTheIos, command: 'brew install cameroncooke/axe/axe' }),
    ]);
}
