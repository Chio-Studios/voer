import { music } from './MusicPlayer.ts';
import { useMusic } from './useMusic.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

function Icon({ path }: { path: string }) {
    return (
        <svg viewBox="0 0 12 12" className="music-icon" aria-hidden="true">
            <path d={path} />
        </svg>
    );
}

/** Next changes the variation of the generated music, a station simply keeps playing. */
export function MusicControls() {
    const { source, isPlaying, isLoading } = useMusic();
    const isOn = isPlaying || isLoading;
    return (
        <span className="music-controls">
            <Button aria-label={isOn ? t.overview.pause : t.overview.play} onClick={music.toggle}>
                <Icon path={isOn ? 'M4 2.5v7M8 2.5v7' : 'M3.5 2 9.5 6l-6 4Z'} />
            </Button>
            {source === 'live' && isPlaying && (
                <Button aria-label={t.overview.anotherVariation} title={t.overview.anotherVariationOtherwiseItChanges} onClick={music.next}>
                    <Icon path="M9 2.5v7M2.5 2.5l5 3.5-5 3.5Z" />
                </Button>
            )}
        </span>
    );
}

/** Pause quickly without opening the dropdown. */
export function PlayButton() {
    const { isPlaying, isLoading } = useMusic();
    const isOn = isPlaying || isLoading;
    return (
        <Button className="play-button" aria-label={isOn ? t.overview.pause : t.overview.play} title={isOn ? t.overview.pause : t.overview.play} onClick={music.toggle}>
            <Icon path={isOn ? 'M4 2.5v7M8 2.5v7' : 'M3.5 2 9.5 6l-6 4Z'} />
        </Button>
    );
}
