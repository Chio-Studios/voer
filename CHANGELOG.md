# Changelog

What is new in each version. The section of a version becomes the text of its release, and the app shows it before and after the update.

## 0.3.0

- **GitHub is calm now:** ⌘G shows what needs you first, with the reason, and below it one line per issue and PR, folded by project. Details open beside the list, ↑ and ↓ go through it
- **GitHub window like the master:** drag its width, open it on the left or right, or pin it. It always lies opposite the master, so both fit at the same time
- **Map:** the GitHub column only shows what needs you, everything else is behind “View all”
- **See at once which session belongs to which project:** a session carries the color of its project on its whole card, with the name of the project in the same color. What it is doing is now a labeled sign at the top, so the two cannot be mixed up
- **Colors for projects:** choose one with “Color” at the top of a project, or with a right-click as before. It is stored in `.voer.json` in the folder of the project and stays with it, worktrees follow. Git never sees the file, and your project is not changed
- **Tickets:** the reason also shows if the title takes two lines

## 0.2.1

- **Operate your other device:** once you allow it there, a session of the other device opens as a real window: type, press Esc, answer questions of Claude, use `/` commands and the plain terminal. Pictures and files you paste or drop are copied across. The diff with its commits, what is in each step and the context are there as well, and comments in the diff go to Claude over there. The preview shows the dev servers of that session under their own address, and reloads like at home. A switch of its own for each device, off until you turn it on. The device that is operated shows which window is open and can end it at once
- **Knowledge and files between your devices:** share chosen folders with a device, reading and writing apart, nothing at first. Before anything goes across you see what is new, the same or different, and nothing is replaced without the difference in view and a way back. Keys and `.env` files never go along
- **Claude looks there too:** every session can list, search and read what is shared, and compare the conventions, rules and skills of both devices. What it wants to bring or send waits for your click
- **Pictures in the diff:** a changed picture shows before and after next to each other with their size, a new or deleted one alone, and one that was only moved just once. A click enlarges it. For PNG, JPEG, WebP, GIF, AVIF, SVG and ICO, in every comparison and also from another device
- **Sessions of the other device are easy to read:** they show whether they are working, finished, waiting for you or ready exactly like your own, with the same colors and the same movement. A sign with the name says which device they are on. Only without a connection they are gray
- **States in every look:** in “Nordic calm”, “Light and plain” and “Dusk” the edge of a card shows its state and the color of its project too
- **Which version is running:** the settings say at the top whether it is the version from GitHub or one you built, and from which folder. A built one now also says when GitHub has a newer version, and how to get it
- **Waiting on the other device counts too:** the number at the top, ⌘J, the end of the day and the number on the app icon include sessions of a connected device
- **Testing the connection right after pairing:** no longer says that the device did not answer when both have called each other at the same moment
- **Much less load on the computer:** while sessions work the app needs far less for drawing, and next to nothing once its window is minimized, on the Mac also once it is covered. It also starts fewer Git programs in the background and writes less to the disk
- **Cards come alive and stay calm:** only what changes on a card moves from the old to the new state. A card that changes places is lifted over the others, which make room one after the other. A new state runs around the edge once as a light, and the context counts to its new value. With less motion in the system settings everything is there at once. Texts only show whole lines
- **Every session has its place:** cards no longer change places all the time. Only a session that asks you something comes to the front and goes back afterwards. Places survive a restart, and nothing moves while the mouse is on the sessions. Their cards are large, in at most two columns, and keep their size whatever else you show or hide
- **Signs that live:** every state has its own form and color, the same on cards, in lists and in the search, and one turns softly into the other. While a session works, a small wave leaves its sign with each step, in between it only breathes
- **A card becomes its session:** the card you open grows into the window, title and sign wander along, and it shrinks back to its place when you leave. Also from the table, with the keys and out of the search. You can type at once, and turn back at any moment
- **Only sessions look like cards:** projects are folders in their color, issues and pull requests are tickets with the reason below the title, and knowledge is a note with a folded corner. If you like it calmer, choose “Calm list” in the settings under “Look”: no boxes, only rows
- **Workers said once:** at the top of a session there is only its state, its workers are labels below. Workers that wait for you or for a task have a label too now, and where there is no room for labels, one short line starts with the most urgent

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
