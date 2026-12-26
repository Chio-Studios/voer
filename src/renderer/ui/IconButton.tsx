import { Button, type ButtonProps } from './Button.tsx';
import type { IconName } from './Icon.tsx';

/** Only the icon. Its name is the tooltip and what screen readers say. */
export function IconButton({ label, className, ...rest }: Omit<ButtonProps, 'children' | 'title' | 'aria-label' | 'icon'> & { label: string; icon: IconName }) {
    return <Button className={['icon-button', className].filter(Boolean).join(' ')} title={label} aria-label={label} {...rest} />;
}
