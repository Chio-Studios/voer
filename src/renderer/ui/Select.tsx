import type { ComponentProps } from 'react';

export interface SelectOption<T extends string = string> {
    value: T;
    label: string;
}

interface SelectProps<T extends string> extends Omit<ComponentProps<'select'>, 'value' | 'onChange' | 'children'> {
    value: T | '';
    options: SelectOption<T>[];
    /** Text for “nothing chosen”; without it this choice does not exist. */
    empty?: string;
    onChange: (value: T) => void;
}

export function Select<T extends string>({ value, options, empty, onChange, ...rest }: SelectProps<T>) {
    return (
        <select value={value} onChange={(event) => onChange(event.target.value as T)} {...rest}>
            {empty !== undefined && <option value="">{empty}</option>}
            {options.map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    );
}
