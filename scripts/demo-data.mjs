/* Builds a made-up home folder for the README pictures: projects, sessions, GitHub and notes. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const DAY = 86_400_000;
const HOUR = 3600_000;
const now = Date.now();

function put(path, text, mode = 0o644) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode });
}

const COMMITS = {
    'coffee-shop': ['feat: product page', 'feat: cart', 'feat: checkout with address', 'fix: cart keeps items after reload', 'feat: payment by card', 'feat: order confirmation by mail', 'fix: total with two taxes', 'feat: search in the shop', 'perf: smaller product pictures', 'feat: opening hours in the footer', 'fix: address without house number', 'refactor: prices in cents', 'test: cart with several items'],
    'delivery-app': ['feat: list of orders', 'feat: map with stops', 'feat: route between stops', 'fix: map jumps when zooming', 'feat: photo on delivery', 'fix: order twice in the list', 'feat: notification channel'],
    website: ['feat: home page', 'feat: about us', 'feat: directions', 'fix: menu on phones'],
    recipes: ['feat: recipes with pictures', 'feat: portions', 'feat: shopping list'],
    'weather-station': ['feat: read the sensor', 'feat: chart of the day', 'fix: gaps in the chart'],
};

const PROJECTS = [
    { group: 'studio', name: 'coffee-shop', days: [26, 24, 21, 20, 17, 13, 12, 9, 6, 5, 3, 2, 1], ahead: 3 },
    { group: 'studio', name: 'delivery-app', days: [22, 19, 15, 11, 8, 4, 2], ahead: 1 },
    { group: 'studio', name: 'website', days: [18, 10, 7, 1], ahead: 0 },
    { group: 'personal', name: 'recipes', days: [25, 14, 6], ahead: 0 },
    { group: 'personal', name: 'weather-station', days: [23, 16, 12], ahead: 2 },
];

const CART = `import { useMemo } from 'react';
import type { CartItem } from './types';

export function Cart({ items }: { items: CartItem[] }) {
    const total = useMemo(() => items.reduce((sum, item) => sum + item.price * item.amount, 0), [items]);
    if (items.length === 0) return <p>Your cart is empty.</p>;
    return (
        <section>
            <h2>Cart</h2>
            {items.map((item) => (
                <CartRow key={item.id} item={item} />
            ))}
            <strong>€{total}</strong>
        </section>
    );
}
`;
const NEW_CART = CART.replace("import type { CartItem } from './types';", "import { formatPrice } from '../lib/price';\nimport type { CartItem } from './types';")
    .replace('<strong>€{total}</strong>', '<strong>{formatPrice(total)}</strong>\n            <p>Free shipping from €39.</p>');

function buildProject(root, { group, name, days, ahead }) {
    const folder = join(root, group, name, 'main');
    const git = (args, at = now) => execFileSync('git', args, { cwd: folder, stdio: 'ignore', env: { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Kim', GIT_AUTHOR_EMAIL: 'kim@example.com', GIT_COMMITTER_NAME: 'Kim', GIT_COMMITTER_EMAIL: 'kim@example.com', GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } });
    put(join(folder, 'README.md'), `# ${name}\n`);
    put(join(folder, 'src/cart/Cart.tsx'), CART);
    put(join(folder, '.gitignore'), 'node_modules/\n');
    // So that the size on disk is not zero.
    put(join(folder, 'node_modules/packages.bin'), Buffer.alloc(38_000_000, 1));
    git(['init', '-b', 'main']);
    git(['remote', 'add', 'origin', `https://github.com/example/${name}.git`]);
    days.forEach((ago, index) => {
        if (index === days.length - ahead) git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
        put(join(folder, 'src/version.ts'), `export const VERSION = ${index};\n`);
        git(['add', '-A']);
        git(['commit', '-m', COMMITS[name][index]], now - ago * DAY);
    });
    if (ahead === 0) git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    git(['config', 'branch.main.remote', 'origin']);
    git(['config', 'branch.main.merge', 'refs/heads/main']);
    if (name === 'coffee-shop') {
        git(['branch', 'old-checkout', 'HEAD~4']);
        const place = join(folder, '../worktrees');
        git(['worktree', 'add', '-b', 'issue/42-vouchers', join(place, '42-vouchers'), 'refs/remotes/origin/main']);
        put(join(place, '42-vouchers/src/cart/Voucher.tsx'), 'export const Voucher = () => null;\n');
        git(['worktree', 'add', '-b', 'issue/36-font', join(place, '36-font'), 'refs/remotes/origin/main']);
        put(join(place, '42-vouchers/node_modules/packages.bin'), Buffer.alloc(31_000_000, 1));
        put(join(place, '36-font/node_modules/packages.bin'), Buffer.alloc(29_000_000, 1));
    }
    return folder;
}

const PROMPT = `Project delivery-app: The shop now calculates prices in cents and formats them with formatPrice from src/lib/price.ts.

Task: Switch the app to the same calculation.
1. Treat all prices from the API as cents
2. Only display them through formatPrice
3. Adopt the free shipping threshold of €39

Then run the tests and briefly report what has changed.`;

const inBackground = (id) => `Command running in background with ID: ${id}. Output is being written to: /private/tmp/claude-501/-demo/tasks/${id}.output. You will be notified.`;

const SESSIONS = [
    {
        id: '11111111-1111-4111-8111-111111111111',
        waits: [
            { id: 'bdemo1', tool: 'Bash', input: { command: 'sleep 902', description: 'Test run of the cart', run_in_background: true }, answer: inBackground('bdemo1'), minutes: 11 },
            { id: 'bdemo3', tool: 'Bash', input: { command: 'pnpm build', description: 'Build of the app', run_in_background: true }, answer: inBackground('bdemo3'), minutes: 9, end: { status: 'failed', minutes: 3 } },
            { id: 'wdemo4', tool: 'ScheduleWakeup', input: { delaySeconds: 1200, reason: 'Checks whether the deploy is through' }, answer: 'Next wakeup scheduled for 12:00:00 (in 1200s).', minutes: 2 },
        ],
        project: 'coffee-shop', title: 'Cart with free shipping', status: 'idle', context: 38, cost: 2.4, weight: 90_000,
        talk: [
            ['user', 'The cart should format prices properly and show when shipping is free.'],
            ['tool', 'Read', { file_path: 'src/cart/Cart.tsx' }],
            ['tool', 'Edit', { file_path: 'src/cart/Cart.tsx' }],
            ['tool', 'Write', { file_path: 'src/lib/price.ts' }],
            ['tool', 'Bash', { command: 'pnpm test cart', description: 'Tests of the cart' }],
            ['claude', `The cart is done. Prices now go through \`formatPrice\`, and below it says that shipping is free from €39.\n\n- 12 tests pass\n- Nothing pushed\n\nThe app still calculates differently. This prompt switches it over:\n\n\`\`\`text\n${PROMPT}\n\`\`\``],
        ],
    },
    { id: '22222222-2222-4222-8222-222222222222', waits: [{ id: 'bdemo2', tool: 'Monitor', input: { command: 'sleep 901', description: 'Checks on PR #18' }, answer: 'Monitor started (task bdemo2, expires in 30m unless the source ends first).', minutes: 4, end: { event: '3 of 5 checks passed', minutes: 1 } }], project: 'delivery-app', title: 'Push for new orders', status: 'busy', context: 61, cost: 4.1, weight: 140_000, talk: [['user', 'Send a notification as soon as an order comes in.'], ['claude', 'I am building the channel and checking it in the simulator.'], ['tool', 'Edit', { file_path: 'src/push/channel.ts' }], ['open', 'Bash', { command: 'pnpm test push', description: 'Tests of the notifications' }]] },
    { id: '33333333-3333-4333-8333-333333333333', project: 'website', title: 'Home page in two languages', status: 'idle', context: 22, cost: 0.9, weight: 30_000, talk: [['user', 'The home page should also be available in Spanish.'], ['open', 'AskUserQuestion', { questions: [{ question: 'Should the language be in the address (/es) or just a switch?', header: 'Language', options: [] }] }]] },
    { id: '44444444-4444-4444-8444-444444444444', project: 'recipes', title: 'Shopping list from recipes', status: '', context: 0, cost: 0.6, weight: 20_000, talk: [['user', 'Turn three recipes into one shopping list.'], ['claude', 'The same ingredients are now added up.']] },
];

const MINUTE = 60_000;

/** Something Claude is waiting for, on request already finished. `minutes` are always before now. */
function waitLines({ id, tool, input, answer, minutes, end }) {
    const at = (before) => new Date(now - before * MINUTE).toISOString();
    const say = (type, content) => JSON.stringify({ type, timestamp: at(minutes), message: { role: type, content } });
    const note = end && `<task-notification>\n<task-id>${id}</task-id>\n${end.status ? `<status>${end.status}</status>\n` : ''}<event>${end.event ?? ''}</event>\n</task-notification>`;
    return [
        say('assistant', [{ type: 'tool_use', id: `wait-${id}`, name: tool, input }]),
        say('user', [{ type: 'tool_result', tool_use_id: `wait-${id}`, content: answer }]),
        ...(note ? [JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp: at(end.minutes), content: note })] : []),
    ];
}

