import type { ReactNode } from 'react';
import { Button } from './Button.tsx';
import type { IconName } from './Icon.tsx';

interface ChoiceProps<T extends string> {
    value: T;
    options: [key: T, label: ReactNode, amount?: number][];
    label?: string;
    /** Shows only these icons, the text is then in the tooltip. */
    icons?: Record<T, IconName>;
    onChange: (value: T) => void;
}

/** One of a few options, all are always visible. */
export function Choice<T extends string>({ value, options, label, icons, onChange }: ChoiceProps<T>) {
    return (
        <div className="choice" role="group" aria-label={label}>
            {options.map(([key, name, amount]) => (
                <Button key={key} icon={icons?.[key]} {...(icons && typeof name === 'string' ? { 'aria-label': name, title: name } : {})} aria-pressed={key === value} onClick={() => onChange(key)}>
                    {!icons && name}
                    {amount ? <small>{amount}</small> : null}
                </Button>
            ))}
        </div>
    );
}

export interface Toggle<T extends string> {
    key: T;
    label: string;
    isOn: boolean;
    title?: string;
    icon?: IconName;
    isIconOnly?: boolean;
}

interface TogglesProps<T extends string> {
    /** `isOn` per entry, each switches on its own. */
    options: Toggle<T>[];
    label?: string;
    onToggle: (key: T) => void;
}

/** Several switches in one rail, each on or off on its own. */
export function Toggles<T extends string>({ options, label, onToggle }: TogglesProps<T>) {
    return (
        <div className="choice" role="group" aria-label={label}>
            {options.map(({ key, label: name, isOn, title, icon, isIconOnly = false }) => (
                <Button key={key} icon={icon} aria-pressed={isOn} aria-label={isIconOnly ? name : undefined} title={isIconOnly && title ? `${name}: ${title}` : (title ?? (isIconOnly ? name : undefined))} onClick={() => onToggle(key)}>
                    {!isIconOnly && name}
                </Button>
            ))}
        </div>
    );
}
