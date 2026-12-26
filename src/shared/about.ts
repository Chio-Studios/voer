/** What the app says about itself and its licenses. */
export interface AboutInfo {
    version: string;
    electron: string;
    /** Our own license together with the required notice. */
    license: string;
    parts: string;
}