function transcript(session, folder, workspace) {
    let at = now - 2 * HOUR;
    const line = (type, content, more = {}) => JSON.stringify({ type, timestamp: new Date((at += 60_000)).toISOString(), cwd: workspace, uuid: `${session.id}-${at}`, message: { role: type, content, ...more } });
    const inside = (input) => (input.file_path ? { ...input, file_path: join(folder, input.file_path) } : input);
    const lines = [JSON.stringify({ type: 'ai-title', aiTitle: session.title })];
    session.talk.forEach(([kind, first, input], index) => {
        const id = `t${index}`;
        if (kind === 'user') lines.push(line('user', [{ type: 'text', text: first }]));
        if (kind === 'claude') lines.push(line('assistant', [{ type: 'text', text: first }], { id: `m${index}`, model: 'claude-opus-5-6', usage: { output_tokens: session.weight } }));
        if (kind === 'tool' || kind === 'open') lines.push(line('assistant', [{ type: 'tool_use', id, name: first, input: inside(input) }]));
        if (kind === 'tool') lines.push(line('user', [{ type: 'tool_result', tool_use_id: id, content: 'ok' }]));
    });
    for (const wait of session.waits ?? []) lines.push(...waitLines(wait));
    return `${lines.join('\n')}\n`;
}
/** Three workers of the session “Push for new orders”: one is working, one is silent, one is finished. */
const WORKERS = [
    { id: 'agent-push-server', name: 'push-server', description: 'Send a notification for new orders', finished: false, from: 14, to: 0, weight: 60_000, brief: 'Send a notification as soon as an order is saved.\n\n1. Use the channel `orders`\n2. Prevent duplicate notifications\n3. Add tests', said: 'Sending works, I am still checking duplicate orders.', step: 'Tests for duplicate orders' },
    { id: 'agent-push-app', name: 'push-app', description: 'Show the notification in the app', finished: false, from: 31, to: 17, weight: 35_000, brief: 'Show the notification in the app and open the order on tap.', said: 'The display is done, I am building the app for the simulator.', step: 'Build the app for the simulator' },
    { id: 'agent-push-texts', name: 'push-texts', description: 'Texts of the notifications', finished: true, from: 26, to: 19, weight: 12_000, brief: 'Write short texts for new, changed and cancelled orders.', said: 'Three texts are in `src/push/texts.ts`:\n\n- New order from Lena\n- Order changed\n- Order cancelled\n\nAll of them stay under 60 characters.' },
];

