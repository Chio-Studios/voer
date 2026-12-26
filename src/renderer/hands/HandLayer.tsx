import { useEffect, useRef } from 'react';
import { handControl, type HandPicture } from './HandControl.ts';
import type { Point } from './geometry.ts';
import { useHands } from './useHands.ts';
import { Button } from '../ui/Button.tsx';
import { Select } from '../ui/Select.tsx';
import { t } from '../../texts/index.ts';

const FINGERS = [
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [5, 9, 10, 11, 12],
    [9, 13, 14, 15, 16],
    [13, 17, 18, 19, 20],
    [0, 17],
];
const NOWHERE: Point = { x: 0, y: 0 };

function drawHand(context: CanvasRenderingContext2D, { points, role, cursor, isClosed, isIdle }: HandPicture, colors: { accent: string; alert: string; idle: string }): void {
    const tone = isIdle ? colors.idle : role === 'zoom' ? colors.alert : colors.accent;
    context.strokeStyle = context.fillStyle = tone;
    context.globalAlpha = 0.35;
    context.lineWidth = 1.5;
    for (const finger of FINGERS) {
        context.beginPath();
        for (const index of finger) context.lineTo((points[index] ?? NOWHERE).x, (points[index] ?? NOWHERE).y);
        context.stroke();
    }
    context.globalAlpha = 1;
    context.lineWidth = 2;
    if (role === 'zoom' && !isIdle) {
        const [thumb, index] = [points[4] ?? NOWHERE, points[8] ?? NOWHERE];
        context.beginPath();
        context.moveTo(thumb.x, thumb.y);
        context.lineTo(index.x, index.y);
        context.stroke();
    }
    context.beginPath();
    context.arc(cursor.x, cursor.y, isClosed ? 7 : 13, 0, Math.PI * 2);
    if (isClosed) context.fill();
    else context.stroke();
}

/** Shows what the camera recognizes: the hands above the interface and a small picture of them, as long as it is on. */
export function HandLayer() {
    const { status, zoomSide, isZoomLocked, cameras, camera } = useHands();
    const canvas = useRef<HTMLCanvasElement>(null);
    const picture = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (status !== 'on') return;
        picture.current?.prepend(handControl.video);
        const style = getComputedStyle(document.documentElement);
        const colors = { accent: style.getPropertyValue('--accent').trim(), alert: style.getPropertyValue('--alert').trim(), idle: style.getPropertyValue('--fg3').trim() };
        let frame = 0;
        const draw = () => {
            frame = requestAnimationFrame(draw);
            const element = canvas.current;
            const context = element?.getContext('2d');
            if (!element || !context) return;
            const [width, height] = [innerWidth, innerHeight];
            if (element.width !== width || element.height !== height) Object.assign(element, { width, height });
            context.clearRect(0, 0, width, height);
            for (const hand of handControl.pictures) drawHand(context, hand, colors);
        };
        draw();
        return () => cancelAnimationFrame(frame);
    }, [status]);
    if (status === 'off') return null;
    return (
        <>
            <canvas ref={canvas} className="hand-canvas" aria-hidden="true" />
            <div ref={picture} className="hand-picture" role="status">
                <div>
                    <i className="dot asks" />
                    <span>{status === 'loading' ? t.overview.cameraIsStarting : t.overview.cameraOnPointsAndGrabs(zoomSide === 'left' ? t.overview.right : t.overview.left, isZoomLocked ? t.overview.theZoomIsLocked : t.overview.zoomsWithThumbAndIndex(zoomSide === 'left' ? t.overview.left : t.overview.right))}</span>
                </div>
                {cameras.length > 0 && (
                    <Select aria-label={t.overview.camera2} value={camera} options={cameras.map(({ id, name }) => ({ value: id, label: name }))} onChange={handControl.choose} />
                )}
                <Button icon="lock" className="wide-button" aria-pressed={isZoomLocked} onClick={handControl.toggleZoomLock}>
                    {isZoomLocked ? t.overview.unlockZoom : t.overview.lockZoom}
                </Button>
                <Button icon="swap" onClick={handControl.swap}>
                    {t.overview.swapHands}
                </Button>
                <Button icon="power" onClick={handControl.stop}>
                    {t.overview.cameraOff}
                </Button>
            </div>
        </>
    );
}
