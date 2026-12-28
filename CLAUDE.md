# Vör

Desktop program (Electron, React, TypeScript) around Claude Code. Shown as “Vör”, program file and data folder are called “Voer” (`src/shared/product.ts`). Source-available under PolyForm Shield 1.0.0, never call it open source. Overview: `README.md`. If something in there changes, change it too.

- `src/main` main process, ordered by topic, `src/preload` bridge, `src/renderer` interface, `src/shared` shared types, `src/texts` all texts.
- `src/shared/api.ts` is the only interface between the two sides. Only our own interface may use it, never a page in the preview (`preview-guard.ts`).
- Git is only read, with three exceptions. Worktrees (`projects/worktrees.ts`): created on a click or through Claude, removed only if nothing gets lost. Pushing (`projects/push.ts`): only on a click, never by Claude, never by force. Excluding (`projects/exclude.ts`): a line in `.git/info/exclude` for worktrees and for `.voer.json`, the project's own `.gitignore` stays as it is. Only `github-write.ts` writes to GitHub, and only after a click.
- `.voer.json` in the main folder of a project (`projects/project-file.ts`) holds its color. It is foreign input: only known values, no links, broken ones stay untouched. Written only on a click, never by Claude.
- No telemetry and no data of the person to the outside. Whatever goes out is listed in `settings/privacy-facts.ts`.
- Buttons, dialogs and selects come from `src/renderer/ui`, no raw elements.
- No new packages without asking.
- Identifiers and comments in English. A comment only says what the code does not.
- Texts of the interface are in `src/texts/de` and `src/texts/en`, never in the code. Read them as `t.<area>.<name>`, always inside a function. Dates, numbers and sorting through `src/shared/words.ts`.
- Whatever Claude reads (MCP tools and their answers) is only in English. If an error reaches both, use `SpokenError`.
- Test with a data folder of your own: `VOER_DATA=<folder>`. Before “done”: `pnpm gates`.
