import { useState } from 'react';
import type { Station } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notice, useStore } from '../lib/store.ts';
import { Meter } from '../map/Meter.tsx';
import { MusicControls } from './MusicControls.tsx';
import { STYLES } from './live/styles.ts';
import { addressOf, music } from './MusicPlayer.ts';
import { useMusic } from './useMusic.ts';
import { byName, useSort } from '../widgets/sorting.ts';
import { SortBar } from '../widgets/Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const sorts = (): ['own' | 'name', string][] => [
    ['own', t.overview.asEntered],
    ['name', t.overview.byName],
];

function StationForm({ onDone }: { onDone: () => void }) {
    const own = useStore((state) => state.data.settings.stations);
    const [station, setStation] = useState<Station>({ name: '', url: '' });
    return (
        <form
            className="widget-form"
            onSubmit={(event) => {
                event.preventDefault();
                if (!/^https:\/\/\S+$/.test(station.url.trim())) return notice(t.overview.theAddressHasToStart);
                void api.request('saveSettings', { stations: [...own, { name: station.name.trim(), url: station.url.trim() }] });
                onDone();
            }}
        >
            <input autoFocus aria-label={t.overview.nameOfTheStation} placeholder={t.overview.name} value={station.name} onChange={(event) => setStation({ ...station, name: event.target.value })} />
            <input aria-label={t.overview.addressOfTheStream} placeholder={t.overview.streamExample} value={station.url} onChange={(event) => setStation({ ...station, url: event.target.value })} />
            <div className="chips">
                <Button icon="check" type="submit" variant="primary" disabled={!station.name.trim() || !station.url.trim()}>
                    {t.overview.save}
                </Button>
                <Button onClick={onDone}>
                    {t.overview.cancel}
                </Button>
            </div>
        </form>
    );
}

export function MusicPanel() {
    const { source, title, artist, station, isPlaying, isLoading, volume } = useMusic();
    const own = useStore((state) => state.data.settings.stations);
    const [sort, setSort] = useSort('stations', sorts());
    const stations = sort === 'name' ? [...own].sort(byName((entry) => entry.name)) : own;
    const [isAdding, setAdding] = useState(false);
    const isRadio = source === 'radio';
    const isLive = source === 'live';
    const remove = (url: string) => void api.request('saveSettings', { stations: own.filter((entry) => entry.url !== url) });
    return (
        <>
            {source !== 'none' && (
                <div className="now-playing">
                    <div>
                        <b>{title}</b>
                        <small>{isLoading ? t.overview.loading2 : artist || (isPlaying ? t.overview.playing2 : t.overview.paused2)}</small>
                    </div>
                    <MusicControls />
                </div>
            )}
            <div className="widget-form">
                <span className="widget-hint">{t.overview.playsAlongWhenYouType}</span>
                <div className="chips" role="group" aria-label={t.overview.musicThatReactsToYou}>
                    {STYLES.map((style) => (
                        <Button key={style.id} aria-pressed={isLive && isPlaying && station === addressOf(style)} title={t.overview.isMadeHereAndReacts} onClick={() => music.playLive(style)}>
                            {style.name}
                        </Button>
                    ))}
                </div>
                {(isRadio || isLive) && <Meter label={t.overview.volume} text={`${Math.round(volume * 100)} %`} value={volume} min={0} max={1} step={0.05} isSilent onChange={music.setVolume} />}
            </div>
            <h3 className="widget-part">{t.overview.radio}</h3>
            {own.length > 1 && <SortBar value={sort} options={sorts()} onChange={setSort} />}
            {own.length === 0 && !isAdding && <div className="widget-form"><span className="widget-hint">{t.overview.noStationsYet}</span></div>}
            <ul>
                {stations.map((entry) => (
                    <li key={entry.url} className="prompt-row">
                        <Button aria-pressed={isRadio && station === entry.url} onClick={() => music.playStation(entry)}>
                            <b>{entry.name}</b>
                        </Button>
                        <Button icon="trash" variant="more" onClick={() => remove(entry.url)}>
                            {t.overview.remove2}
                        </Button>
                    </li>
                ))}
            </ul>
            {isAdding ? (
                <StationForm onDone={() => setAdding(false)} />
            ) : (
                <div className="widget-form">
                    <Button icon="plus" onClick={() => setAdding(true)}>
                        {t.overview.station}
                    </Button>
                </div>
            )}
        </>
    );
}
