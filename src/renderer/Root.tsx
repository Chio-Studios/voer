import { App } from './App.tsx';
import { FirstRun } from './first-run/FirstRun.tsx';
import { useStore } from './lib/store.ts';

export function Root() {
    const isSetUp = useStore((state) => state.data.settings.isSetUp);
    const language = useStore((state) => state.data.speech.language);
    // With a new language everything is created anew, so no remembered text of the old one stays anywhere.
    return isSetUp ? <App key={language} /> : <FirstRun key={language} />;
}
