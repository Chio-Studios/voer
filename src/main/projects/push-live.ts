import type { PushBranch, PushRule } from '../../shared/push.ts';
import { run } from '../lib/run.ts';
import { t } from '../../texts/index.ts';

const DELIVERS = /\b(deploy\w*|publish\w*|rsync|scp|ssh|northflank|coolify|easypanel|vercel|netlify|flyctl|scalingo|heroku|wrangler|kubectl|helm|upload-pages-artifact|build-push-action|testflight|eas)\b|^\s*environment:/im;
const HOSTING = /(^|\/)(dockerfile|northflank\.(json|ya?ml)|vercel\.json|netlify\.toml|procfile|fly\.toml|scalingo\.json|app\.json\.heroku|render\.ya?ml|wrangler\.(toml|jsonc?)|captain-definition|nixpacks\.toml|railway\.(json|toml))$/i;

const withoutComments = (text: string) => text.replace(/^\s*#.*$/gm, '').replace(/\s#\s.*$/gm, '');
const unquoted = (text: string) => text.trim().replace(/^(['"])(.*)\1$/, '$2');

/** The indented part below a key, `undefined` if it does not exist. */
function blockOf(text: string, key: string): { inline: string; body: string } | undefined {
    const lines = text.split('\n');
    const pattern = new RegExp(`^(\\s*)['"]?${key}['"]?\\s*:\\s*(.*)$`);
    const start = lines.findIndex((line) => pattern.test(line));
    const [, indent = '', inline = ''] = pattern.exec(lines[start] ?? '') ?? [];
    if (start < 0) return undefined;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => line.trim() !== '' && (/^\s*/.exec(line)?.[0].length ?? 0) <= indent.length && !(line.trim().startsWith('- ') && (/^\s*/.exec(line)?.[0].length ?? 0) === indent.length));
    return { inline: inline.trim(), body: rest.slice(0, end < 0 ? undefined : end).join('\n') };
}

function listOf(block: { inline: string; body: string }): string[] {
    if (block.inline) return block.inline.replace(/^\[|\]$/g, '').split(',').map(unquoted).filter(Boolean);
    return block.body.split('\n').flatMap((line) => /^\s*-\s+(.+)$/.exec(line)?.[1] ?? []).map(unquoted);
}

/** Patterns as on GitHub: `*` without slashes, `**` with them. */
function matches(pattern: string, branch: string): boolean {
    const source = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*|\*|\?/g, (sign) => (sign === '**' ? '.*' : sign === '*' ? '[^/]*' : '.'));
    return new RegExp(`^${source}$`).test(branch);
}

/** Does this workflow start when the branch is pushed? When in doubt, yes. */
export function runsOnPush(workflow: string, branch: string): boolean {
    const on = blockOf(withoutComments(workflow), 'on');
    if (!on) return false;
    if (on.inline) return /\bpush\b/.test(on.inline);
    if (/^\s*-\s*push\s*$/m.test(on.body)) return true;
    const push = blockOf(on.body, 'push');
    if (!push) return false;
    const [branches, ignored, tags] = ['branches', 'branches-ignore', 'tags'].map((key) => blockOf(push.body, key));
    if (branches) return listOf(branches).reduce((isIn, pattern) => (pattern.startsWith('!') ? isIn && !matches(pattern.slice(1), branch) : isIn || matches(pattern, branch)), false);
    if (ignored) return !listOf(ignored).some((pattern) => matches(pattern, branch));
    return !tags;
}

export const delivers = (workflow: string) => DELIVERS.test(withoutComments(workflow));

/** What GitHub would see after the push, so it is read from the branch and not from disk. */
export async function readLive(repo: string, head: string, branch: string, rule: PushRule | undefined): Promise<Pick<PushBranch, 'live' | 'liveSign'>> {
    if (rule === 'live') return { live: 'yes', liveSign: t.git.setThisWayByYou };
    if (rule === 'safe') return { live: 'no', liveSign: '' };
    const files = (await run('git', ['ls-tree', '-r', '-z', '--name-only', head], { cwd: repo })).split('\0');
    for (const file of files.filter((name) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(name))) {
        const text = await run('git', ['show', `${head}:${file}`], { cwd: repo });
        // A reused workflow can deploy without it being stated here; that is why the file name counts too.
        if (runsOnPush(text, branch) && delivers(`${text}\n${file.split('/').at(-1)}`)) return { live: 'yes', liveSign: file.split('/').at(-1) ?? file };
    }
    const hosting = files.find((name) => HOSTING.test(name));
    return hosting ? { live: 'maybe', liveSign: hosting.split('/').at(-1) ?? hosting } : { live: 'no', liveSign: '' };
}
