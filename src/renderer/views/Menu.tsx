import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../lib/api.ts';
import { PROJECT_COLORS, type ProjectColor } from '../../shared/project-color.ts';
import { attempt } from '../lib/actions.ts';
import { chosenColor, colorNames } from '../lib/colors.ts';
import { setState, useStore, type MenuState } from '../lib/store.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { t } from '../../texts/index.ts';

const EDGE = 8;
const close = () => setState({ menu: null });

function Colors({ path }: { path: string }) {
    const { projects, settings } = useStore((state) => state.data);
    const name = projects.find((project) => project.path === path)?.name;
    const names = colorNames();
    const chosen = chosenColor({ projects, settings }, path);
    const pick = (color: ProjectColor | '') => {
        void attempt(() => api.request('setProjectColor', path, color));
        close();
    };
    return (
        <div className="menu-colors" role="group" aria-label={t.panels.projectColor}>
            <span>{t.panels.colorFor} {name}</span>
            <div>
                {PROJECT_COLORS.map((color) => (
                    <Button key={color} role="menuitemradio" aria-checked={chosen === color} aria-label={names[color]} title={names[color]} style={{ background: `var(--project-${color})` }} onClick={() => pick(color)} />
                ))}
                <CloseButton role="menuitem" className="none" aria-label={t.panels.automaticColor} title={t.panels.automaticColor} onClick={() => pick('')} />
            </div>
        </div>
    );
}

/** The menu at the mouse, usable with arrow keys. */
export function Menu({ menu }: { menu: MenuState }) {
    const box = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState({ left: menu.x, top: menu.y });
    useLayoutEffect(() => {
        const element = box.current;
        if (!element) return;
        const { width, height } = element.getBoundingClientRect();
        setPlace({ left: Math.min(menu.x, innerWidth - width - EDGE), top: Math.min(menu.y, innerHeight - height - EDGE) });
        element.querySelector('button')?.focus();
    }, [menu]);
    useEffect(() => {
        addEventListener('blur', close);
        return () => removeEventListener('blur', close);
    }, []);
    const onKeyDown = (event: KeyboardEvent) => {
        const buttons = [...(box.current?.querySelectorAll('button') ?? [])];
        const at = buttons.findIndex((button) => button === document.activeElement);
        const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
        if (event.key === 'Escape') close();
        else if (step) buttons[(at + step + buttons.length) % buttons.length]?.focus();
        else if (event.key !== 'Enter' && event.key !== ' ') return;
        event.stopPropagation();
        if (step || event.key === 'Escape') event.preventDefault();
    };
    return (
        <div className="menu-veil" onPointerDown={(event) => event.target === event.currentTarget && close()} onContextMenu={(event) => event.preventDefault()}>
            <div ref={box} className="menu" role="menu" aria-label={menu.title} style={place} onKeyDown={onKeyDown}>
                <b>{menu.title}</b>
                {menu.items.map((item) => (
                    <Fragment key={item.label}>
                    {item.heading && <span className="menu-heading">{item.heading}</span>}
                    <Button
                        role={item.isChecked === undefined ? 'menuitem' : item.isSwitch ? 'menuitemcheckbox' : 'menuitemradio'}
                        aria-checked={item.isChecked}
                        data-group={item.isNewGroup || undefined}
                        onClick={() => {
                            close();
                            item.run();
                        }}
                    >
                        {item.isChecked && <Icon name="check" />}
                        {item.label}
                    </Button>
                    </Fragment>
                ))}
                {menu.colorFor && <Colors path={menu.colorFor} />}
            </div>
        </div>
    );
}
