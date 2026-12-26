/** People enter addresses without `https://` too. */
export const fullAddress = (address: string) => (/^https?:\/\//i.test(address) ? address : `https://${address}`);
