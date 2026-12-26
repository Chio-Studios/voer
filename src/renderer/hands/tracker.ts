import type { HandLandmarker } from '@mediapipe/tasks-vision';
import loaderUrl from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import { api } from '../lib/api.ts';
import type { SeenHand } from './geometry.ts';

let landmarker: Promise<HandLandmarker> | undefined;

/** Loads the model only when first turned on. Everything comes from the app itself, computing happens on this computer. */
async function load(): Promise<HandLandmarker> {
    const [{ HandLandmarker: Landmarker }, { wasm, model }] = await Promise.all([import('@mediapipe/tasks-vision'), api.request('handAssets')]);
    const wasmUrl = URL.createObjectURL(new Blob([wasm as Uint8Array<ArrayBuffer>], { type: 'application/wasm' }));
    const files = { wasmLoaderPath: new URL(loaderUrl, document.baseURI).href, wasmBinaryPath: wasmUrl };
    const create = (delegate: 'GPU' | 'CPU') => Landmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try {
        return await create('GPU').catch(() => create('CPU'));
    } finally {
        URL.revokeObjectURL(wasmUrl);
    }
}

export async function prepareTracker(): Promise<void> {
    landmarker ??= load();
    try {
        await landmarker;
    } catch (error) {
        landmarker = undefined;
        throw error;
    }
}

/** All hands in the current frame. The time has to grow from call to call. */
export async function findHands(video: HTMLVideoElement, time: number): Promise<SeenHand[]> {
    const result = (await landmarker)?.detectForVideo(video, time);
    return (result?.landmarks ?? []).map((points, index) => ({ points, label: result?.handedness[index]?.[0]?.categoryName ?? '', score: result?.handedness[index]?.[0]?.score ?? 0 }));
}
