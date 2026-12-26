/** A page from this computer. Only these open by themselves, and only there may Claude read and click. */
export const isLocalPage = (url: string) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) && /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test))$/.test(new URL(url).hostname);
