import { HoverMenu } from '../views/HoverMenu.tsx';
import { MusicPanel } from './MusicPanel.tsx';
import { PlayButton } from './MusicControls.tsx';
import type { MusicState } from './MusicPlayer.ts';
import { useMusic } from './useMusic.ts';
import { t } from '../../texts/index.ts';

function lineOf({ source, artist, isPlaying, isLoading }: MusicState): string {
    if (source === 'none') return t.overview.off;
    if (isLoading) return t.overview.loading;
    if (!isPlaying) return t.overview.paused;
    return artist || (source === 'radio' ? t.overview.radioIsPlaying : t.overview.playing);
}

/** What is playing right now, at the top of the bar; it can be changed in the dropdown. */
export function MusicMenu() {
    const state = useMusic();
    const title = state.source === 'none' ? t.overview.music2 : state.title;
    const line = lineOf(state);
    return (
        <div className="music-line" data-playing={state.isPlaying || undefined}>
            <PlayButton />
            <HoverMenu
                className="music-menu"
                name={t.overview.music(title, line)}
                label={
                    <span className="bar-text">
                        <b>{title}</b>
                        <small>{line}</small>
                    </span>
                }
            >
                <div className="bar-drop-body scroll">
                    <MusicPanel />
                </div>
            </HoverMenu>
        </div>
    );
}
