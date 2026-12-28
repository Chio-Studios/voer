import { useEffect, useState } from 'react';
import type { Device } from '../../shared/devices.ts';
import { RULES, type Offer, type TransferPlan, type TransferResult, type TransferWish } from '../../shared/shares.ts';
import { attempt } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { CheckInput } from '../ui/CheckInput.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Field } from '../ui/Field.tsx';
import { Select } from '../ui/Select.tsx';
import { Quiet } from '../widgets/Widget.tsx';
import { WithheldList } from './WithheldList.tsx';
import { t } from '../../texts/index.ts';

type Direction = TransferWish['direction'];

function PlanList({ plan, chosen, onChoose }: { plan: TransferPlan; chosen: Set<string>; onChoose: (next: Set<string>) => void }) {
    const open = plan.files.filter(({ state }) => state !== 'same');
    const same = plan.files.length - open.length;
    // What steers Claude is chosen one by one.
    const easy = open.filter(({ isSteering }) => !isSteering);
    const allLabel = t.shares.chooseAll(easy.length, open.length - easy.length);
    const chooseAll = (isOn: boolean) => {
        const single = open.filter(({ path, isSteering }) => isSteering && chosen.has(path));
        onChoose(new Set([...(isOn ? easy : []), ...single].map(({ path }) => path)));
    };
    const toggle = (path: string, isOn: boolean) => {
        const next = new Set(chosen);
        if (isOn) next.add(path);
        else next.delete(path);
        onChoose(next);
    };
    return (
        <>
            {open.length === 0 && <Quiet>{t.shares.nothingToDo}</Quiet>}
            {open.length > 0 && (
                <ul className="plan-rows">
                    {easy.length > 1 && (
                        <li>
                            <label>
                                <CheckInput aria-label={allLabel} isOn={easy.every(({ path }) => chosen.has(path))} isPartly={easy.some(({ path }) => chosen.has(path))} onChange={chooseAll} />
                                <span>{allLabel}</span>
                            </label>
                        </li>
                    )}
                    {open.map(({ path, state, isSteering }) => (
                        <li key={path}>
                            <label>
                                <CheckInput aria-label={path} isOn={chosen.has(path)} onChange={(isOn) => toggle(path, isOn)} />
                                <code>{path}</code>
                            </label>
                            {isSteering && <em className="steers">{t.shares.steering}</em>}
                            <em data-state={state}>{t.shares.states[state]}</em>
                        </li>
                    ))}
                </ul>
            )}
            {same > 0 && <p className="hint">{`${t.shares.fileCount(same)} ${t.shares.states.same}`}</p>}
            <WithheldList files={plan.withheld} />
        </>
    );
}

function useOffer(device: Device | undefined): { offer?: Offer; error: string } {
    const [offer, setOffer] = useState<Offer>();
    const [error, setError] = useState('');
    useEffect(() => {
        setOffer(undefined);
        setError('');
        if (!device) return;
        let isCurrent = true;
        api.request('sharesOn', device.id).then(
            (next) => isCurrent && setOffer(next),
            (reason: unknown) => isCurrent && setError(errorText(reason)),
        );
        return () => {
            isCurrent = false;
        };
    }, [device?.id]);
    return { ...(offer ? { offer } : {}), error };
}

