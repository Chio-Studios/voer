interface TimeInputProps {
    'aria-label': string;
    /** `18:00` */
    value: string;
    onChange: (value: string) => void;
}

export function TimeInput({ onChange, ...rest }: TimeInputProps) {
    return <input type="time" required {...rest} onChange={(event) => event.target.value && onChange(event.target.value)} />;
}
