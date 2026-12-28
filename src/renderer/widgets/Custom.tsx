import { useMemo } from 'react';
import { readBlocks, type Block, type BlockResult, type CommandRun } from '../../shared/widgets.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { duration } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { useEntry, useRefresh } from './entry.ts';
import { titleOf } from './kinds.ts';
import { rememberValue, sparkline } from './value-history.ts';
import { TextBlock } from './TextBlock.tsx';
import { Quiet, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { fullAddress } from '../../shared/address.ts';
import { t } from '../../texts/index.ts';
import { decimal } from '../../shared/words.ts';

const shown = (value: string | number | undefined) => (typeof value === 'number' ? decimal(value, 2) : (value ?? ''));

function ValueBlock({ name, block, result }: { name: string; block: Extract<Block, { type: 'value' }>; result: BlockResult | undefined }) {
    const number = Number(result?.value);
    const points = useMemo(() => (result && result.value !== '' && Number.isFinite(number) ? rememberValue(`${name}/${block.id}`, number) : []), [result, name, block.id, number]);
    return (
        <div className="block-value">
            <span>{block.label}</span>
            <strong>
                {result ? `${shown(result.value)} ${block.unit}` : <i className="loading-word" />}
            </strong>
            {points.length > 2 && (
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={t.widgets.history}>
                    <polyline points={sparkline(points)} />
                </svg>
            )}
        </div>
    );
}

function CommandBlock({ widgetId, block, run }: { widgetId: string; block: Extract<Block, { type: 'command' }>; run: CommandRun | undefined }) {
    const isRunning = run?.state === 'running';
    return (
        <details className="block-command" data-state={run?.state}>
            <summary>
                <i className="dot" />
                <b>{block.label || block.command || t.widgets.command}</b>
                <small>{!run ? '' : isRunning ? t.widgets.running2 : `${run.state === 'ok' ? 'geklappt' : run.state === 'stopped' ? t.widgets.stopped : t.widgets.failed}, ${duration(run.endedAt - run.startedAt) || t.widgets.atOnce}`}</small>
                <Button icon={isRunning ? 'stop' : 'play'}
                    variant="more"
                    onClick={(event) => {
                        event.preventDefault();
                        void attempt(() => api.request(isRunning ? 'stopCommand' : 'runCommand', widgetId, block.id));
                    }}
                >
                    {isRunning ? t.widgets.stop : t.widgets.run}
                </Button>
            </summary>
            <pre>{run?.output || block.command}</pre>
        </details>
    );
}

export function CustomWidget() {
    const entry = useEntry();
    const commands = useStore((state) => state.data.commands);
    const blocks = useMemo(() => readBlocks(entry.config.blocks), [entry.config.blocks]);
    const hasData = blocks.some(({ type }) => type === 'value' || type === 'bar' || type === 'list');
    const { data, error, isLoading } = useRefresh(() => (hasData ? api.request('blocks', entry.id) : Promise.resolve([])), 60_000, `${entry.id}${JSON.stringify(blocks)}`);
    const resultOf = (id: string) => data?.find((result) => result.id === id);
    const first = blocks.find(({ type }) => type === 'value' || type === 'bar');
    const failed = blocks.some((block) => commands.some((run) => run.key === `${entry.id}/${block.id}` && run.state === 'failed'));
    return (
        <Widget isLoading={isLoading} title={titleOf(entry)} fact={first ? shown(resultOf(first.id)?.value) : failed ? t.widgets.failed : ''} isAlert={failed}>
            {blocks.length === 0 && <Quiet>{t.widgets.stillEmptyBlocksAreAdded}</Quiet>}
            {error && <Quiet>{error}</Quiet>}
            <div className="blocks">
                {blocks.map((block) => {
                    const result = resultOf(block.id);
                    if (result?.error)
                        return (
                            <Quiet key={block.id}>
                                {block.label}: {result.error}
                            </Quiet>
                        );
                    if (block.type === 'text') return <TextBlock key={block.id} block={block} />;
                    if (block.type === 'link')
                        return (
                            <Button key={block.id} onClick={() => openUrl(fullAddress(block.url))}>
                                {block.label || block.url}
                            </Button>
                        );
                    if (block.type === 'command') return <CommandBlock key={block.id} widgetId={entry.id} block={block} run={commands.find((run) => run.key === `${entry.id}/${block.id}`)} />;
                    if (block.type === 'value') return <ValueBlock key={block.id} name={entry.id} block={block} result={result} />;
                    if (block.type === 'bar') {
                        const share = (Number(result?.value) / block.most) * 100;
                        return (
                            <div key={block.id} className="usage-row">
                                <span>{block.label}</span>
                                <small>
                                    {shown(result?.value)} {t.widgets.of} {shown(block.most)}
                                </small>
                                <i className="track">
                                    <i style={{ transform: `scaleX(${(Number.isFinite(share) ? Math.max(0, Math.min(100, share)) : 0) / 100})` }} />
                                </i>
                            </div>
                        );
                    }
                    return (
                        <section key={block.id}>
                            <h3 className="widget-part">{block.label}</h3>
                            <ul className="block-list">
                                {result?.rows?.map((row, index) => (
                                    <li key={index}>{row}</li>
                                ))}
                            </ul>
                            {result?.rows?.length === 0 && <Quiet>{t.widgets.theListIsEmpty}</Quiet>}
                        </section>
                    );
                })}
            </div>
        </Widget>
    );
}
