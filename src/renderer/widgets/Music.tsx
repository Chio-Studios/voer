import { MusicPanel } from '../music/MusicPanel.tsx';
import { useMusic } from '../music/useMusic.ts';
import { Widget } from './Widget.tsx';
import { t } from '../../texts/index.ts';

export function Music() {
    const { title, isPlaying } = useMusic();
    return (
        <Widget title={t.widgets.music} fact={isPlaying ? title : t.widgets.off}>
            <MusicPanel />
        </Widget>
    );
}
