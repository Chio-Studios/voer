import { keys as inThisSystem } from '../lib/keys.ts';
import { features } from '../../shared/platform.ts';
import type { FunctionComponent } from 'react';
import type { BarHeight, Settings } from '../../shared/types.ts';
import { handControl } from '../hands/HandControl.ts';
import { useHands } from '../hands/useHands.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { PACKS, sounds } from '../lib/sound.ts';
import { setState, useStore } from '../lib/store.ts';
import { pickPack, toggle } from '../map/controls.ts';
import { count } from '../lib/format.ts';
import { Meter } from '../map/Meter.tsx';
import { setOptions, useOptions, type Layout, type Shapes } from '../map/options.ts';
import type { Side } from '../lib/drawers.ts';
import { TextSize } from '../panels/TextSize.tsx';
import { Field, Switch, TextField } from '../ui/Field.tsx';
import { About } from './About.tsx';
import { AutostartSwitch, Privacy, RemoteSwitch } from './Privacy.tsx';
import { DevicesSection } from './DevicesSection.tsx';
import { ProblemList } from './ProblemList.tsx';
import { LanguageField } from './LanguageField.tsx';
import { PathField } from './PathField.tsx';
import type { SectionId } from './open.ts';
import { RelaySection } from './RelaySection.tsx';
import { Setup } from './Setup.tsx';
import { Version } from './Version.tsx';
import { Button } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Select } from '../ui/Select.tsx';
import { TimeInput } from '../ui/TimeInput.tsx';
import { replayIntro } from '../intro/Intro.tsx';
import beam from '../../../assets/icons/beam.svg';
import guardian from '../../../assets/icons/guardian.svg';
import mask from '../../../assets/icons/mask.svg';
import { APP_ICONS, type AppIcon } from '../../shared/app-icons.ts';
import { decimal } from '../../shared/words.ts';
import { setsOf, THEMES, type Theme } from '../../shared/themes.ts';
import type { Cue } from '../vendor/helios-audio.js';
import { t } from '../../texts/index.ts';

const save = (patch: Partial<Settings>) => void attempt(() => api.request('saveSettings', patch));
const useSettings = () => useStore((state) => state.data.settings);
const words = (text: string) => text.split(/\s+/).filter(Boolean);
const flip = <T,>(list: T[], entry: T) => (list.includes(entry) ? list.filter((other) => other !== entry) : [...list, entry]);

const themeNames = (): Record<Theme, string> => ({ oblivion: 'Oblivion', elite: 'Elite', nasa: 'NASA', nordic: t.settings.nordic, plain: t.settings.plain, blueprint: t.settings.blueprint, dusk: t.settings.dusk });
const ICON_PICTURES: Record<AppIcon, string> = { mask, guardian, beam };
const iconNames = (): Record<AppIcon, string> => ({ mask: t.settings.iconMask, guardian: t.settings.iconGuardian, beam: t.settings.iconBeam });
const layouts = (): [Layout, string][] => [
    ['map', t.settings.map],
    ['orbit', t.settings.orbit],
    ['matrix', t.settings.grid],
    ['table', t.settings.table],
];

const AWAY = [0, 10, 20, 30, 60];

function General() {
    const settings = useSettings();
    return (
        <>
            <LanguageField />
            <TextField title={t.settings.extraArgumentsForClaude} note={t.settings.applyToEveryNew} value={settings.claudeArgs.join(' ')} placeholder="--model opus" onSave={(text) => save({ claudeArgs: words(text) })} />
            <Switch title={t.settings.sessionsOnlyChangeTheirOwn} note={t.settings.everySessionStarts} isOn={settings.staysInProject} onChange={(staysInProject) => save({ staysInProject })} />
            <Switch title={t.settings.separateLogins} note={t.settings.separateLoginsNote} isOn={settings.separateLogins} onChange={(separateLogins) => save({ separateLogins })} />
            {features().ownStatusLine && <Switch title={t.settings.showYourOwnStatusLine} note={t.settings.inAdditionInsideTheTerminal} isOn={settings.ownStatusLine} onChange={(ownStatusLine) => save({ ownStatusLine })} />}
            <Field title={t.settings.whileYouWereAway} note={t.settings.whenYouComeBackShows}>
                <Select aria-label={t.settings.break} value={String(settings.awayMinutes)} options={[...new Set([...AWAY, settings.awayMinutes])].sort((a, b) => a - b).map((minutes) => ({ value: String(minutes), label: minutes === 0 ? t.settings.never : minutes === 60 ? t.settings.after1Hour : t.settings.afterMinutes(minutes) }))} onChange={(minutes) => save({ awayMinutes: Number(minutes) })} />
            </Field>
            <Switch title={t.settings.announceNewIssues} note={t.settings.inTheApp} isOn={settings.issueAlerts} onChange={(issueAlerts) => save({ issueAlerts })} />
            <TextField title={t.settings.approvingClosesIssuesIn} note={t.settings.approvingClosesIssuesNote} value={settings.closesIssues.join(' ')} placeholder={t.settings.ownerRepo} onSave={(text) => save({ closesIssues: words(text) })} />
            <TextField title={t.settings.neverCloseIssuesIn} note={t.settings.reposInWhichTheApp} value={settings.keepIssuesOpen.join(' ')} placeholder={t.settings.ownerRepo} onSave={(text) => save({ keepIssuesOpen: words(text) })} />
            <TextField title={t.settings.commandForMail} note={t.settings.listsUnreadMail} value={settings.mailCommand} onSave={(mailCommand) => save({ mailCommand })} />
        </>
    );
}

