import type { ComponentProps } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import { t } from '../../texts/index.ts';

type ButtonVariant = 'primary' | 'danger' | 'link' | 'more';

export interface ButtonProps extends ComponentProps<'button'> {
    variant?: ButtonVariant;
    /** Stands before the text. Without text the button needs an `aria-label`. */
    icon?: IconName | undefined;
}

export function Button({ variant, icon, className, type = 'button', children, ...rest }: ButtonProps) {
    return (
        <button type={type} className={[className, variant].filter(Boolean).join(' ') || undefined} data-icon={icon} {...rest}>
            {icon && <Icon name={icon} />}
            {children}
        </button>
    );
}

export function CloseButton({ 'aria-label': label = t.lib.close, ...rest }: Omit<ButtonProps, 'children'>) {
    return (
        <Button aria-label={label} {...rest}>
            ×
        </Button>
    );
}
