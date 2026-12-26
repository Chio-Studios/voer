import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ScreenSize } from '../../shared/simulator.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { simulatorText, type Rect } from '../lib/marking.ts';
import { notice, setState, useStore } from '../lib/store.ts';
import { AskBox, type AskTarget } from './AskBox.tsx';
import { Empty } from './Panel.tsx';
import { useSimulatorTouch } from './useSimulatorTouch.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** Shorter than the time after which the main process ends the stream. */
const STILL_HERE = 4000;
const SIZE_EVERY = 2500;
const SLOP = 6;

interface Marked {
    /** In points of the device. */
    rect: Rect;
    element: string;
}

function paint(canvas: HTMLCanvasElement, image: ImageBitmap, rotation: number): void {
    const isSide = rotation % 180 !== 0;
    const [width, height] = isSide ? [image.height, image.width] : [image.width, image.height];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(1, 0, 0, 1, width / 2, height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(image, -image.width / 2, -image.height / 2);
}

/** Draws the images upright, no matter how the device is held. */
function useFrames(udid: string, isOn: boolean, rotation: number) {
    const screen = useRef<HTMLCanvasElement>(null);
    const last = useRef<ImageBitmap>(undefined);
    const angle = useRef(rotation);
    const [hasImage, setHasImage] = useState(false);
    useEffect(() => {
        angle.current = rotation;
        // If the picture stands still, no new one comes that could be rotated correctly.
        if (screen.current && last.current) paint(screen.current, last.current, rotation);
    }, [rotation]);
    useEffect(() => {
        if (!isOn) return;
        let isDrawing = false;
        let next: Uint8Array | undefined;
        const draw = async (data: Uint8Array) => {
            // If images arrive faster than they are drawn, only the newest counts.
            next = data;
            if (isDrawing) return;
            isDrawing = true;
            while (next) {
                const current: Uint8Array = next;
                next = undefined;
                const image = await createImageBitmap(new Blob([current as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })).catch(() => undefined);
                if (!image || !screen.current) continue;
                paint(screen.current, image, angle.current);
                last.current?.close();
                last.current = image;
                setHasImage(true);
            }
            isDrawing = false;
        };
        const stop = api.on('simulatorFrame', (frame) => {
            if (frame.udid === udid) void draw(frame.data);
        });
        void attempt(() => api.request('watchSimulator', udid, true)).then((data) => data && draw(data));
        const timer = setInterval(() => void api.request('watchSimulator', udid, false), STILL_HERE);
        return () => {
            stop();
            clearInterval(timer);
            last.current?.close();
            last.current = undefined;
            setHasImage(false);
        };
    }, [udid, isOn]);
    return { screen, hasImage };
}

/** Size and rotation. Asked regularly, because an app or Claude can rotate the device too. */
function useSize(udid: string, isOn: boolean): { size: ScreenSize | undefined; refresh: () => void } {
    const [size, setSize] = useState<ScreenSize>();
    const refresh = useCallback(() => {
        // While booting and in the middle of a rotation there is briefly no size, the next question settles it.
        void api.request('simulatorSize', udid).then(
            (next) => setSize((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next)),
            () => undefined,
        );
    }, [udid]);
    useEffect(() => {
        if (!isOn) return;
        refresh();
        const timer = setInterval(refresh, SIZE_EVERY);
        return () => clearInterval(timer);
    }, [isOn, refresh]);
    return { size, refresh };
}

export function SimulatorScreen({ udid, onSend, onInsert }: AskTarget & { udid: string }) {
    const simulator = useStore((state) => state.data.simulators.find((entry) => entry.udid === udid));
    const [isBusy, setBusy] = useState(false);
    const isOn = simulator?.state === 'on';
    const { size, refresh } = useSize(udid, isOn);
    const { screen, hasImage } = useFrames(udid, isOn, size?.rotation ?? 0);
    const isReady = hasImage && size !== undefined;
    const touch = useSimulatorTouch(udid, screen, size);
    const [isPicking, setPicking] = useState(false);
    const [marked, setMarked] = useState<Marked>();
    const from = useRef<{ x: number; y: number }>(undefined);
    const wheelTarget = useRef(touch.onWheel);
    wheelTarget.current = touch.onWheel;

    // React attaches the mouse wheel passively, then scrolling of the surroundings could not be prevented.
    const attach = useCallback((element: HTMLCanvasElement | null) => {
        screen.current = element;
        element?.addEventListener('wheel', (event) => {
            if (event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            wheelTarget.current(event as never);
        }, { passive: false });
    }, [screen]);

    const during = async (work: () => Promise<unknown>) => {
        setBusy(true);
        await attempt(work);
        setBusy(false);
    };
    const showApps = async (x: number, y: number) => {
        const apps = await attempt(() => api.request('simulatorApps', udid));
        if (!apps) return;
        if (apps.length === 0) return notice(t.panels.noAppOfYourOwn);
        setState({ menu: { x, y, title: t.panels.startApp, items: apps.map(({ id, name }) => ({ label: name, run: () => void attempt(() => api.request('launchApp', udid, id)) })) } });
    };
    const sendPicture = async () => {
        const path = await attempt(() => api.request('simulatorPicture', udid));
        if (path && (await onSend?.(t.panels.lookAtThisImage2(simulator?.name ?? udid, path)))) notice(t.panels.imageSentToClaude);
    };

    const pickEnd = async (event: PointerEvent) => {
        const start = from.current;
        const end = touch.pointOf(event);
        from.current = undefined;
        if (!start || !end) return;
        setPicking(false);
        const drawn = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
        const isArea = Math.max(drawn.width, drawn.height) > SLOP;
        const found = await api.request('describeSimulator', udid, drawn.x + drawn.width / 2, drawn.y + drawn.height / 2).catch(() => undefined);
        const around = { x: Math.max(0, start.x - 60), y: Math.max(0, start.y - 40), width: 120, height: 80 };
        // Next to the elements there is often only the container around everything, which says nothing about the spot.
        const isWhole = found?.rect && size && found.rect.width * found.rect.height > size.width * size.height * 0.5;
        setMarked({ rect: isArea ? drawn : found?.rect && !isWhole ? found.rect : around, element: found?.text ?? '' });
    };
    const compose = async (request: string) => {
        const picture = marked ? await attempt(() => api.request('simulatorPicture', udid, marked.rect)) : '';
        return simulatorText(request, simulator?.name ?? '', marked?.element ?? '', picture ?? '');
    };

    if (!simulator) return <Empty>{t.panels.thisSimulatorNoLongerExists}</Empty>;
    if (!isOn) {
        return (
            <Empty>
                <p>
                    {simulator.name}, {simulator.system}
                </p>
                <Button variant="primary" disabled={isBusy || simulator.state === 'changing'} onClick={() => void during(() => api.request('bootSimulator', udid))}>
                    {isBusy || simulator.state === 'changing' ? t.panels.startingThisTakesAMoment : t.panels.startSimulator}
                </Button>
            </Empty>
        );
    }
    const box = marked && size ? screen.current?.getBoundingClientRect() : undefined;
    const scale = box && size ? box.width / size.width : 1;
    const frame = marked && box ? { left: box.x + marked.rect.x * scale, top: box.y + marked.rect.y * scale, width: marked.rect.width * scale, height: marked.rect.height * scale } : undefined;
    return (
        <>
            <div className="address simulator-bar">
                <Button icon="home" onClick={() => touch.press({ kind: 'button', button: 'home' })}>
                    {t.panels.home}
                </Button>
                <Button icon="reload" onClick={() => void touch.press({ kind: 'rotate' }).then(refresh)}>
                    {t.panels.rotate}
                </Button>
                <Button icon="lock" onClick={() => touch.press({ kind: 'button', button: 'lock' })}>
                    {t.panels.lock}
                </Button>
                <Button icon="overview" onClick={(event) => void showApps(event.clientX, event.clientY)}>
                    {t.panels.apps}
                </Button>
                <span className="gap" />
                <Button icon="pick" aria-pressed={isPicking} title={t.panels.tapOrDrawAnArea} onClick={() => setPicking(!isPicking)}>
                    {isPicking ? t.panels.cancel : t.panels.mark}
                </Button>
                {onSend && (
                    <Button icon="picture" onClick={() => void sendPicture()}>
                        {t.panels.imageToClaude}
                    </Button>
                )}
                <Button icon="power" disabled={isBusy} onClick={() => void during(() => api.request('shutdownSimulator', udid))}>
                    {t.panels.switchOff}
                </Button>
            </div>
            <div className="simulator">
                {!isReady && <Empty>{t.panels.gettingTheImage}</Empty>}
                <canvas
                    ref={attach}
                    tabIndex={0}
                    hidden={!isReady}
                    data-picking={isPicking || undefined}
                    aria-label={t.panels.screenOf(simulator.name)}
                    onPointerDown={isPicking ? (event) => (from.current = touch.pointOf(event)) : touch.onPointerDown}
                    onPointerMove={isPicking ? undefined : touch.onPointerMove}
                    onPointerUp={isPicking ? (event) => void pickEnd(event) : touch.onPointerUp}
                    onKeyDown={touch.onKeyDown}
                    onPaste={(event) => {
                        event.preventDefault();
                        touch.type(event.clipboardData.getData('text/plain'));
                    }}
                />
            </div>
            {marked && frame && (
                <>
                    <div className="marked-frame" style={frame} />
                    <AskBox x={frame.left} y={frame.top + frame.height + 8} subject={marked.element || t.panels.markedArea} compose={compose} onSend={onSend} onInsert={onInsert} onClose={() => setMarked(undefined)} />
                </>
            )}
        </>
    );
}
