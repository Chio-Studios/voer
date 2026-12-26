import { WIDGET_KINDS, type WidgetKind } from '../../shared/widgets.ts';
import { tint } from '../github/parts.tsx';
import { setState, useStore } from '../lib/store.ts';
import { KINDS, newWidget, type KindGroup } from './kinds.ts';
import { putWidget, removeWidget } from './manage.ts';
import { WidgetForm } from './WidgetForm.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { t } from '../../texts/index.ts';

const GROUPS: KindGroup[] = ['work', 'computer', 'everyday', 'custom'];
const close = () => setState({ overlay: null, widgetDraft: null });

/** All kinds of widgets to add and remove; if one needs details, the form follows right away. */
export function Gallery() {
    const widgets = useStore((state) => state.data.settings.widgets);
    const draft = useStore((state) => state.widgetDraft);
    const add = (kind: WidgetKind) => {
        const entry = newWidget(kind);
        if (kind === 'custom' || KINDS[kind].fields?.some(({ isNeeded }) => isNeeded)) setState({ widgetDraft: entry });
        else void putWidget(entry);
    };
    return (
        <Modal label={t.widgets.widgets} onClose={close}>
            <div className="widget-gallery">
                <header>
                    <h2>{draft ? KINDS[draft.kind].title : t.widgets.widgets}</h2>
                    <CloseButton onClick={close} />
                </header>
                <div className="scroll">
                    {draft && <WidgetForm key={draft.id} entry={draft} onDone={() => (widgets.some(({ id }) => id === draft.id) ? close() : setState({ widgetDraft: null }))} />}
                    {!draft &&
                        GROUPS.map((group) => (
                            <section key={group}>
                                <h3>{t.widgets[group]}</h3>
                                <ul>
                                    {WIDGET_KINDS.filter((kind) => KINDS[kind].group === group).map((kind) => {
                                        const { title, note, color, isMany } = KINDS[kind];
                                        const own = widgets.filter((entry) => entry.kind === kind);
                                        const only = own[0];
                                        return (
                                            <li key={kind} style={tint(color)} data-on={own.length > 0 || undefined}>
                                                <b>{title}</b>
                                                <p>{note}</p>
                                                <div>
                                                    {isMany && own.length > 0 && <small>{own.length} {t.widgets.onTheMap}</small>}
                                                    {!isMany && only ? (
                                                        <Button icon="trash" onClick={() => void removeWidget(only.id)}>
                                                            {t.widgets.remove}
                                                        </Button>
                                                    ) : (
                                                        <Button icon="plus" variant="primary" onClick={() => add(kind)}>
                                                            {t.widgets.add}
                                                        </Button>
                                                    )}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        ))}
                </div>
            </div>
        </Modal>
    );
}