function workerTranscript({ id, brief, said, step, weight, from, to }, cwd) {
    const line = (minutes, type, content, more = {}) => JSON.stringify({ type, isSidechain: true, timestamp: new Date(now - minutes * MINUTE).toISOString(), cwd, uuid: `${id}-${minutes}-${type}`, message: { role: type, content, ...more } });
    const usage = { id: `${id}-1`, model: 'claude-opus-5-6', usage: { output_tokens: weight } };
    return `${[line(from, 'user', `<teammate-message teammate_id="team-lead" summary="Task">\n${brief}\n</teammate-message>`), line(to, 'assistant', [{ type: 'text', text: said }], usage), ...(step ? [line(to, 'assistant', [{ type: 'tool_use', id: `${id}-tool`, name: 'Bash', input: { command: 'pnpm test', description: step } }])] : [])].join('\n')}\n`;
}

function asText(talk) {
    const bold = (text) => text.replace(/^```.*$/gm, '').replace(/`([^`]+)`/g, '\x1b[36m$1\x1b[0m');
    return `\x1b[90mSample session\x1b[0m\n\n${talk.map(([kind, first, input]) => (kind === 'user' ? `\x1b[36m>\x1b[0m \x1b[1m${first}\x1b[0m` : kind === 'claude' ? bold(first) : `\x1b[90m${first}  ${input.description ?? input.file_path ?? input.questions?.[0]?.question ?? ''}\x1b[0m`)).join('\n\n')}`;
}

const ago = (hours) => new Date(now - hours * HOUR).toISOString();
const issue = (name, number, title, label, hours) => ({ number, title, state: 'OPEN', url: `https://github.com/example/${name}/issues/${number}`, createdAt: ago(hours + 60), updatedAt: ago(hours), author: { login: 'kim' }, comments: { totalCount: number % 4 }, labels: { nodes: label ? [{ name: label[0], color: label[1] }] : [] }, assignees: { nodes: [{ login: 'kim' }] } });
const [BUG, WISH, HIGH] = [['bug', 'd73a4a'], ['idea', 'a2eeef'], ['priority:high', 'e99695']];
const ISSUES = {
    'coffee-shop': [issue('coffee-shop', 42, 'Redeem vouchers at checkout', WISH, 5), issue('coffee-shop', 41, 'Checkout jumps on small phones', HIGH, 9), issue('coffee-shop', 38, 'Show stock on the product', WISH, 30)],
    'delivery-app': [issue('delivery-app', 17, 'Map does not load offline', BUG, 3), issue('delivery-app', 15, 'Tip when paying', WISH, 50)],
    website: [issue('website', 8, 'Opening hours on holidays', WISH, 20)],
};
const PULLS = {
    'delivery-app': [{ number: 18, title: 'Buffer orders offline', url: 'https://github.com/example/delivery-app/pull/18', createdAt: ago(20), updatedAt: ago(2), mergeable: 'MERGEABLE', additions: 214, deletions: 36, changedFiles: 9, comments: { totalCount: 2 }, labels: { nodes: [] }, isDraft: false, headRefName: 'offline', reviewDecision: 'APPROVED', author: { login: 'kim' }, reviewRequests: { nodes: [] }, reviewThreads: { nodes: [] }, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] } }],
};
const RUNS = Object.fromEntries(PROJECTS.slice(0, 3).map(({ name }, index) => [name, { workflow_runs: [{ id: index + 1, name: 'Tests', display_title: COMMITS[name].at(-1), head_branch: 'main', status: 'completed', conclusion: 'success', run_started_at: ago(index + 2), updated_at: ago(index + 1.9), html_url: `https://github.com/example/${name}/actions` }] }]));

const GH = `#!${process.execPath}
const { readFileSync, writeFileSync } = require('node:fs');
const file = process.env.HOME + '/github.json';
const data = JSON.parse(readFileSync(file, 'utf8'));
const { issues, pulls, runs } = data;
const args = process.argv.slice(2).join(' ');
const answer = () => {
    if (args.includes('--version')) return 'gh version 2 (sample)';
    if (args.startsWith('auth')) return 'ok';
    const run = /repos\\/example\\/([\\w-]+)\\/actions/.exec(args);
    if (run) return JSON.stringify(runs[run[1]] ?? { workflow_runs: [] });
    const target = /--method POST repos\\/example\\/([\\w-]+)\\/issues(?: |$)/.exec(args)?.[1];
    if (target) {
        const given = process.argv.filter((entry, index, all) => all[index - 1] === '-f').map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]);
        const list = (issues[target] ??= []);
        const now = new Date().toISOString();
        const labels = given.filter(([key]) => key === 'labels[]').map(([, name]) => ({ name, color: 'a2eeef' }));
        const number = Math.max(0, ...list.map((entry) => entry.number)) + 1;
        const { title, body } = Object.fromEntries(given);
        const url = 'https://github.com/example/' + target + '/issues/' + number;
        list.unshift({ number, title, body, state: 'OPEN', url, createdAt: now, updatedAt: now, author: { login: 'kim' }, comments: { totalCount: 0 }, labels: { nodes: labels }, assignees: { nodes: [] } });
        writeFileSync(file, JSON.stringify(data));
        return JSON.stringify({ number, title, html_url: url, created_at: now, updated_at: now, labels });
    }
    const given = Object.fromEntries(process.argv.filter((entry, index, all) => all[index - 1] === '-f' || all[index - 1] === '-F').map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]));
    const save = () => writeFileSync(file, JSON.stringify(data));
    const [, commented, at] = /--method POST repos\\/example\\/([\\w-]+)\\/issues\\/(\\d+)\\/comments/.exec(args) ?? [];
    if (commented) {
        const made = { body: given.body, created_at: new Date().toISOString(), user: { login: 'kim' } };
        (data.comments ??= []).push({ repo: commented, number: Number(at), ...made });
        save();
        return JSON.stringify(made);
    }
    const single = /^api repos\\/example\\/([\\w-]+)\\/issues\\/(\\d+)$/.exec(args);
    if (single) return JSON.stringify({ number: Number(single[2]) });
    const [, closed, which] = /--method PATCH repos\\/example\\/([\\w-]+)\\/issues\\/(\\d+)/.exec(args) ?? [];
    if (closed) {
        if (given.state === 'closed') issues[closed] = issues[closed].filter((entry) => entry.number !== Number(which));
        (data.closed ??= []).push([closed, Number(which), given.state_reason]);
        save();
        return '{}';
    }
    const options = [{ id: 'o1', name: 'Open', color: 'GRAY' }, { id: 'o2', name: 'In progress', color: 'YELLOW' }, { id: 'o3', name: 'Done', color: 'GREEN' }];
    const status = { id: 'F1', options };
    data.board ??= { I42: 'o1', I41: 'o2' };
    const cards = [['I42', 42, 'Redeem vouchers at checkout'], ['I41', 41, 'Checkout jumps on small phones']];
    if (args.includes('updateProjectV2ItemFieldValue')) {
        data.board[given.item] = given.option;
        save();
        return JSON.stringify({ data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: given.item } } } });
    }
    if (args.includes('projectItems(first')) return JSON.stringify({ data: { repository: { issueOrPullRequest: { projectItems: { nodes: cards.filter(([, number]) => number === Number(given.number)).map(([id]) => ({ id, isArchived: false, project: { id: 'P1', title: 'Shop 2027', closed: false, field: status }, fieldValueByName: { optionId: data.board[id] } })) } } } } });
    if (args.includes('items(first: 100')) return JSON.stringify({ data: { node: { field: status, items: { pageInfo: { hasNextPage: false }, nodes: cards.map(([id, number, title]) => ({ id, isArchived: false, content: { __typename: 'Issue', number, title, url: 'https://github.com/example/coffee-shop/issues/' + number, closed: false, labels: { nodes: [] }, repository: { nameWithOwner: 'example/coffee-shop' } }, fieldValues: { nodes: [{ name: options.find((entry) => entry.id === data.board[id]).name, color: 'GRAY', field: { name: 'Status' } }] } })) } } } });
    if (args.includes('node(id: $id)')) return JSON.stringify({ data: { node: { field: status } } });
    if (args.includes('issueOrPullRequest')) return JSON.stringify({ data: { repository: { issueOrPullRequest: { body: 'A **voucher** should be accepted when paying.', comments: { nodes: (data.comments ?? []).filter((entry) => entry.number === Number(given.number)).map((entry) => ({ body: entry.body, createdAt: entry.created_at, author: { login: 'kim' } })) } } } } });
    if (args.includes('labels(first: 60')) return JSON.stringify({ data: { repository: { labels: { nodes: [{ name: 'bug', color: 'd73a4a' }, { name: 'idea', color: 'a2eeef' }] } } } });
    if (args.includes('{ viewer {')) return JSON.stringify({ data: { viewer: { login: 'kim', projectsV2: { nodes: [{ id: 'P1', title: 'Shop 2027', url: 'https://github.com/users/kim/projects/1', items: { totalCount: 2 } }] }, organizations: { nodes: [] } } } });
    const repos = [...args.matchAll(/(r\\d+): repository\\(owner: "example", name: "([\\w-]+)"/g)];
    return JSON.stringify({ data: Object.fromEntries(repos.map(([, key, name]) => [key, { nameWithOwner: 'example/' + name, viewerPermission: 'ADMIN', issues: { nodes: issues[name] ?? [] }, pullRequests: { nodes: pulls[name] ?? [] }, deployments: { nodes: data.deploys?.[name] ?? [] } }])) });
};
console.log(answer());
`;

const NOTES = { 'patterns/prices-in-cents.md': '# Calculate prices in cents\n\nNever calculate with decimals, format only when displaying.', 'patterns/offline-first.md': '# Offline first\n\nSave first, then send. See [[prices-in-cents]].', 'projects/coffee-shop.md': '# Coffee shop\n\nGoal, progress and open questions.', 'how-we-work/tests.md': '# Tests\n\nEvery bug gets a test first.' };
const MAILS = ['── kim@example.com ──', '• Northside Roasters: New price list from January', '• Harbour Print: Your labels are on their way', '• Lena: Photos of the shop'];

/** The page in the preview. It loads itself again when it changes, like with a dev server. */
const shopPage = ({ voucher = '', button = '#6b3f22' } = {}) => `<!doctype html><meta charset="utf-8"><title>Cart</title><style>
*{box-sizing:border-box;margin:0}body{font:16px/1.5 -apple-system,sans-serif;background:#faf6f0;color:#2b211a}
header{display:flex;justify-content:space-between;padding:22px 32px;background:#fff;border-bottom:1px solid #eadfd2}header b{font-size:19px}nav{display:flex;gap:22px;color:#7a6757}
main{max-width:640px;margin:36px auto;padding:0 28px}h1{font-size:30px;margin-bottom:20px}
li{display:flex;align-items:center;gap:16px;padding:16px;margin-bottom:12px;background:#fff;border-radius:14px;list-style:none}li i{width:56px;height:56px;border-radius:12px}li span{flex:1}li small{display:block;color:#7a6757}ul{padding:0}
.total{display:flex;justify-content:space-between;font-size:21px;font-weight:700;margin:24px 0 6px}#shipping{display:inline-block;margin-top:26px;color:#2f7a4d}
button{width:100%;margin-top:22px;padding:15px;border:0;border-radius:14px;background:${button};color:#fff;font:600 16px -apple-system,sans-serif}
.voucher{display:flex;gap:10px;margin-top:20px}.voucher i{flex:1;padding:13px 16px;border:1px solid #d9cbb9;border-radius:12px;background:#fff;color:#9a8878;font-style:normal}.voucher b{padding:13px 20px;border-radius:12px;background:#eadfd2}
</style><header><b>Coffee shop</b><nav><span>Beans</span><span>Gear</span><span>Cart (3)</span></nav></header><main><h1>Cart</h1><ul>
<li><i style="background:#8a5a3b"></i><span>House blend<small>500 g, whole beans</small></span>€14.90</li>
<li><i style="background:#c79a6b"></i><span>Ethiopia Yirgacheffe<small>250 g, ground</small></span>€11.50</li>
<li><i style="background:#3d2a1e"></i><span>Pour-over filter<small>Size 2</small></span>€19.00</li></ul>
<div class="total"><span>Total</span><span>€45.40</span></div><p id="shipping">Free shipping from €39.</p>${voucher}<button id="checkout">Checkout</button></main><script>let known;setInterval(async()=>{const now=await(await fetch('/version')).text();if(known&&known!==now)location.reload();known=now},250)</script>`;
const VOUCHER = `import { useState } from 'react';
import { redeem } from '../lib/vouchers';

export function Voucher({ onRedeem }: { onRedeem: (cents: number) => void }) {
    const [code, setCode] = useState('');
    const [isWrong, setWrong] = useState(false);
    const send = async () => {
        const cents = await redeem(code.trim());
        setWrong(cents === 0);
        onRedeem(cents);
    };
    return (
        <form action={send}>
            <input value={code} placeholder="Voucher code" aria-invalid={isWrong} onChange={(event) => setCode(event.target.value)} />
            <button>Redeem</button>
        </form>
    );
}
`;
const CART_WITH_VOUCHER = NEW_CART.replace("import type { CartItem } from './types';", "import type { CartItem } from './types';\nimport { Voucher } from './Voucher';")
    .replace('[items]);', '[items]);\n    const [discount, setDiscount] = useState(0);')
    .replace('import { useMemo }', 'import { useMemo, useState }')
    .replace('formatPrice(total)', 'formatPrice(total - discount)')
    .replace('from €39.</p>', 'from €39.</p>\n            <Voucher onRedeem={setDiscount} />');

const TILES = `import { openStore } from '../lib/store';

const tiles = openStore('tiles');

/** From the phone if it is there, otherwise from the network. */
export async function loadTile(key: string): Promise<Blob> {
    const known = await tiles.get(key);
    if (known) return known;
    const fresh = await fetch(\`/tiles/\${key}\`).then((answer) => answer.blob());
    await tiles.set(key, fresh);
    return fresh;
}
`;

/** What the sample Claude does when a sentence contains `when`. */
function playsOf(folders, home) {
    const shop = (path) => join(folders['coffee-shop'], path);
    const page = join(home, 'shop.html');
    return [
        {
            when: 'field for vouchers',
            steps: [
                { wait: 500, tool: 'Read', input: { file_path: shop('src/cart/Cart.tsx') } },
                { wait: 400, text: 'I am building the field as a part of its own and putting it below the total.' },
                { wait: 300, tool: 'Write', input: { file_path: shop('src/cart/Voucher.tsx') }, write: { [shop('src/cart/Voucher.tsx')]: VOUCHER } },
                { wait: 2600, tool: 'Edit', input: { file_path: shop('src/cart/Cart.tsx') }, write: { [shop('src/cart/Cart.tsx')]: CART_WITH_VOUCHER, [page]: shopPage({ voucher: '<div class="voucher"><i>Voucher code</i><b>Redeem</b></div>' }) } },
                { wait: 900, tool: 'Bash', input: { command: 'pnpm test cart', description: 'Tests of the cart' } },
                { wait: 1100, text: 'The field is in the cart and takes the voucher off the total. 14 tests pass, nothing is pushed.' },
            ],
        },
        {
            when: 'Make this green',
            steps: [
                { wait: 700, tool: 'Edit', input: { file_path: shop('src/cart/Checkout.tsx') }, write: { [page]: shopPage({ button: '#2f7a4d' }) } },
                { wait: 500, text: 'The button is green now, with the same green as the line above it.' },
            ],
        },
        {
            when: 'Map does not load offline',
            title: 'Map works offline',
            steps: [
                { wait: 600, tool: 'Bash', input: { command: 'gh issue view 17', description: 'Read issue #17' } },
                { wait: 700, text: 'Without a network the tiles of the map are missing. I will keep those of the day on the phone.' },
                { wait: 400, tool: 'Write', input: { file_path: 'src/map/tiles.ts' }, write: { 'src/map/tiles.ts': TILES } },
            ],
        },
    ];
}

export function buildDemo(home, { language = 'en' } = {}) {
    const workspace = join(home, 'Developer');
    const data = join(home, 'data');
    const folders = Object.fromEntries(PROJECTS.map((project) => [project.name, buildProject(join(workspace, 'projects'), project)]));
    put(join(folders['coffee-shop'], 'src/cart/Cart.tsx'), NEW_CART);
    put(join(folders['coffee-shop'], 'src/lib/price.ts'), "const EURO = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });\n\nexport const formatPrice = (cents: number) => EURO.format(cents / 100);\n");
    put(join(folders['delivery-app'], 'src/push/channel.ts'), "export const CHANNEL = 'orders';\n");
    mkdirSync(join(home, '.claude/sessions'), { recursive: true });
    for (const session of SESSIONS) {
        put(join(home, '.claude/projects/-demo', `${session.id}.jsonl`), transcript(session, folders[session.project], workspace));
        const limits = { five_hour: { used_percentage: 34, resets_at: Math.round((now + 2.4 * HOUR) / 1000) }, seven_day: { used_percentage: 21, resets_at: Math.round((now + 4.2 * DAY) / 1000) } };
        put(join(data, 'status', `${session.id}.json`), JSON.stringify({ session_id: session.id, model: { display_name: 'Opus 5.6' }, effort: { level: 'medium' }, context_window: { used_percentage: session.context, total_input_tokens: session.context * 10_000, context_window_size: 1_000_000 }, cost: { total_cost_usd: session.cost, total_duration_ms: 42 * 60_000, total_lines_added: 86, total_lines_removed: 12 }, rate_limits: limits, prompt_cache: { warm: true, expires_at: Math.round((now + 0.8 * HOUR) / 1000), ttl: '1h' } }));
    }
    for (const worker of WORKERS) {
        const file = join(home, '.claude/projects/-demo', SESSIONS[1].id, 'subagents', worker.id);
        put(`${file}.jsonl`, workerTranscript(worker, folders['delivery-app']));
        put(`${file}.meta.json`, JSON.stringify({ name: worker.name, description: worker.description, requestShape: 'background', finished: worker.finished }));
    }
    put(join(home, 'demo.json'), JSON.stringify({ plays: playsOf(folders, home), sessions: Object.fromEntries(SESSIONS.map(({ id, status, talk, waits = [] }) => [id, { status: status || 'idle', text: asText(talk), commands: waits.filter(({ tool, end }) => tool !== 'ScheduleWakeup' && !end?.status).map(({ input }) => input.command) }])) }));
    put(join(home, 'github.json'), JSON.stringify({ issues: ISSUES, pulls: PULLS, runs: RUNS }));
    put(join(home, 'bin/claude'), `#!${process.execPath}\n${readFileSync(join(import.meta.dirname, 'demo-claude.cjs'), 'utf8')}`, 0o755);
    put(join(home, 'shop.html'), shopPage());
    put(join(home, 'bin/gh'), GH, 0o755);
    put(join(home, 'mails.txt'), MAILS.join('\n'));
    put(join(home, '.zshrc'), 'export PATH="$HOME/bin:$PATH"\n');
    for (const [name, text] of Object.entries(NOTES)) put(join(workspace, 'knowledge', name), text);
    const widget = (kind, title = '', config = {}) => ({ id: kind, kind, title, config });
    put(join(data, 'settings.json'), JSON.stringify({ workspace, projectRoots: [workspace], knowledgeRoots: [join(workspace, 'knowledge')], language, ownerName: 'Kim', sound: false, masterAutostart: false, masterRemote: false, mailCommand: 'cat "$HOME/mails.txt"', panels: { steps: false, diff: true, preview: false }, widgets: [widget('clock'), widget('builds'), widget('usage'), widget('today'), widget('unsaved'), widget('timer', '', { focus: 25, pause: 5 }), widget('countdown', 'Opening', { date: new Date(now + 40 * DAY).toISOString().slice(0, 10) }), widget('music')] }));
    const shop = { id: 'approval-1', project: folders['coffee-shop'], title: 'Cart with free shipping', changes: 'Prices are formatted consistently, below them it says when shipping is free.', check: 'Open the cart: “Free shipping from €39” is at the bottom.', issue: { repo: 'example/coffee-shop', number: 42 }, terminalId: SESSIONS[0].id, sessionId: SESSIONS[0].id, createdAt: now - HOUR, state: 'open' };
    const page = { ...shop, id: 'approval-2', project: folders.website, title: 'Home page in Spanish', changes: 'You switch the language at the top right.', check: 'Click “ES”, all texts are in Spanish.', issue: undefined, terminalId: SESSIONS[2].id, sessionId: SESSIONS[2].id, state: 'returned', feedback: 'The opening hours are still in English.' };
    put(join(data, 'approvals.json'), JSON.stringify([shop, page]));
    const open = SESSIONS.filter(({ status }) => status);
    put(join(data, 'terminals.json'), JSON.stringify(open.map(({ id, project, title }) => ({ id, kind: 'claude', cwd: workspace, project: folders[project], title, sessionId: id }))));
    return { open: open.map(({ id }) => id) };
}
