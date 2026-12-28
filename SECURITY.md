# Security

**Please report security problems privately:** [open a report](https://github.com/Chio-Studios/voer/security/advisories/new) here on GitHub, only the maintainer can read it. Please don't describe the problem in a public issue.

Helpful are the version of Vör, what an attacker needs, and the shortest way to see it. There is no reward. You get an answer as soon as possible, and if you like, your name in the release that fixes it.

Only the latest version gets fixes. The app tells you when there is a new one.

## What Vör protects, and what it does not

- Pages in the preview get neither the interface of the app nor camera, microphone, location or notifications.
- Sessions in a project can only write there with the tools of Claude Code. Commands in the terminal are not covered by that lock.
- Vör runs the Claude Code you installed, with your rights. What Claude may do is decided by Claude Code and by you.
- Repos that bring programs of their own in their Git settings are only read without them, until you trust the repo.
- Other devices only connect if you turn it on and confirm the same code on both. After that only the key of that device counts. Vör only accepts connections from the local network, everything else is closed at once. A device you have not paired gets no name, no version and no data; it can see that Vör answers there and a key that stays the same. Paired devices can read your open sessions and the last ones that ended, and they get the list of your projects with folders and branches. They can only give tasks to Claude after you turn that on for each of them, and that means they can run commands on this computer through Claude. What Claude asks can only be answered here, unless you also let the device fully operate this computer. That is a second switch for each device, off by default: then it can type into the windows of your sessions and their terminal and put files into a temporary folder, which is full control over this computer. It is checked for every key, you see which window is open, and turning it off or unpairing ends it at once. It also sees the changes and commits of the projects these sessions work in, what is in their steps, and context, limits and cost. The master, workers and terminals of their own stay closed.
- Folders are shared with each device one by one, with reading and writing apart, and nothing is shared at first. What a device may read, Claude on it may read without asking. Links are not followed, private folders have to be ticked by hand, and files that look like keys or contain one do not go across in either direction; that is recognized by names and patterns, so it is a safety net and no guarantee. What comes in waits until the person here has agreed. They can let new files go in without asking, but never over another file and never what steers Claude or can be run. Sessions can only send from folders shared with that device, and except for the master only after a click. Both devices keep a history.
- On the Mac, new versions are only installed if they are signed by us and notarized by Apple.
- On Windows there is no certificate. New versions the app loads itself are only installed with a valid Ed25519 seal over version, file name and content. The public key is in the app (`src/shared/update-keys.ts`), the private one only in the protected environment of the release on GitHub and in a backup of the maintainer. A checksum alone is not accepted. The seal has no date: whoever controls the page of the release could offer an older genuine version instead of the latest one, but never one older than what is installed.
- The setup for Windows itself has no signature. Whoever could swap files in a release could also swap the setup and its checksum, the seal only protects those who already have Vör.
- Whoever already controls your user account on the computer can also control Vör.
