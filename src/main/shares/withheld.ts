/** Never leave this computer and are never taken from another one, whatever is shared. */
const NEVER_FOLDERS = new Set(['.git', '.svn', '.hg', '.ssh', '.aws', '.azure', '.gcloud', '.gnupg', '.kube', '.docker', '.password-store', 'keychains', 'node_modules']);
const NEVER_FILES = [
    /^\.env/,
    /\.env$/,
    /^\.(?:npmrc|netrc|pypirc|pgpass|git-credentials|htpasswd|dockercfg|yarnrc\.yml)$/,
    /^_?netrc$/,
    /^id_(?:rsa|dsa|ecdsa|ed25519|ecdsa_sk|ed25519_sk)/,
    /\.(?:pem|p8|p12|pfx|key|keystore|jks|ppk|kdbx|mobileprovision|gpg|pgp|cer|crt|der|ovpn)$/,
    /^\.?(?:credentials?|secrets?)(?:\.(?:json|ya?ml|toml|ini|txt|properties))?$/,
    /^(?:service[-_]?account|client[-_]secret).*\.json$/,
];
const KEYS = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})/,
    /\bsk-(?:ant-|proj-|live-)?[A-Za-z0-9_-]{32,}/,
    /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
    /\bAIza[A-Za-z0-9_-]{35}\b/,
    /\bxox[abprs]-[A-Za-z0-9-]{20,}/,
    /\b(?:npm_[A-Za-z0-9]{36}|glpat-[A-Za-z0-9_-]{20}|hf_[A-Za-z0-9]{34}|ops_[A-Za-z0-9_=-]{60,}|[rs]k_live_[A-Za-z0-9]{20,})/,
    /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/,
    /\b(?:password|passwd|passwort|secret|api_?key|token)["']?\s*[:=]\s*["']?(?=[^\s"']*\d)[A-Za-z0-9+/_=-]{24,}/i,
];
/** Beyond that a file is no text anybody has written. */
const SEARCHED = 5_000_000;

/** Tells Claude Code or an editor what to do, or runs by itself. */
const STEERING_FOLDERS = new Set(['.claude', '.claude-plugin', '.cursor', '.codex', '.agents', '.github', '.githooks', '.husky', '.vscode', '.idea', 'skills', 'hooks', 'agents', 'commands', 'rules', 'plugins', 'output-styles', 'conventions', 'konventionen', 'memory', 'memories']);
const STEERING_FILES = new Set(['claude.md', 'claude.local.md', 'agents.md', 'gemini.md', 'skill.md', '.mcp.json', '.cursorrules', 'package.json', 'makefile', 'justfile', 'dockerfile', 'gemfile', 'rakefile', 'vagrantfile', 'procfile']);
const PROGRAMS = /\.(?:sh|bash|zsh|fish|command|tool|ps1|psm1|bat|cmd|com|exe|msi|dll|scr|vbs|vbe|wsf|hta|lnk|url|reg|app|pkg|dmg|scpt|applescript|workflow|terminal|webloc|py|rb|pl|js|mjs|cjs|ts|jar|desktop|plist|service|inetloc|fileloc|mobileconfig|mpkg|msc|cpl|pif|jse|mts|cts|tsx|jsx|gyp|gypi|wflow|action|osax|prefpane|vb|reg|inf|sct|chm|gadget|php|lua|r|swift|docm|xlsm|pptm)$/;
/** Only read or looked at. Everything else waits for the person, whatever has been invented to be run. */
const HARMLESS = /\.(?:md|markdown|txt|csv|tsv|pdf|png|jpe?g|gif|webp|heic|tiff?|mp3|m4a|wav|mp4|mov|docx|xlsx|pptx|odt|ods)$/;

const PRIVATE_NAMES = ['private', 'privat', 'memory', 'memories'];
const LONGEST_PATH = 1000;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/;

/** The file systems of both computers ignore capitals, so the comparison has to as well, also for letters that only look different. */
const fold = (name: string) => name.normalize('NFKC').toLowerCase();

/** The parts of a relative path, `undefined` if it could mean anything else than a plain file below its folder. */
export function partsOf(path: string): string[] | undefined {
    if (path === '' || path.length > LONGEST_PATH || /[\\:*?"<>|\p{Cc}\p{Cf}]/u.test(path)) return undefined;
    const parts = path.split('/');
    // Windows drops dots and spaces at the end, the name would then be another one.
    return parts.some((part) => part === '' || part === '.' || part === '..' || /[. ]$/.test(part) || RESERVED.test(fold(part))) ? undefined : parts;
}

export function isNever(parts: string[]): boolean {
    const names = parts.map(fold);
    const last = names.at(-1) ?? '';
    return names.some((name) => NEVER_FOLDERS.has(name)) || NEVER_FILES.some((pattern) => pattern.test(last));
}

export function hasKey(data: Buffer): boolean {
    const text = data.subarray(0, SEARCHED).toString('latin1');
    return KEYS.some((pattern) => pattern.test(text));
}

/** Best asked with the full path: a shared folder can itself be one with rules. */
export function isSteering(path: string, data?: Buffer): boolean {
    const names = path.split(/[\\/]/).map(fold);
    const last = names.at(-1) ?? '';
    return names.some((name) => STEERING_FOLDERS.has(name)) || STEERING_FILES.has(last) || last.startsWith('.') || names.some((name) => PROGRAMS.test(name)) || data?.subarray(0, 2).toString('latin1') === '#!';
}

export const isHarmless = (path: string, data: Buffer) => HARMLESS.test(fold(path)) && !isSteering(path, data);

/** Names of folders that need a tick of their own. `more`: what the person hides in their notes. */
export const privateNames = (more: string[]) => new Set([...PRIVATE_NAMES, ...more].map(fold));

/** The topmost private folder on the way to this path, relative. */
export function privatePart(parts: string[], names: Set<string>): string | undefined {
    const at = parts.findIndex((part) => names.has(fold(part)));
    return at < 0 ? undefined : parts.slice(0, at + 1).join('/');
}

export function isExcluded(parts: string[], excludes: string[]): boolean {
    const wanted = new Set(excludes.map(fold));
    return parts.some((part, index) => wanted.has(fold(part)) || wanted.has(fold(parts.slice(0, index + 1).join('/'))));
}
