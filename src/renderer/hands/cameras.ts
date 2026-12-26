import { api } from '../lib/api.ts';
import { pickCamera, type Camera } from './camera-choice.ts';
import { t } from '../../texts/index.ts';

const CHOSEN = 'hand-camera';

export function rememberCamera({ id, name }: Camera): void {
    localStorage.setItem(CHOSEN, JSON.stringify({ id, name }));
}

export async function listCameras(): Promise<Camera[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
        .filter((device) => device.kind === 'videoinput' && device.deviceId)
        // Chromium appends the vendor's numbers, for example “(05ac:8514)”.
        .map((device, index) => ({ id: device.deviceId, name: device.label.replace(/\s*\([\da-f]{4}:[\da-f]{4}\)$/i, '') || t.overview.camera(index + 1) }));
}

export async function openCamera(): Promise<MediaStream> {
    if (!(await api.request('allowCamera'))) throw new Error(t.overview.macosDoesNotAllow);
    const open = (camera?: Camera) => navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, ...(camera ? { deviceId: { exact: camera.id } } : {}) }, audio: false });
    return open(pickCamera(await listCameras(), localStorage.getItem(CHOSEN)));
}
