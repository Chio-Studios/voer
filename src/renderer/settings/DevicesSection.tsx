import { useState } from 'react';
import type { ClaudeAsking, Device, DevicesState, DeviceTest, Order } from '../../shared/devices.ts';
import { system } from '../../shared/platform.ts';
import { attempt } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { when } from '../lib/format.ts';
import { useShares } from '../files/useShares.ts';
import { setState, useStore } from '../lib/store.ts';
import { DeviceShares } from './DeviceShares.tsx';
import type { DeviceShares as Shares } from '../../shared/shares.ts';
import { useDevices } from '../lib/useLive.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Field, Switch, TextField } from '../ui/Field.tsx';
import { t } from '../../texts/index.ts';

const DOTS = { connected: 'ready', away: '', ended: 'asks', differs: 'asks' } as const;

function stateText({ state, lastSeenAt }: Device): string {
    if (state === 'away' && lastSeenAt) return `${t.devices.away}, ${t.devices.lastSeen(when(lastSeenAt))}`;
    return t.devices[state];
}

function factsText({ facts }: Device): string {
    if (!facts) return '';
    return [facts.unreal.length > 0 && t.devices.unreal(facts.unreal.join(', ')), facts.hasSimulator && t.devices.simulator, t.devices.projectCount(facts.projects.length), facts.mayWork && t.devices.acceptsHere, facts.mayOperate && t.devices.mayOperateThere].filter(Boolean).join(', ');
}

/** Says plainly how freely Claude works here, because that is what the other device gets. */
function WorkSwitch({ device, asking }: { device: Device; asking: ClaudeAsking }) {
    const how = asking.how === 'never' ? `${t.devices.asking.never} ${t.devices.askingFrom[asking.from]}` : t.devices.asking[asking.how];
    return (
        <Switch
            title={t.devices.mayWork(device.name)}
            note={
                <>
                    {t.devices.mayWorkNote} <strong data-free={asking.how === 'never' || undefined}>{how}</strong>
                </>
            }
            isOn={device.mayWork}
            onChange={(isAllowed) => void attempt(() => api.request('allowDevice', device.id, isAllowed))}
        />
    );
}

function OperateSwitch({ device }: { device: Device }) {
    return <Switch title={t.devices.mayOperate(device.name)} note={t.devices.mayOperateNote(device.name)} isOn={device.mayOperate} onChange={(isAllowed) => void attempt(() => api.request('allowOperating', device.id, isAllowed))} />;
}

const SHOWN_ORDERS = 30;

function OrderRow({ order }: { order: Order }) {
    const heading = order.kind === 'start' ? t.devices.orderStarted(order.deviceName, order.title) : t.devices.orderCame(order.deviceName, order.title);
    return (
        <li>
            <b>{order.refusal ? t.devices.orderRefused(order.deviceName, t.devices.orderReasons[order.refusal]) : heading}</b>
            {order.count && ` ${t.devices.times(order.count)}`} <time>{when(order.at)}</time>
            {order.state && <small>{order.state === 'waiting' ? t.devices.orderWaits : order.state === 'left' ? t.devices.orderLeft : t.devices.orderDropped}</small>}
            <p>{order.text}</p>
        </li>
    );
}

function OrderRows() {
    const orders = useStore((state) => state.data.orders);
    return (
        <Field title={t.devices.orders} note={orders.length === 0 ? t.devices.noOrders : undefined} isWide>
            {orders.length > 0 && (
                <ul className="order-rows">
                    {orders.slice(0, SHOWN_ORDERS).map((order) => (
                        <OrderRow key={order.id} order={order} />
                    ))}
                </ul>
            )}
        </Field>
    );
}

function resultText({ thereMs, backMs, events, expected }: DeviceTest): string {
    const whole = (ms: number) => Math.max(1, Math.round(ms));
    return events === expected ? t.devices.testResult(whole(thereMs), whole(backMs)) : t.devices.testIncomplete(events, expected);
}

function DeviceRow({ device, asking, shares }: { device: Device; asking: ClaudeAsking; shares: Shares | undefined }) {
    const [result, setResult] = useState('');
    const [isTesting, setTesting] = useState(false);
    const isConnected = device.state === 'connected';
    const test = async () => {
        setTesting(true);
        setResult('');
        setResult(await api.request('testDevice', device.id).then(resultText, errorText));
        setTesting(false);
    };
    return (
        <li>
            <i className={`dot ${DOTS[device.state]}`} />
            <div>
                <b title={device.address}>{device.name}</b>
                <p>{stateText(device)}</p>
                <p>{factsText(device)}</p>
                <p role="status">{isConnected && result}</p>
            </div>
            <Button icon="swap" disabled={!isConnected || isTesting} onClick={() => void test()}>
                {t.devices.test}
            </Button>
            <ConfirmButton icon="trash" label={t.devices.unpair} question={t.devices.unpairSure} onConfirm={() => void attempt(() => api.request('unpairDevice', device.id))} />
            {device.state !== 'ended' && <WorkSwitch device={device} asking={asking} />}
            {device.state !== 'ended' && <OperateSwitch device={device} />}
            {device.state !== 'ended' && <DeviceShares device={device} shares={shares} />}
        </li>
    );
}

