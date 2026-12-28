import { useCallback, useEffect, useRef, useState } from 'react';
import type { DiffImage, ImageSide, NoImage, Unshown } from '../../shared/diff-image.ts';
import { limited } from '../../shared/limited.ts';
import type { DiffFile, DiffScope } from '../../shared/types.ts';
import { fileSize } from '../lib/format.ts';
import { useWorkSource, type WorkSource } from '../lib/work-source.ts';
import { Button } from '../ui/Button.tsx';
import { ImageViewer } from '../ui/ImageViewer.tsx';
import { t } from '../../texts/index.ts';

/** Each one starts Git and is held in memory, so a folder full of pictures must not load at once. */
const inTurn = limited(3);
const NEAR = '500px 0px';
const AGAIN_AFTER = 5000;

type Kind = 'before' | 'after' | 'new' | 'deleted' | 'moved';
interface Side {
    side: ImageSide;
    kind: Kind;
}

function sidesOf({ status }: DiffFile): Side[] {
    if (status === 'deleted') return [{ side: 'before', kind: 'deleted' }];
    if (status === 'renamed') return [{ side: 'after', kind: 'moved' }];
    if (status === 'modified') return [{ side: 'before', kind: 'before' }, { side: 'after', kind: 'after' }];
    return [{ side: 'after', kind: 'new' }];
}

/** `null`: there is none on this side. Empty until it is there. */
type Loaded = DiffImage | null | undefined;

interface Wanted {
    repo: string;
    scope: DiffScope;
    sessionId?: string | undefined;
    file: DiffFile;
}

function useImage({ repo, scope, sessionId, file }: Wanted, side: ImageSide, isNear: boolean): [Loaded, () => void] {
    const [image, setImage] = useState<Loaded>();
    const source: WorkSource = useWorkSource();
    const [round, setRound] = useState(0);
    // The object is a new one as soon as anything in the diff changes, the picture only with another version.
    const version = [file.path, file.status, file.mark, file.movedFrom].join('\n');
    useEffect(() => {
        // Far away it is let go again. How high it was stays, otherwise the page would jump.
        if (!isNear) return setImage(undefined);
        let isCurrent = true;
        void inTurn(async () => {
            if (!isCurrent) return;
            const next = await source.image(repo, scope, file.path, side, sessionId).catch((): DiffImage => ({ reason: 'failed', size: 0 }));
            if (isCurrent) setImage(next);
        });
        return () => {
            isCurrent = false;
        };
    }, [source, repo, scope, sessionId, version, side, isNear, round]);
    const hasFailed = image ? 'reason' in image && image.reason === 'failed' : false;
    useEffect(() => {
        if (!hasFailed) return;
        const timer = setInterval(() => setRound((current) => current + 1), AGAIN_AFTER);
        return () => clearInterval(timer);
    }, [hasFailed]);
    return [image, useCallback(() => setImage({ reason: 'other', size: 0 }), [])];
}

interface State {
    url: string;
    reason: NoImage | 'none' | undefined;
}

interface PictureProps extends Wanted, Side {
    isNear: boolean;
    /** What is there now: an address, a reason or nothing on this side. Without a value it is not loaded. */
    onState: (side: ImageSide, state: State | undefined) => void;
    onOpen: () => void;
}

/** Only ever as a picture: in an `img` an SVG runs no scripts and loads nothing. */
function Picture({ side, kind, isNear, onState, onOpen, ...wanted }: PictureProps) {
    const [image, fail] = useImage(wanted, side, isNear);
    const [measures, setMeasures] = useState('');
    const [height, setHeight] = useState<number>();
    const url = image && 'url' in image ? image.url : '';
    const reason = image && 'reason' in image ? image.reason : undefined;
    useEffect(() => onState(side, image === undefined ? undefined : { url, reason: image === null ? 'none' : reason }), [image, side]);
    if (image === null) return null;
    const facts = [t.panels.pictureSides[kind], measures, image && image.size > 0 ? fileSize(image.size) : ''].filter(Boolean).join(', ');
    return (
        <figure data-kind={kind}>
            <figcaption>{facts}</figcaption>
            {reason ? (
                <p className="hint">{t.panels.noPicture[reason]}</p>
            ) : (
                <Button className="picture" aria-label={t.panels.enlarge(t.panels.pictureSides[kind])} disabled={!url} style={url ? undefined : { height }} onClick={onOpen}>
                    {url && (
                        <img
                            src={url}
                            alt=""
                            draggable={false}
                            onError={fail}
                            onLoad={({ currentTarget: { naturalWidth, naturalHeight, parentElement } }) => {
                                if (naturalWidth > 0) setMeasures(`${naturalWidth} × ${naturalHeight}`);
                                setHeight(parentElement?.offsetHeight);
                            }}
                        />
                    )}
                </Button>
            )}
        </figure>
    );
}

/** A picture in the diff: before and after next to each other, below each other in a narrow window. A click enlarges. */
export function ImageDiff({ onNone, ...wanted }: Wanted & { onNone: (reason: Unshown) => void }) {
    const { file } = wanted;
    const box = useRef<HTMLDivElement>(null);
    const [isNear, setNear] = useState(false);
    const [states, setStates] = useState<Partial<Record<ImageSide, State | undefined>>>({});
    const [opened, setOpened] = useState<number>();
    const sides = sidesOf(file);
    const shown = sides.filter(({ side }) => states[side]?.url);
    // Then it is shown like every other file that is no text, or as the text it is.
    const isNothing = sides.every(({ side }) => ['other', 'old', 'none'].includes(states[side]?.reason ?? ''));
    useEffect(() => {
        if (isNothing) onNone(sides.some(({ side }) => states[side]?.reason === 'old') ? 'old' : 'other');
    }, [isNothing]);
    useEffect(() => {
        if (!box.current) return;
        const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)?.isIntersecting === true), { rootMargin: NEAR });
        observer.observe(box.current);
        return () => observer.disconnect();
    }, []);
    const keep = useCallback((side: ImageSide, state: State | undefined) => setStates((current) => ({ ...current, [side]: state })), []);
    const viewed = opened === undefined ? undefined : shown[opened];
    return (
        <div ref={box} className="image-diff">
            {file.movedFrom && <p>{t.panels.movedFrom(file.movedFrom)}</p>}
            {sides.map((entry) => (
                <Picture key={entry.side} {...wanted} {...entry} isNear={isNear} onState={keep} onOpen={() => setOpened(shown.findIndex(({ side }) => side === entry.side))} />
            ))}
            {viewed && <ImageViewer url={states[viewed.side]?.url ?? ''} label={file.path} caption={`${file.path}, ${t.panels.pictureSides[viewed.kind]}`} index={opened ?? 0} amount={shown.length} isOnPattern onStep={setOpened} onClose={() => setOpened(undefined)} />}
        </div>
    );
}
