interface CheckInputProps {
    'aria-label': string;
    isOn: boolean;
    /** Only a part of it is chosen. */
    isPartly?: boolean;
    disabled?: boolean;
    onChange: (isOn: boolean) => void;
}

export function CheckInput({ isOn, isPartly = false, onChange, ...rest }: CheckInputProps) {
    return (
        <input
            type="checkbox"
            {...rest}
            checked={isOn}
            ref={(element) => {
                if (element) element.indeterminate = isPartly && !isOn;
            }}
            onChange={(event) => onChange(event.target.checked)}
        />
    );
}
