/* Stands in for Claude Code in the made-up data: reports as a running session, shows the conversation and answers some sentences. */
const { spawn } = require('node:child_process');
const { appendFileSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

const args = process.argv.slice(2);
const home = process.env.HOME;
const id = args[args.findIndex((entry) => entry === '--resume' || entry === '--session-id') + 1];
const { sessions, plays } = JSON.parse(readFileSync(join(home, 'demo.json'), 'utf8'));
const known = sessions[id] ?? { status: 'idle', text: '\x1b[90mSample session\x1b[0m' };
const report = join(home, '.claude/sessions', `${process.pid}.json`);
const transcript = join(home, '.claude/projects/-demo', `${id}.jsonl`);
const PROMPT = '\x1b[36m>\x1b[0m ';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const say = (status) => writeFileSync(report, JSON.stringify({ pid: process.pid, sessionId: id, status, name: '', cwd: process.cwd() }));

let shown = known.text;
let typed = '';
let isPlaying = false;

function wrap(line, width) {
    const lines = [''];
    for (const word of line.split(' ')) {
        const next = lines.at(-1) === '' ? word : `${lines.at(-1)} ${word}`;
        if (next.replace(/\x1b\[[0-9]+m/g, '').length > width) lines.push(word);
        else lines[lines.length - 1] = next;
    }
    return lines;
}

const draw = () => {
    const lines = shown.split('\n').flatMap((line) => wrap(line, (process.stdout.columns ?? 100) - 2));
    process.stdout.write(`\x1b[2J\x1b[3J\x1b[H${lines.join('\r\n')}${isPlaying ? '' : `\r\n\r\n${PROMPT}${typed.replaceAll('\n', '\r\n')}`}`);
};

function note(name, input) {
    const at = new Date().toISOString();
    const key = `play-${Date.now()}`;
    const line = (type, content) => JSON.stringify({ type, timestamp: at, cwd: process.cwd(), uuid: `${key}-${type}`, message: { role: type, content } });
    appendFileSync(transcript, `${line('assistant', [{ type: 'tool_use', id: key, name, input }])}\n${line('user', [{ type: 'tool_result', tool_use_id: key, content: 'ok' }])}\n`);
}

/** `wait` in milliseconds, then `say` word by word, or `tool` with the files it writes. */
async function play({ title, steps }) {
    isPlaying = true;
    if (title) appendFileSync(transcript, `${JSON.stringify({ type: 'ai-title', aiTitle: title })}\n`);
    say('busy');
    shown += `\n\n${PROMPT}\x1b[1m${typed.trim()}\x1b[0m`;
    typed = '';
    draw();
    for (const { wait = 0, text, tool, input = {}, write = {} } of steps) {
        await sleep(wait);
        if (tool) {
            shown += `\n\n\x1b[90m${tool}  ${input.description ?? input.file_path?.split('/main/').at(-1) ?? ''}\x1b[0m`;
            for (const [name, content] of Object.entries(write)) {
                const path = resolve(name);
                mkdirSync(dirname(path), { recursive: true });
                writeFileSync(path, content);
            }
            note(tool, input.file_path ? { ...input, file_path: resolve(input.file_path) } : input);
        }
        if (text) {
            shown += '\n\n';
            for (const word of text.split(/(?<= )/)) {
                shown += word;
                draw();
                await sleep(38);
            }
        }
        draw();
    }
    isPlaying = false;
    say('idle');
    draw();
}

say(known.status);
const children = known.commands?.map((command) => spawn('/bin/zsh', ['-c', `source /demo/shell-snapshots/a.sh 2>/dev/null || true && eval '${command}' < /dev/null`], { stdio: 'ignore' })) ?? [];
const end = () => {
    for (const child of children) child.kill();
    rmSync(report, { force: true });
    process.exit(0);
};
process.on('SIGTERM', end).on('SIGHUP', end);
process.stdin.setRawMode?.(true);
process.stdin.on('data', (data) => {
    const text = String(data).replace(/\x1b\[20[01]~/g, '');
    if (isPlaying) return;
    const found = text.endsWith('\r') && plays.find(({ when }) => (typed + text).includes(when));
    if (found) return void play(found);
    typed += text.replaceAll('\r', '[Enter]');
    process.stdout.write(text.replaceAll('\r', '[Enter]').replaceAll('\n', '\r\n'));
});
draw();
process.stdout.on('resize', draw);
