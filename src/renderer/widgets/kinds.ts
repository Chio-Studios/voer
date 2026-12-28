import type { Block, BlockType, WidgetEntry, WidgetKind } from '../../shared/widgets.ts';
import { t } from '../../texts/index.ts';

/** A field in the form of a widget. */
export interface FieldDef {
    key: string;
    label: string;
    note?: string;
    type: 'text' | 'date' | 'number' | 'switch' | 'station' | 'pictures' | 'macFocus';
    placeholder?: string;
    isNeeded?: boolean;
    /** Value as long as nothing is entered. */
    start?: string | number | boolean;
}

export type KindGroup = 'work' | 'computer' | 'everyday' | 'custom';

export interface KindInfo {
    title: string;
    note: string;
    group: KindGroup;
    color: string;
    /** How much height it needs compared with others. */
    weight: number;
    /** Fixed height for everything that fills its area. The others measure their content. */
    height?: number;
    /** Can be added several times. */
    isMany?: boolean;
    fields?: FieldDef[];
}

export const KINDS: Record<WidgetKind, KindInfo> = {
    servers: { get title() { return t.widgets.devServers; }, get note() { return t.widgets.whatIsRunningStart; }, group: 'computer', color: 'var(--green)', weight: 0.8 },
    prompts: { get title() { return t.widgets.templates; }, get note() { return t.widgets.yourOwnTextsAndSkills; }, group: 'work', color: 'var(--project-violet)', weight: 1 },
    music: { get title() { return t.widgets.music; }, get note() { return t.widgets.madeHereOrRadio; }, group: 'everyday', color: 'var(--project-pink)', weight: 1.1 },
    usage: { get title() { return t.widgets.usage; }, get note() { return t.widgets.claudesLimitsAndSharePer; }, group: 'work', color: 'var(--project-orange)', weight: 1 },
    system: { get title() { return t.widgets.system; }, get note() { return t.widgets.cpuRamDiskSpace; }, group: 'computer', color: 'var(--project-blue)', weight: 1.2 },
    today: { get title() { return t.widgets.today2; }, get note() { return t.widgets.sessionsAndCommitsPerProject; }, group: 'work', color: 'var(--project-yellow)', weight: 0.9 },
    clock: { get title() { return t.widgets.clock; }, get note() { return t.widgets.timeAndDateLargeEnough; }, group: 'everyday', color: 'var(--accent)', weight: 0.5, height: 195, isMany: true, fields: [{ key: 'zone', get label() { return t.widgets.timeZone; }, get note() { return t.widgets.emptyMeansHereOtherwise; }, type: 'text', placeholder: 'Europe/Berlin' }, { key: 'hasSeconds', get label() { return t.widgets.showSeconds; }, type: 'switch', start: false }] },
    builds: { get title() { return t.widgets.buildsAndDeploys; }, get note() { return t.widgets.githubActionsDeploysAndVersions; }, group: 'work', color: 'var(--project-teal)', weight: 1.1 },
    docker: { get title() { return t.widgets.docker; }, get note() { return t.widgets.containersWithCpuAndRam; }, group: 'computer', color: 'var(--project-blue)', weight: 1.1 },
    unsaved: { get title() { return t.widgets.notSaved; }, get note() { return t.widgets.projectsWithOpenChanges; }, group: 'work', color: 'var(--project-orange)', weight: 0.9 },
    timer: { get title() { return t.widgets.focusTimer; }, get note() { return t.widgets.workAndBreakInTurn; }, group: 'everyday', color: 'var(--project-red)', weight: 0.8, height: 280, fields: [{ key: 'focus', get label() { return t.widgets.workMinutes; }, type: 'number', start: 25 }, { key: 'pause', get label() { return t.widgets.breakMinutes; }, type: 'number', start: 5 }, { key: 'station', get label() { return t.widgets.musicWhileWorking; }, type: 'station', start: '' }, { key: 'macFocus', get label() { return t.widgets.switchMacosFocusAlong; }, type: 'macFocus', start: false }] },
    countdown: { get title() { return t.widgets.countdown; }, get note() { return t.widgets.daysUntilADate; }, group: 'everyday', color: 'var(--project-pink)', weight: 0.5, height: 170, isMany: true, fields: [{ key: 'date', get label() { return t.widgets.date; }, type: 'date', isNeeded: true }] },
    pictures: { get title() { return t.widgets.pictures; }, get note() { return t.widgets.aSlideshowFromFolders; }, group: 'everyday', color: 'var(--project-violet)', weight: 1, height: 260, isMany: true, fields: [{ key: 'paths', get label() { return t.widgets.pictures; }, type: 'pictures', isNeeded: true }, { key: 'seconds', get label() { return t.widgets.secondsPerPicture; }, type: 'number', start: 12 }, { key: 'isFilled', get label() { return t.widgets.pictureFillsTheCard; }, type: 'switch', start: true }] },
    weather: { get title() { return t.widgets.weather; }, get note() { return t.widgets.nowAndTheNextDays; }, group: 'everyday', color: 'var(--project-teal)', weight: 0.8, isMany: true, fields: [{ key: 'place', get label() { return t.widgets.place; }, get note() { return t.widgets.onlyThePlaceIsSent; }, type: 'text', placeholder: 'Berlin', isNeeded: true }] },
    status: { get title() { return t.widgets.statusPage; }, get note() { return t.widgets.uptimeKumaOrAnyOther; }, group: 'work', color: 'var(--green)', weight: 0.9, isMany: true, fields: [{ key: 'url', get label() { return t.widgets.address; }, get note() { return t.widgets.uptimeKumaIsDetectedAutomatically; }, type: 'text', placeholder: 'https://status.beispiel.de', isNeeded: true }] },
    evdina: { get title() { return t.widgets.evdina; }, get note() { return t.widgets.errorsTicketsAndFeedbackPer; }, group: 'work', color: 'var(--project-red)', weight: 1, isMany: true, fields: [{ key: 'url', get label() { return t.widgets.address; }, type: 'text', placeholder: 'https://work.beispiel.de', isNeeded: true }] },
    health: { get title() { return t.widgets.appHealth; }, get note() { return t.widgets.whatIsNotWorking; }, group: 'computer', color: 'var(--green)', weight: 0.7 },
    custom: { get title() { return t.widgets.customWidget; }, get note() { return t.widgets.madeOfBlocksNumbers; }, group: 'custom', color: 'var(--project-yellow)', weight: 1, isMany: true },
};

