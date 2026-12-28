/**
 * Public keys for new versions on Windows, as Base64 of the DER form. Written by `scripts/make-update-key.mjs`, the private part is
 * only on GitHub in the protected environment “release”. As long as the list is empty, no update is ever installed there.
 */
export const UPDATE_KEYS: readonly string[] = ['MCowBQYDK2VwAyEA90xzbQYWiolMzF5fzjKwrNf3kEhBhtvPc8Fu/1/cEpo='];
