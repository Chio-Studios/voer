import { useEffect, useState } from 'react';
import { choiceText, type ShownImage } from '../../shared/images.ts';
import type { ShownPage } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { notice } from '../lib/store.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { Button } from '../ui/Button.tsx';
import { ImageViewer } from '../ui/ImageViewer.tsx';
import { t } from '../../texts/index.ts';

/** What was chosen where, so that it stays visible when the columns are rebuilt. */
const choices = new Map<string, number>();

interface Loaded {
    url: string;
    error: string;
}

function useImages({ terminalId, url, images = [] }: ShownPage): Loaded[] {
    const amount = images.length;
    const [loaded, setLoaded] = useState<Record<number, Loaded>>({});
    useEffect(() => {
        let isCurrent = true;
        for (let index = 0; index < amount; index++) {
            void api.request('shownImage', terminalId, url, index).then(
                (data) => isCurrent && setLoaded((all) => ({ ...all, [index]: { url: data, error: '' } })),
                (reason: unknown) => isCurrent && setLoaded((all) => ({ ...all, [index]: { url: '', error: errorText(reason) } })),
            );
        }
        return () => {
            isCurrent = false;
        };
    }, [terminalId, url, amount]);
    return images.map((_, index) => loaded[index] ?? { url: '', error: '' });
}

interface ShownProps {
    image: ShownImage;
    number: number;
    loaded: Loaded;
    /** `undefined` if there is nothing to pick. */
    isChosen: boolean | undefined;
    onAnswer: () => void;
    onOpen: () => void;
}

function Shown({ image, number, loaded, isChosen, onAnswer, onOpen }: ShownProps) {
    const isChoice = isChosen !== undefined;
    return (
        <li data-chosen={isChosen || undefined}>
            <Button className="shown-image" title={t.panels.viewLarge} disabled={!loaded.url && !loaded.error} onClick={() => loaded.url && onOpen()}>
                {loaded.url && <img src={loaded.url} alt={image.title} />}
                {loaded.error && <span>{loaded.error}</span>}
            </Button>
            <div>
                <b>{isChoice ? `${number}. ${image.title}` : image.title}</b>
                <Button icon={isChoice ? 'check' : 'reply'} {...(isChoice ? { 'aria-pressed': isChosen, title: t.panels.pick(image.title) } : {})} onClick={onAnswer}>
                    {isChosen ? t.panels.picked : isChoice ? t.panels.pickThisOne : t.panels.addANote}
                </Button>
            </div>
        </li>
    );
}

/** Images and drafts from Claude. A click enlarges; picking or adding a note writes into the input, it is sent there. */
export function ImageChoice({ page }: { page: ShownPage }) {
    const { terminalId, url, title, images = [], isChoice = false } = page;
    const loaded = useImages(page);
    const [chosen, setChosen] = useState(() => choices.get(url));
    const [open, setOpen] = useState<number>();
    const answer = async (index: number) => {
        const isDone = await attempt(() => api.request('handOver', terminalId, choiceText(title, images, index, isChoice)).then(() => true));
        if (!isDone) return;
        setOpen(undefined);
        if (isChoice) {
            choices.set(url, index);
            setChosen(index);
        }
        notice(t.panels.nowInTheInputAdd);
        focusTerminal(terminalId);
    };
    const shown = open === undefined ? undefined : images[open];
    return (
        <>
            <ul className="image-choice scroll" data-amount={images.length}>
                {images.map((image, index) => (
                    <Shown key={index} image={image} number={index + 1} loaded={loaded[index] ?? { url: '', error: '' }} isChosen={isChoice ? chosen === index : undefined} onAnswer={() => void answer(index)} onOpen={() => setOpen(index)} />
                ))}
            </ul>
            {open !== undefined && shown && (
                <ImageViewer
                    url={loaded[open]?.url ?? ''}
                    label={shown.title}
                    caption={shown.title}
                    index={open}
                    amount={images.length}
                    onStep={setOpen}
                    onClose={() => setOpen(undefined)}
                    actions={
                        <Button icon={isChoice ? 'check' : 'reply'} variant="primary" onClick={() => void answer(open)}>
                            {isChoice ? t.panels.pickThisOne : t.panels.addANote}
                        </Button>
                    }
                />
            )}
        </>
    );
}
