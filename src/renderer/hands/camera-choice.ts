export interface Camera {
    id: string;
    name: string;
}

/** The remembered camera, as long as it is connected. The name helps if it has a new id after being replugged. */
export function pickCamera(cameras: Camera[], saved: string | null): Camera | undefined {
    if (!saved) return undefined;
    const { id, name } = JSON.parse(saved) as Partial<Camera>;
    return cameras.find((camera) => camera.id === id) ?? cameras.find((camera) => camera.name === name);
}