const EVENING = '18:00';

function DaySection() {
    const { dayFolder, dayReviewAt } = useSettings();
    return (
        <>
            <p className="lead">{t.settings.theReviewShowsWhatGot}</p>
            <PathField title={t.settings.folderWithTheReviews} note={t.settings.theAppLooks} value={dayFolder} placeholder="~/Desktop" onSave={(folder) => save({ dayFolder: folder })} />
            <Switch title={t.settings.showByItself} note={t.settings.onceADay} isOn={dayReviewAt !== ''} onChange={(isOn) => save({ dayReviewAt: isOn ? EVENING : '' })} />
            {dayReviewAt && (
                <Field title={t.settings.time}>
                    <TimeInput aria-label={t.settings.time} value={dayReviewAt} onChange={(at) => save({ dayReviewAt: at })} />
                </Field>
            )}
        </>
    );
}

const sides = (): [Side, string][] => [
    ['left', t.settings.left],
    ['right', t.settings.right],
];

function MasterSection() {
    const settings = useSettings();
    const { masterSide } = useOptions();
    return (
        <>
            <p className="lead">{t.settings.theMasterIsTheSession}</p>
            <RemoteSwitch />
            <TextField title={t.settings.name} note={t.settings.that} value={settings.masterTitle} onSave={(masterTitle) => save({ masterTitle })} />
            <Field title={t.settings.masterSide} note={t.settings.masterSideNote}>
                <Choice value={masterSide} options={sides()} onChange={(side) => setOptions({ masterSide: side })} />
            </Field>
            <AutostartSwitch />
        </>
    );
}

const bars = (): [BarHeight, string][] => [
    ['auto', t.settings.automatic2],
    ['compact', t.settings.compact],
    ['tall', t.settings.tall],
];

const shapes = (): [Shapes, string][] => [
    ['folders', t.settings.foldersAndNotes],
    ['list', t.settings.calmList],
];

function Look() {
    const settings = useSettings();
    const options = useOptions();
    return (
        <>
            <Field title={t.settings.look} note={t.settings.lookNote} isWide>
                <span className="looks" role="group" aria-label={t.settings.look}>
                    {THEMES.map((theme) => (
                        <Button
                            key={theme}
                            aria-pressed={settings.theme === theme}
                            onClick={() => {
                                sounds.playThemeTransfer();
                                save({ theme });
                            }}
                        >
                            <span className="look" aria-hidden="true">
                                {setsOf(theme).map((set) => (
                                    <i key={set} data-theme={set}>
                                        <i />
                                    </i>
                                ))}
                            </span>
                            {themeNames()[theme]}
                        </Button>
                    ))}
                </span>
            </Field>
            <Switch title={t.settings.intro} note={t.settings.introNote} isOn={options.intro} onChange={(intro) => setOptions({ intro })}>
                <Button icon="play" onClick={replayIntro}>
                    {t.settings.watchIntro}
                </Button>
            </Switch>
            <Switch title={t.settings.fewColors} note={t.settings.fewColorsNote} isOn={settings.fewColors} onChange={(fewColors) => save({ fewColors })} />
            <Field title={t.settings.shapes} note={t.settings.shapesNote}>
                <Choice value={options.shapes} options={shapes()} onChange={(shapes) => setOptions({ shapes })} />
            </Field>
            {features().appIcon && (
                <Field title={t.settings.appIcon} note={t.settings.appIconNote} isWide>
                    <span className="looks" role="group" aria-label={t.settings.appIcon}>
                        {APP_ICONS.map((icon) => (
                            <Button key={icon} aria-pressed={settings.appIcon === icon} onClick={() => save({ appIcon: icon })}>
                                <img className="app-icon" src={ICON_PICTURES[icon]} alt="" />
                                {iconNames()[icon]}
                            </Button>
                        ))}
                    </span>
                </Field>
            )}
            <Field title={t.settings.bars} note={t.settings.compactLowersTheBars}>
                <Choice value={settings.bars} options={bars()} onChange={(bars) => save({ bars })} />
            </Field>
            <Field title={t.settings.textSize} note={t.settings.andChangeTheInterface}>
                <TextSize />
            </Field>
            <Switch title={t.settings.imagesAtTheClaudeWindow} note={t.settings.imagesFromTheConversationBelow} isOn={settings.showShots} onChange={(showShots) => save({ showShots })} />
            <Switch title={t.settings.lens} note={t.settings.cardsUnderTheMouseGrow} isOn={options.lens} onChange={(lens) => toggle({ lens })} />
            <Field title={t.settings.motion}>
                <Meter label={t.settings.lensSize} text={`${options.aperture} px`} value={options.aperture} min={80} max={320} step={10} isOff={!options.lens} onChange={(aperture) => setOptions({ aperture })} />
                <Meter label={t.settings.speed} text={options.speed < 9 ? t.settings.calm : options.speed < 17 ? t.settings.brisk : t.settings.instant} value={options.speed} min={5} max={26} step={1} onChange={(speed) => setOptions({ speed })} />
            </Field>
            <Switch title={t.settings.autopilot} note={t.settings.toursEverythingImportantAsLong} isOn={options.autopilot} onChange={(autopilot) => toggle({ autopilot })} />
        </>
    );
}

