import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeImage, webContents } from 'electron';
import type { Simulators } from '../simulator/simulators.ts';
import type { Rectangle } from './store.ts';
import { t } from '../../texts/index.ts';

const IMAGE_ENDINGS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const AROUND = 12;
const MAX_IMAGE = 20 * 1024 * 1024;

function saveShot(name: string, ending: string, data: Buffer): string {
    const folder = join(tmpdir(), 'voer');
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const path = join(folder, `${name}-${Date.now()}-${randomUUID().slice(0, 4)}.${ending}`);
    writeFileSync(path, data, { mode: 0o600 });
    return path;
}

export async function capturePreview(id: number, area?: Rectangle): Promise<string> {
    const contents = webContents.fromId(id);
    if (!contents || contents.getType() !== 'webview') return '';
    const image = await (area ? contents.capturePage(area) : contents.capturePage());
    return saveShot('preview', 'png', image.toPNG());
}

/** Screenshot at full sharpness; the crop comes in points and gets a little margin. */
export async function simulatorPicture(simulators: Simulators, udid: string, area?: Rectangle): Promise<string> {
    const path = saveShot('simulator', 'png', Buffer.alloc(0));
    await simulators.screenshot(udid, path);
    if (!area) return path;
    const [image, size] = [nativeImage.createFromPath(path), await simulators.size(udid)];
    const full = image.getSize();
    const scale = full.width / size.width;
    const x = Math.max(0, Math.round((area.x - AROUND) * scale));
    const y = Math.max(0, Math.round((area.y - AROUND) * scale));
    const crop = { x, y, width: Math.min(full.width - x, Math.round((area.width + 2 * AROUND) * scale)), height: Math.min(full.height - y, Math.round((area.height + 2 * AROUND) * scale)) };
    return saveShot('simulator', 'png', image.crop(crop).toPNG());
}

const PICTURE_SIZE = 1800;

export async function thumbnail(path: string | undefined): Promise<string> {
    if (!path) throw new Error(t.app.thisImageNoLongerExists);
    // Going through macOS also reads HEIC from an iPhone.
    const image = await nativeImage.createThumbnailFromPath(path, { width: PICTURE_SIZE, height: PICTURE_SIZE });
    return `data:image/jpeg;base64,${image.toJPEG(86).toString('base64')}`;
}

export function saveImage(data: ArrayBuffer, type: string): string {
    const ending = IMAGE_ENDINGS[type];
    if (!ending || data.byteLength > MAX_IMAGE) throw new Error(t.app.thisImageDoesNotWork);
    return saveShot('bild', ending, Buffer.from(data));
}
