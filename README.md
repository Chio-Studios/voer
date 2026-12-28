<h1 align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/mark-dark.svg"><img src="assets/icons/mark-light.svg" alt="" width="110"></picture><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/word-dark.svg"><img src="assets/icons/word-light.svg" alt="Vör" width="230"></picture>
</h1>

**See what Claude Code is doing, in all your projects at once.** Vör is a Mac app for people who work with several Claude Code sessions: a zoomable map shows who is working and who is waiting for you, and every session has its diff and preview right next to it.

For macOS on Apple chips. Runs only on your Mac, with the Claude Code you already have. There is also an [early version for Windows](#windows-early-version).

![The intro: two eyes open, a beam finds sessions, projects and issues, and everything lands on the map](docs/images/intro.webp)

*All pictures and clips show made-up sample data.*

## Why

Claude writes a lot, and fast. You are still the one responsible for it.

- **The diff is always next to it.** You see what is changing while it changes, not just at the end. Pictures too, before and after.
- **You can't tell from the code whether something is right, only from the result.** That is why the preview is in the same window: Claude shows the spot, you look at it.
- **Nothing is finished until you say so.** Claude can put things on the approval list, but it can never tick them off.

![Claude Code builds a field for vouchers: the diff fills up next to it, and the field appears in the preview](docs/images/work.webp)

Before this, it took four programs side by side: terminal, browser, diff and GitHub.

It is built for **wide monitors** first, because Claude, diff and preview fit next to each other there and nothing has to be switched. Everything works on a laptop too, there diff and preview share the space.

## The name

> **Vör** (Old Norse goddess of awareness, “so wise and searching that nothing can be concealed from her”)

That is what the app is for: you see what Claude is doing. Without the ö you write it “Voer”, that is also what the program file is called.

## What it does

![The map with sessions, projects, issues and widgets on a wide monitor](docs/images/map.png)

### Keep an eye on several sessions

The map shows which session is working, finished or waiting for an answer. Zooming in opens it, ⌘J jumps to the next one that needs something. The master (⌘L) oversees all sessions and can give them tasks.

![Zooming from the map into a session, back out and into a project](docs/images/zoom.webp)

The same things can be looked at in four ways, V switches between them: **Map** for everything at a glance, **Orbit** for what belongs together around one session or project, **Grid** for one column per project, and **Table** for sorting.

![Switching between map, orbit, grid and table](docs/images/views.webp)

### Projects with everything that is on disk

A click on a project shows the main folder and worktrees with their state, unsaved branches, running servers, sessions, issues and builds. This is also where you create worktrees, and clear them away if nothing gets lost.

![A project with worktrees, branches and sessions](docs/images/project.png)

### Claude, diff and preview side by side

The real Claude Code runs on the left, next to it is exactly what this session has changed. Below: context, limits and the projects involved, with more room also model, cache and cost. Preview, steps and the iOS simulator can be added.

In the preview you click on what you mean and write what should change. Claude gets the spot, the element and a picture of it.

![A button is marked in the preview, with the note “Make this green”, and turns green](docs/images/mark.webp)

### Where things stand in the morning

⌘O shows unsaved work, open issues and unread mail without a session having to look for it.

![The overview with projects, GitHub and mail](docs/images/overview.png)

### Pass on prompts

If Claude has written a prompt for another project, two clicks take it to the right session. It is only sent when you press Enter.

![A prompt goes to another session](docs/images/prompt.webp)

### Start issues directly

The map shows the PRs that need something from you, “View all” or ⌘G opens all PRs, issues, builds and roadmaps in a window on the left or right, on top or pinned beside. “Start” puts the task into a new session, in its own Git worktree if you like.

![An issue is started in a worktree of its own](docs/images/issue.webp)

### And also

- **Widgets:** builds, Docker, dev servers, usage, focus timer, music, weather and your own
- **Point things out in the diff too:** mark lines, add text, Enter
- **Handoff:** when the context fills up, one click has Claude save its progress, and a fresh session carries on in the same window
- **While you were away:** once after a break, what got finished and who is waiting
- **Carry on:** opens a project the way it last was
- **Push unpushed work:** upload commits from all projects to GitHub, with a warning if a push goes live
- **Limit warning** at 80 and 95 percent of the five hours, earlier if many workers run at the same time
- **Team:** all subagents of all sessions with task, state, duration, usage and report; stop them or tell them something
- **Hand control** through the camera, analyzed only on this Mac
- **Your own devices:** connects Vör on two computers in the same local network, encrypted and only after you compared a code. The sessions of the other one are on your map too, to read along. If you allow it there, you can also give them tasks, and so can the master. With a second switch you operate it fully: its sessions open as real windows with their terminal, preview, diff and steps, and you can paste pictures and files. You can share chosen folders between them, for you and for Claude, and compare the rules and skills of both
- **English and German:** follows the language of your Mac, can be changed in the settings
- **All shortcuts** are in the settings under “Keys”

## Your folders

Vör works with the folders you have. It moves nothing, renames nothing and needs no particular layout: every Git repo below the folders you name appears on the map.

If you have no folder yet, the setup creates the layout below for you. Otherwise it looks for `~/Developer`, `~/Projects`, `~/Code`, `~/dev`, `~/src` or `~/Documents/GitHub` and suggests what it finds. You can change three things:

- **Start folder:** where the master runs. Its `CLAUDE.md`, skills and memory also reach the sessions in your projects.
- **Projects:** one or more folders with your repos.
- **Knowledge:** folders with Markdown notes, if you have some. They appear on the map and in search.

If you start fresh, this layout fits best. Vör then recognizes groups and puts worktrees right next to the project they belong to:

```text
~/Developer                  start folder
├── knowledge/               your notes, as Markdown
└── projects/
    └── studio/              group
        └── coffee-shop/     project
            ├── main/        the repo, named after its main branch
            └── worktrees/
                └── 42-vouchers/
```

In any other layout worktrees go to `worktrees/<project>/` in the start folder. In your projects Vör itself changes nothing, except for the worktrees and pushes you ask for. Notepads go into your first knowledge folder, everything else into its own folder `~/Library/Application Support/Voer`.

## Install

For macOS 13 or later, only on Macs with Apple chips, not with Intel. You also need [Claude Code](https://claude.com/claude-code) 2.1.314 or later and Git. `gh`, Docker and `axe` are optional.

1. Download the DMG from the [latest release](https://github.com/Chio-Studios/voer/releases/latest)
2. Move Vör to “Applications” and open it

It is signed and checked by Apple. On the first start a setup takes you through privacy, folders, editor, programs and master. Until it is done no session starts and nothing goes online.

**Beta, without a promise of support.** Vör reads internal files of Claude Code, any update of Claude Code can break something.

### Windows, early version

For 64-bit Windows 10 or 11. You also need [Claude Code](https://claude.com/claude-code) installed directly on Windows (not in WSL) and Git. `gh` and Docker are optional.

1. Download `Voer-…-windows-x64-setup.exe` from the [latest release](https://github.com/Chio-Studios/voer/releases/latest)
2. Open it. It installs only for you and needs no administrator

**Windows will warn you.** The setup has no certificate that Windows knows, because one costs money every year. So Windows shows “Windows protected your PC”, the publisher is unknown. To go on, click “More info”, then “Run anyway”. If “Smart App Control” is on in Windows 11, it may block Vör completely, then it does not run there for now. If you want to be sure that your file is the one from the release, compare its checksum with `SHA256SUMS.txt`: `Get-FileHash .\Voer-…-setup.exe`.

Updates that Vör loads itself are different: each one carries a seal made with a key of ours, and without a valid seal nothing is installed.

- **Shortcuts** use Ctrl instead of ⌘. In a terminal, Ctrl and a letter belong to the shell, there it is Ctrl+Shift and the letter
- **Not there:** the iOS simulator, switching the focus of the system, another app icon and your own status line
- **Uninstall** in the settings of Windows under “Apps”. If Vör is open, it is closed as soon as you start this. Your settings in `%APPDATA%\Voer` and the transcripts of Claude Code stay

Everything else in this text describes the Mac, most of it is the same. If something is missing or broken, please open an [issue](https://github.com/Chio-Studios/voer/issues).

## Update

“New version” appears in the top bar. One click loads and checks it, the restart waits until no session is working. You can switch off looking for new versions in the settings under “Version”.

Quitting and restarting also end what was started in a terminal of Vör, even in the background: dev servers, databases, virtual machines. They get 20 seconds to clean up. Installed apps you opened from there stay open. On Windows only what runs in the terminals themselves ends.

## Build it yourself

Needs [Node](https://nodejs.org) 26 (LTS) or later and pnpm in addition. The app itself brings its own Node along, to use it you need none.

```sh
git clone https://github.com/Chio-Studios/voer.git
cd voer
pnpm install
pnpm app --install
```

`Voer.app` is then in `~/Applications`. To update, run `git pull`, then “Build and test” in the settings under “Version”.

On Windows `pnpm start` builds and starts it straight from the source folder.

## Privacy

No telemetry, no server of its own. Transcripts, notes and the camera picture stay on your computer, with one exception you turn on yourself: if you connect your own devices, sessions and the list of projects also go to them, encrypted and only in the local network. Whatever goes online goes through Claude Code, the signed-in `gh` and the addresses you enter yourself; once a day Vör asks GitHub for a new version. The full list is in the settings under “Privacy”.

## Develop

| Command | What for |
|---|---|
| `pnpm dev` | development with fast reloading of the interface |
| `pnpm start` | build and start directly, with settings of its own beside the installed app |
| `pnpm gates` | types, tests, build |
| `pnpm app` | builds `release.noindex/Voer.app` |
| `pnpm app --public` | the same for passing on, without the path of the source folder |
| `pnpm app:windows` | builds a folder with `Voer.exe` in `release.noindex/Voer-windows`, also on the Mac |
| `node scripts/make-setup.mjs` | makes the setup from it, only on Windows with [Inno Setup](https://jrsoftware.org/isinfo.php) 6 |
| `pnpm check:windows` | installs, updates and uninstalls a test build on a real Windows, see the top of the script |
| `node scripts/screenshots.mjs` | takes the pictures of this page again, run `pnpm build` first |
| `node scripts/clips.mjs` | the same for the clips, needs `ffmpeg` and `img2webp` |

## Contributing

Bug reports and wishes are very welcome as [issues](CONTRIBUTING.md); code from outside is not accepted for now.

## Thanks

The zoomable map builds on [“Continuous UI”](https://github.com/chuanqisun/code/tree/HEAD/continuous-ui) by Chuanqi Sun. The idea, the look, the sounds and parts of the code for map and hand control come from there (MIT license, see [LICENSES.md](LICENSES.md)).

This is an independent project. It runs the Claude Code you installed and is not a product of Anthropic.

## License

Vör is **source-available**, not open source: the code is public, but there is one limit. It is licensed under the [PolyForm Shield License 1.0.0](LICENSE).

| | |
|---|---|
| Use it, for free, also at work and in companies | yes |
| Read the code and learn from it | yes |
| Change it for yourself or your team | yes |
| Pass on copies, together with the license and the notice below | yes, as long as it does not compete with Vör |
| Rename it or build on it and publish the result as an app of the same kind, even for free | no |

In case of doubt the text of the license applies, not this table.

The name “Vör”, the logo, the app icons and the intro with its sound are not part of the license. All rights to them are reserved.

Third-party parts keep their own licenses, see [LICENSES.md](LICENSES.md).

Required Notice: Copyright Chio Studios Inh. Florian Chiorean

[Legal notice](https://chio-studios.de/legal)
