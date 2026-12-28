import { Icon } from '../ui/Icon.tsx';

/** The same sign as on the card of a session on another device, see `map/card.ts`. */
export function DeviceSign({ name }: { name: string }) {
    return (
        <span className="device-sign">
            <Icon name="desktop" />
            <span>{name}</span>
        </span>
    );
}