export const titleOf = ({ kind, title }: Pick<WidgetEntry, 'kind' | 'title'>) => title || KINDS[kind].title;

export const BLOCKS: Record<BlockType, { name: string; note: string }> = {
    value: { get name() { return t.widgets.number; }, get note() { return t.widgets.aValueFromAnApi; } },
    bar: { get name() { return t.widgets.bar; }, get note() { return t.widgets.aValueRelative; } },
    list: { get name() { return t.widgets.list; }, get note() { return t.widgets.severalEntriesFromAnApi; } },
    command: { get name() { return t.widgets.command; }, get note() { return t.widgets.aButtonThatRunsSomething; } },
    link: { get name() { return t.widgets.link; }, get note() { return t.widgets.opensAnAddress; } },
    text: { get name() { return t.widgets.text; }, get note() { return t.widgets.aHeadingOrNote; } },
};

const newId = () => crypto.randomUUID().slice(0, 8);

export function newBlock(type: BlockType): Block {
    const base = { id: newId(), label: '' };
    if (type === 'value') return { ...base, type, url: '', path: '', unit: '' };
    if (type === 'bar') return { ...base, type, url: '', path: '', most: 100 };
    if (type === 'list') return { ...base, type, url: '', path: '', field: '' };
    if (type === 'command') return { ...base, type, command: '', project: '' };
    if (type === 'link') return { ...base, type, url: '' };
    return { ...base, type: 'text', isMarkdown: true };
}

export function newWidget(kind: WidgetKind): WidgetEntry {
    return { id: `${kind}-${newId()}`, kind, title: '', config: Object.fromEntries((KINDS[kind].fields ?? []).flatMap(({ key, start }) => (start === undefined ? [] : [[key, start]]))) };
}

/** Two widgets swap their place, all others stay where they are. */
export function swapWidgets(widgets: WidgetEntry[], a: string, b: string): WidgetEntry[] {
    const [first, second] = [widgets.find(({ id }) => id === a), widgets.find(({ id }) => id === b)];
    if (!first || !second) return widgets;
    return widgets.map((entry) => (entry === first ? second : entry === second ? first : entry));
}
