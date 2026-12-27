/** Where Windows needs more than another word, by area and name as in the other files of this folder. */
export const windows: Record<string, Record<string, string>> = {
    settings: {
        thisIsWhatTheMaster: 'This is what the master calls you. Empty means: without a name.',
        checkedAndReady: 'Loaded and checked: signed with our key.',
        andChangeTheInterface: 'Ctrl+Shift+Plus and Ctrl+Shift+Minus change the interface from anywhere.',
        storedEncryptedOnThisMac: 'Stored encrypted on this PC, protected by your Windows account. They are only sent to the server you entered them for.',
        everywhere: 'Everywhere, in the terminal with Shift as well',
        introNote: 'Vör looks around once and finds everything on your map. A click or a key cuts it short. If animation effects are off in Windows, it stays off.',
    },
    overview: { macosDoesNotAllow: 'Windows does not allow the camera. Turn it on under Settings, Privacy & security, Camera.' },
    app: { macosDoesNotLet: 'Windows does not let the app read this folder. Please check its permissions in the properties.' },
};
