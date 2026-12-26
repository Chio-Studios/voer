import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** Floats below the conversation as long as one is not at the end. */
export function ToEnd({ onClick }: { onClick: () => void }) {
    return (
        <div className="to-end">
            <Button icon="down" onClick={onClick}>
                {t.panels.toTheEnd}
            </Button>
        </div>
    );
}