function WidgetSection() {
    const { widgetsIn } = useOptions();
    const { widgets } = useSettings();
    return (
        <>
            <Field title={t.settings.inTheseViews} note={t.settings.onTheMapAsCards}>
                <span className="choice">
                    {layouts().map(([layout, name]) => (
                        <Button key={layout} aria-pressed={widgetsIn.includes(layout)} onClick={() => toggle({ widgetsIn: flip(widgetsIn, layout) })}>
                            {name}
                        </Button>
                    ))}
                </span>
            </Field>
            <Field title={t.settings.addAndRemove} note={count(widgets.length, t.settings.widgetOnTheMap, t.settings.widgetsOnTheMap)}>
                <Button icon="overview" onClick={() => setState({ overlay: 'widgets', widgetDraft: null })}>
                    {t.settings.openGallery}
                </Button>
            </Field>
        </>
    );
}

const cues = (): [Cue, string][] => [
    ['hover', t.settings.cueHover],
    ['click', t.settings.cueClick],
    ['open', t.settings.cueOpen],
    ['close', t.settings.cueClose],
    ['zoomIn', t.settings.cueZoomIn],
    ['zoomOut', t.settings.cueZoomOut],
    ['navForward', t.settings.cueForward],
    ['navBack', t.settings.cueBack],
    ['navSwitch', t.settings.cueSwitch],
    ['drag', t.settings.cueDrag],
    ['hero', t.settings.cueHero],
];

function Sound() {
    const settings = useSettings();
    const { pack, volume, space, bass, hearsAll } = useOptions();
    return (
        <>
            <Switch title={t.settings.sound} isOn={settings.sound} onChange={(sound) => save({ sound })} />
            <Field title={t.settings.soundPack}>
                <span className="choice">
                    {PACKS.map(([key, name]) => (
                        <Button key={key} disabled={!settings.sound} aria-pressed={pack === key} onClick={() => pickPack(key)}>
                            {name}
                        </Button>
                    ))}
                </span>
            </Field>
            <Field title={t.settings.mixing}>
                <Meter
                    label={t.settings.volume}
                    text={`${volume} %`}
                    value={volume}
                    min={0}
                    max={100}
                    step={5}
                    isOff={!settings.sound}
                    onChange={(next) => {
                        sounds.setVolume(next / 100);
                        setOptions({ volume: next });
                    }}
                />
                <Meter
                    label={t.settings.space}
                    text={`${space} %`}
                    value={space}
                    min={0}
                    max={100}
                    step={4}
                    isOff={!settings.sound}
                    onChange={(next) => {
                        sounds.synth.setSpace(next / 100);
                        setOptions({ space: next });
                    }}
                />
                <Meter
                    label={t.settings.bass}
                    text={`${bass > 0 ? '+' : ''}${decimal(bass, 1)} dB`}
                    value={bass}
                    min={-6}
                    max={9}
                    step={0.5}
                    isOff={!settings.sound}
                    onChange={(next) => {
                        sounds.synth.setSubBoost(next);
                        setOptions({ bass: next });
                    }}
                />
            </Field>
            <Switch title={t.settings.hearsAll} note={t.settings.hearsAllNote} isOn={hearsAll} onChange={(next) => setOptions({ hearsAll: next })} />
            <Field title={t.settings.allSounds} note={t.settings.allSoundsNote} isWide>
                <span className="sound-pads" role="group" aria-label={t.settings.allSounds}>
                    {cues().map(([cue, name]) => (
                        <Button key={cue} icon="play" disabled={!settings.sound} onClick={() => sounds.play(cue)}>
                            {name}
                        </Button>
                    ))}
                </span>
            </Field>
        </>
    );
}