/** First compare, then choose, then transfer. What comes here is decided in the tray, with the difference in view. */
export function TransferTab({ devices, own, onFetched }: { devices: Device[]; own: string; onFetched: () => void }) {
    const home = useStore((state) => state.data.home);
    const knowledge = useStore((state) => state.data.settings.knowledgeRoots[0] ?? '');
    const [direction, setDirection] = useState<Direction>('out');
    const [deviceId, setDeviceId] = useState(devices[0]?.id ?? '');
    const [here, setHere] = useState(knowledge);
    const [folder, setFolder] = useState('');
    const [plan, setPlan] = useState<TransferPlan>();
    const [chosen, setChosen] = useState(new Set<string>());
    const [busy, setBusy] = useState<'compare' | 'transfer'>();
    const [result, setResult] = useState<TransferResult>();
    const device = devices.find(({ id }) => id === deviceId) ?? devices[0];
    const { offer, error } = useOffer(device);
    const isOut = direction === 'out';
    const folders = (offer?.folders ?? []).filter(({ canRead, canWrite }) => (isOut ? canWrite : canRead)).map(({ id, name }) => ({ value: id, label: name }));
    const options = [...folders, ...(!isOut && offer?.hasRules ? [{ value: RULES, label: t.shares.rules }] : [])];
    const there = options.some(({ value }) => value === folder) ? folder : (options[0]?.value ?? '');
    useEffect(() => {
        setPlan(undefined);
        setResult(undefined);
        setChosen(new Set());
    }, [direction, device?.id, here, there]);
    if (!device) return <Quiet>{t.shares.noDevice}</Quiet>;
    const wish: TransferWish = isOut ? { direction: 'out', deviceId: device.id, source: here, folder: there } : { direction: 'in', deviceId: device.id, folder: there, target: here };
    const compare = async () => {
        setBusy('compare');
        setResult(undefined);
        const next = await attempt(() => api.request('planTransfer', wish));
        setPlan(next);
        setChosen(new Set(next?.files.filter(({ state, isSteering }) => state === 'new' && !isSteering).map(({ path }) => path)));
        setBusy(undefined);
    };
    const transfer = async () => {
        setBusy('transfer');
        const done = await attempt(() => api.request('transferFiles', wish, [...chosen]));
        setBusy(undefined);
        setPlan(undefined);
        setResult(done);
        if (done && !isOut && done.waiting > 0) onFetched();
    };
    const choose = async (kind: 'chooseFolder' | 'chooseFile') => {
        const path = await attempt(() => (kind === 'chooseFolder' ? api.request('chooseFolder', here) : api.request('chooseFile')));
        if (path) setHere(path);
    };
    const isRules = there === RULES;
    return (
        <>
            <div className="route">
                <Choice label={t.shares.transfer} value={direction} options={[['out', t.shares.send], ['in', t.shares.fetch]]} onChange={setDirection} />
                {devices.length > 1 && <Select aria-label={t.shares.device} value={device.id} options={devices.map(({ id, name }) => ({ value: id, label: name }))} onChange={setDeviceId} />}
                <strong>{isOut ? `${own} → ${device.name}` : `${device.name} → ${own}`}</strong>
            </div>
            {error && <Quiet>{error}</Quiet>}
            {offer && options.length === 0 && <Quiet>{t.shares.nothingOffered(device.name)}</Quiet>}
            {options.length > 0 && (
                <>
                    {!isRules && (
                        <Field title={isOut ? t.shares.source : t.shares.target} note={own}>
                            <code title={here}>{shortPath(here, home)}</code>
                            <Button icon="folder" onClick={() => void choose('chooseFolder')}>
                                {t.shares.chooseFolder}
                            </Button>
                            {isOut && (
                                <Button icon="note" onClick={() => void choose('chooseFile')}>
                                    {t.shares.chooseFile}
                                </Button>
                            )}
                        </Field>
                    )}
                    <Field title={isOut ? t.shares.target : t.shares.source} note={device.name}>
                        <Select aria-label={isOut ? t.shares.target : t.shares.source} value={there} options={options} onChange={setFolder} />
                    </Field>
                </>
            )}
            {busy === 'compare' && <Loading rows={4} />}
            {plan && busy !== 'compare' && <PlanList plan={plan} chosen={chosen} onChoose={setChosen} />}
            {result && (
                <p className="hint" role="status">
                    {isOut && t.shares.result(result.written, result.waiting)} {result.failed.length > 0 && t.shares.failed(result.failed.length)}
                </p>
            )}
            {result && <WithheldList files={result.failed} />}
            {options.length > 0 && (
                <div className="tray-decision">
                    <span />
                    <Button icon="diff" variant={plan ? undefined : 'primary'} disabled={busy !== undefined || (!isRules && !here)} onClick={() => void compare()}>
                        {busy === 'compare' ? t.shares.comparing : t.shares.compare}
                    </Button>
                    {plan && (
                        <Button icon={isOut ? 'send' : 'download'} variant="primary" disabled={busy !== undefined || chosen.size === 0} onClick={() => void transfer()}>
                            {busy === 'transfer' ? t.shares.transferring : isOut ? t.shares.sendNow(t.shares.fileCount(chosen.size), device.name) : t.shares.fetchNow(t.shares.fileCount(chosen.size))}
                        </Button>
                    )}
                </div>
            )}
        </>
    );
}
