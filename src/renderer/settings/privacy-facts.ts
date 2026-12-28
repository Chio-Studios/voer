import { t } from '../../texts/index.ts';

export interface PrivacyFact {
    title: string;
    text: string;
}

export const STAYS_HERE: PrivacyFact[] = [
    { get title() { return t.settings.camera; }, get text() { return t.settings.offUntilYouTurn; } },
    { get title() { return t.settings.transcriptsNotesAndImages; }, get text() { return t.settings.theAppOnlyReads; } },
    { get title() { return t.settings.projectColorsFact; }, get text() { return t.settings.projectColorsFactNote; } },
    { get title() { return t.settings.keys2; }, get text() { return t.settings.storedEncryptedOnThisMac; } },
    { get title() { return t.settings.statistics; }, get text() { return t.settings.theAppCollectsNoUsage; } },
];

export const GOES_OUT: PrivacyFact[] = [
    { get title() { return t.settings.claudeCode; }, get text() { return t.settings.whatYouWrite; } },
    { title: 'GitHub', get text() { return t.settings.issuesPrsBuildsAndRoadmaps; } },
    { get title() { return t.settings.widgets; }, get text() { return t.settings.statusPagesEvdinaAndCustom; } },
    { get title() { return t.settings.mail; }, get text() { return t.settings.onlyIfYouEnter; } },
    { get title() { return t.settings.newVersions; }, get text() { return t.settings.newVersionsNote; } },
    { get title() { return t.devices.otherDevices; }, get text() { return t.devices.otherDevicesFact; } },
    { get title() { return t.settings.musicAndPreview; }, get text() { return t.settings.radioStationsAndPages; } },
];