function Hands() {
    const { status, isZoomLocked, zoomSide, cameras, camera } = useHands();
    return (
        <>
            <p className="lead">{t.settings.oneHandPointsAndGrabs}</p>
            <Switch title={t.settings.controlByHand} note={t.settings.turnsTheCamera} isOn={status !== 'off'} onChange={handControl.toggle} />
            <Switch title={t.settings.lockZoom} isOn={isZoomLocked} onChange={handControl.toggleZoomLock} />
            <Field title={t.settings.zoomingHand}>
                <Button icon="swap" onClick={handControl.swap}>
                    {zoomSide === 'left' ? t.settings.left : t.settings.right}{t.settings.swap}
                </Button>
            </Field>
            <Field title={t.settings.camera} note={cameras.length === 0 ? t.settings.turnHandControlOnOnce : undefined}>
                <Select aria-label={t.settings.camera} value={camera} disabled={cameras.length === 0} options={cameras.map(({ id, name }) => ({ value: id, label: name }))} onChange={handControl.choose} />
            </Field>
        </>
    );
}

const shortcuts = (): [string, [string, string][]][] => [
    [t.settings.everywhere, [['⌘L', t.settings.master], ['⌘E', t.settings.notepads], ['⌘J', t.settings.toTheNextOne], ['⌘K', t.settings.searchEverything], ['⌘T', t.settings.newWindow], ['⌘G', 'GitHub'], ['⌘N', t.settings.newIssue], ['⌘O', t.settings.overview], ['⌘P', t.settings.approvals], ['⌘D', t.settings.claudeCodeOrTerminal], ['⌘A', t.settings.teamInTextFieldsSelect], ['⌘,', t.settings.settings], ['⌘0', t.settings.wholeMap], ['⌘+ ⌘−', t.settings.zoomInAndOut], [t.settings.windowKeys, t.settings.windows], ['⌥⌘← →', t.settings.switchTab], ['⌘W', t.settings.close]]],
    [t.settings.onTheMap, [[t.settings.arrows, t.settings.toTheNextCard], [t.settings.enter, t.settings.open], ['V', t.settings.switchView], ['S', t.settings.sortOrder], ['B', t.settings.finishedSessions], ['G', t.settings.issuesAndPrs], ['N', t.settings.knowledge], ['W', t.settings.widgets], ['A', t.settings.autopilot], ['L', t.settings.lens], ['M', t.settings.sound], ['P', t.settings.soundPack], ['K', t.settings.cameraForTheHands], ['Z', t.settings.lockHandZoom], ['R', t.settings.resetMap]]],
];

function Keys() {
    return (
        <>
            {shortcuts().map(([place, keys]) => (
                <section key={place} className="keys">
                    <h4>{place}</h4>
                    <dl>
                        {keys.map(([key, name]) => (
                            <div key={key}>
                                <dt>{inThisSystem(key)}</dt>
                                <dd>{name}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
            ))}
        </>
    );
}

export const SECTIONS: { id: SectionId; name: string; content: FunctionComponent }[] = [
    { id: 'setup', get name() { return t.settings.setup; }, content: Setup },
    { id: 'health', get name() { return t.settings.health; }, content: ProblemList },
    { id: 'version', get name() { return t.settings.version; }, content: Version },
    { id: 'privacy', get name() { return t.settings.privacy; }, content: Privacy },
    { id: 'general', get name() { return t.settings.general; }, content: General },
    { id: 'devices', get name() { return t.devices.devices; }, content: DevicesSection },
    { id: 'handoff', get name() { return t.settings.handoff; }, content: RelaySection },
    { id: 'day', get name() { return t.settings.dayReview; }, content: DaySection },
    { id: 'master', get name() { return t.settings.master; }, content: MasterSection },
    { id: 'look', get name() { return t.settings.appearance; }, content: Look },
    { id: 'widgets', get name() { return t.settings.widgets; }, content: WidgetSection },
    { id: 'sound', get name() { return t.settings.sound; }, content: Sound },
    { id: 'hands', get name() { return t.settings.hands; }, content: Hands },
    { id: 'keys', get name() { return t.settings.keys; }, content: Keys },
    { id: 'about', get name() { return t.settings.about; }, content: About },
];
