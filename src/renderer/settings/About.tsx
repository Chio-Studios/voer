import { useEffect, useState } from 'react';
import type { AboutInfo } from '../../shared/about.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { Loading } from '../lib/Loading.tsx';
import { Button } from '../ui/Button.tsx';
import { Field } from '../ui/Field.tsx';
import { t } from '../../texts/index.ts';

function LicenseField({ title, note, text }: { title: string; note: string; text: string }) {
    const [isOpen, setOpen] = useState(false);
    return (
        <>
            <Field title={title} note={note}>
                <Button icon="note" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
                    {isOpen ? t.settings.hideText : t.settings.showText}
                </Button>
            </Field>
            {isOpen && <pre className="version-output license-text scroll">{text}</pre>}
        </>
    );
}

const LEGAL = 'https://chio-studios.de/legal';

export function About() {
    const [info, setInfo] = useState<AboutInfo>();
    useEffect(() => void attempt(() => api.request('about')).then(setInfo), []);
    if (!info) return <Loading rows={4} />;
    return (
        <>
            <p className="lead">{t.settings.aboutVersion(info.version, info.electron)}</p>
            <Field title={t.settings.notByAnthropic} note={t.settings.notByAnthropicNote} />
            <LicenseField title={t.settings.ownLicense} note={t.settings.ownLicenseNote} text={info.license} />
            <LicenseField title={t.settings.otherParts} note={t.settings.otherPartsNote} text={info.parts} />
            <Field title={t.settings.legalNotice} note={LEGAL.replace('https://', '')}>
                <Button icon="browser" onClick={() => void api.request('openExternal', LEGAL)}>
                    {t.settings.openLegalNotice}
                </Button>
            </Field>
            <Button icon="folder" className="license-folder" onClick={() => void attempt(() => api.request('showLicenses'))}>
                {t.settings.showFolder}
            </Button>
        </>
    );
}