function DeviceRows({ devices, asking }: { devices: Device[]; asking: ClaudeAsking }) {
    const shares = useShares();
    return (
        <Field title={t.devices.pairedDevices} note={devices.length === 0 ? t.devices.noDevices : undefined} isWide>
            {devices.length > 0 && (
                <Button icon="swap" onClick={() => setState({ overlay: 'files' })}>
                    {t.shares.open}
                </Button>
            )}
            {devices.length > 0 && (
                <ul className="device-rows">
                    {devices.map((device) => (
                        <DeviceRow key={device.id} device={device} asking={asking} shares={shares?.shares[device.id]} />
                    ))}
                </ul>
            )}
        </Field>
    );
}

function CancelButton() {
    return <Button onClick={() => void attempt(() => api.request('cancelPairing'))}>{t.devices.cancel}</Button>;
}

function PairingProgress({ pairing, addresses }: { pairing: NonNullable<DevicesState['pairing']>; addresses: string[] }) {
    if (pairing.phase === 'connecting') {
        return (
            <Field title={t.devices.connecting}>
                <CancelButton />
            </Field>
        );
    }
    if (pairing.phase === 'open') {
        return (
            <Field title={t.devices.waitsForTheOther} isWide>
                <div className="pairing">
                    <output>{addresses.join('  ') || t.devices.noNetwork}</output>
                    <CancelButton />
                </div>
            </Field>
        );
    }
    const isAsking = pairing.phase === 'compare';
    return (
        <Field title={isAsking ? t.devices.compare : t.devices.waitingForTheOther} note={isAsking ? t.devices.compareNote : undefined} isWide>
            <div className="pairing">
                <output data-code>{`${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}`}</output>
                {isAsking && (
                    <Button variant="primary" icon="check" onClick={() => void attempt(() => api.request('confirmPairing', pairing.code))}>
                        {t.devices.isSame}
                    </Button>
                )}
                <CancelButton />
            </div>
        </Field>
    );
}

function endText(end: NonNullable<DevicesState['pairingEnd']>): string {
    return end === 'unreachable' && system() === 'mac' ? t.devices.unreachableFromMac : t.devices.ends[end];
}

function PairingStart({ end, address, onAddress }: { end: DevicesState['pairingEnd']; address: string; onAddress: (address: string) => void }) {
    const pair = () => address.trim() && void attempt(() => api.request('pairDevice', address));
    return (
        <Field title={t.devices.pairNew} note={t.devices.pairNewNote} isWide>
            <div className="pairing">
                <Button icon="lock" onClick={() => void attempt(() => api.request('openPairing'))}>
                    {t.devices.allowPairing}
                </Button>
                <input aria-label={t.devices.address} placeholder={t.devices.address} value={address} spellCheck={false} onChange={(event) => onAddress(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && pair()} />
                <Button disabled={!address.trim()} onClick={pair}>
                    {t.devices.pair}
                </Button>
            </div>
            <p role="status">{end && endText(end)}</p>
        </Field>
    );
}

export function DevicesSection() {
    const state = useDevices();
    // Stays when an attempt fails, so that nobody has to type it again.
    const [address, setAddress] = useState('');
    if (!state) return null;
    const { isOn, name, addresses, devices, pairing, pairingEnd, problem, asking } = state;
    const isReady = isOn && problem !== 'port' && problem !== 'key';
    return (
        <>
            <p className="lead">{t.devices.lead}</p>
            <Switch title={t.devices.connectDevices} note={problem ? t.devices.problems[problem] : t.devices.connectDevicesNote} isOn={isOn} onChange={(next) => void attempt(() => api.request('switchDevices', next))} />
            {isReady && (
                <>
                    <TextField key={name} title={t.devices.nameOfThisDevice} note={t.devices.nameNote} value={name} onSave={(next) => void attempt(() => api.request('renameDevice', next))} />
                    <Field title={t.devices.addressOfThisDevice} note={t.devices.addressNote}>
                        <code>{addresses.join('  ') || t.devices.noNetwork}</code>
                    </Field>
                    {pairing ? <PairingProgress pairing={pairing} addresses={addresses} /> : <PairingStart end={pairingEnd} address={address} onAddress={setAddress} />}
                </>
            )}
            {(isOn || devices.length > 0) && (
                <>
                    <DeviceRows devices={devices} asking={asking} />
                    <OrderRows />
                </>
            )}
        </>
    );
}
