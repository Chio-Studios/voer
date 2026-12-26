import type { Editor } from '../../shared/setup.ts';
import { useStore } from './store.ts';
import { t } from '../../texts/index.ts';

export const editorName = (editors: Editor[], chosen: string) => (editors.find(({ id }) => id === chosen) ?? editors[0])?.name ?? t.lib.defaultApp;

export const useEditorName = () => useStore(({ data }) => editorName(data.editors, data.settings.editor));
