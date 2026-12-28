# Changelog

What is new in each version. The section of a version becomes the text of its release, and the app shows it before and after the update.

## 0.3.0

**The map**

- **Every session has its place:** cards no longer change places all the time. Only a session that asks you something comes to the front and goes back afterwards. Places survive a restart and `/clear`, and nothing moves while the mouse is on the sessions. The cards are large, in at most two columns, and keep their size whatever else you show or hide
- **Only sessions look like cards:** projects are folders in their color, issues and pull requests are tickets, knowledge is a note with a folded corner. If you like it calmer, choose “Calm list” in the settings under “Look”
- **Colors for projects:** choose a color with “Color” next to the name of a project or with a right-click, and its sessions wear it too, so you see what belongs together without the lines. It is kept in `.voer.json` in the project and stays out of Git, unless the project already has that file there
- **A card becomes its session:** the card you open grows into the window and shrinks back to its place when you leave. You can type at once and turn back at any moment
- **Signs that live:** every state has its own form and color, one turns softly into the other, and with each step of a session a small wave leaves its sign. A new state runs around the edge of the card once as a light. With less motion in the system settings everything is simply there

**GitHub**

- **Calm list:** ⌘G shows what needs you first, with the reason, and below it one line per issue and pull request, folded by project. Details open beside the list. The map only shows what needs you
- **A window like the master:** drag its width, open it on the left or right, or pin it. It lies opposite the master, so both fit at the same time

**Your other device**

- **Operate it:** once you allow it there, a session of the other device opens as a real window, with typing, questions of Claude, the plain terminal, pictures and files, diff, commits, context and the preview of its dev servers. A switch of its own for each device, off until you turn it on. The device that is operated shows which window is open and can end it at once
- **Share knowledge and files:** choose folders for a device, reading and writing apart, nothing at first. Before anything goes across you see what is new or different, and nothing is replaced without the difference in view and a way back. Keys and `.env` files stay where they are
- **Claude looks there too:** it can search and read what is shared and compare the conventions, rules and skills of both devices. What it wants to bring or send waits for your click
- **Easy to read:** sessions of the other device show their state like your own, with a sign for the device, and those that wait count at the top, in ⌘J and on the app icon

**Also new**

- **Pictures in the diff:** before and after next to each other with their size, a new or deleted one alone. A click enlarges it
- **Text in your own widget:** several lines with large headings, bold and lists, written as Markdown or with the buttons above the field
- **Which version is running:** the settings say whether it is the version from GitHub or one you built, and whether there is a newer one
- **Much less load on the computer:** drawing needs far less while sessions work, and next to nothing once the window is minimized, on the Mac also once it is covered
- **Fixed:** testing the connection right after pairing no longer says that the other device did not answer

## 0.2.0

- **Your own devices:** two computers in the same local network can be paired in the settings under “Devices”. They stay connected, find each other again after sleep or a restart, and you can test both directions. Off until you turn it on
- **Sessions of the other device:** they are on the map with its name, and you can read along live. You can also send them a prompt, start new ones there and let the master hand out tasks by what each device can do, once you allow it on that device. Without a connection they turn gray and keep their last state
- **Early version for Windows:** map, sessions, terminal with PowerShell, diff and widgets, with a setup and updates from within the app. Windows warns at the first start, because there is no certificate for it. The README says why, what to click and what is missing
- **Commits in the diff:** a new tab lists what is not pushed yet, or the latest commits of the branch. A click shows what one of them changed
- **Pick folders:** a path in the settings has a button that opens the folder dialog, where you are already
- **New versions from the source folder:** new commits, the build and the finished version also show up in the top bar
- **Shorter setup:** the memory folders of Claude are one line that opens
- **Master on the right:** the drawer of the master can open on either side
- **Lofi as real songs:** composed pieces with an intro, a middle and an end, still computed and without recordings

## 0.1.0

The first public version, as a beta without a promise of support.

- **One map for everything:** sessions, projects, issues, PRs and notes, zoomable, in four views
- **Claude Code, diff and preview side by side:** the diff fills up while Claude works, and in the preview you click on what you mean
- **Several sessions at once:** who is working, who is waiting for you, and a master that oversees them all
- **Issues to sessions:** start one in a worktree of its own with two clicks
- **Approval list:** Claude says what is finished, only you tick it off
- **Widgets:** builds, dev servers, usage, focus timer, music and your own
- **Everything stays on your Mac:** no telemetry, no server of its own

Vör reads internal files of Claude Code, so an update of Claude Code can break something. If that happens, please open an issue.
