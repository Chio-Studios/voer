import type { ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { Disk } from '../../shared/system.ts';
import type { Editor } from '../../shared/setup.ts';
import type { LeftoverSteps } from '../app/leftovers.ts';
import type { Fields } from '../lib/fields.ts';
import type { ProcessInfo } from '../system/processes.ts';
import type { LoadProcess } from '../system/system.ts';

/** A program with its arguments, never put together as one line. */
export interface Start {
    file: string;
    args: string[];
}

export interface Listener {
    pid: number;
    command: string;
    port: number;
}

export interface Load {
    processes: LoadProcess[];
    memoryUsed: number;
    swapUsed: number;
}

/** What is already known about running processes, for systems that don't say in which folder one runs. */
export interface Places {
    home: string;
    processes: Map<number, ProcessInfo>;
    projects: Set<string>;
    /** Folders of our own terminals and of running sessions, by process. */
    started: Map<number, string>;
}

/** Status line and hooks of a window, so that Claude Code reaches the app. */
export interface ClaudeCalls {
    /** Settings for `hooks`. `callFile` holds address and key for `curl`. */
    hooks: (callFile: string) => Fields;
    /** Command for the status line. `original` is the person's own one or empty. */
    statusLine: (folder: string, original: string, callFile: string) => string;
    /** Where Claude Code keeps the temporary files of each session. */
    scratch: () => string;
    /** Is this the output of a background shell that Claude Code created itself? */
    isOutput: (path: string) => boolean;
}

/** The files of a release for this system. */
export interface ReleaseFiles {
    fileOf: (version: string, arch: string) => string;
    /** What is in the archive, and nothing else. */
    folder: string;
    /** Is there a seal beside the file that has to be checked, see `app/seal.ts`? */
    isSealed: boolean;
    unpack: (archive: string, place: string) => Promise<void>;
    /** Throws if this is not our app in this version. */
    check: (app: string, version: string) => Promise<void>;
}

/** What swapping the app for a new version needs from the system, see `app/swap.ts`. */
export interface SwapMachine {
    /** Where the old app stays, in the folder of the swap. */
    backup: string;
    isApp: (path: string) => boolean;
    list: () => { pid: number; parent: number; program: string }[] | Promise<{ pid: number; parent: number; program: string }[]>;
    /** Does this running program belong to the app in this folder? */
    isFrom: (program: string, bundle: string) => boolean;
    /** Asks the app to quit without a question, it cleans up first. */
    quit: (pid: number, bundle: string, env: string) => void;
    keep: (from: string, to: string) => void;
    /** Puts the app in the place of another one, completely or not at all. */
    place: (from: string, target: string) => void | Promise<void>;
    start: (bundle: string, env: string) => void;
    /** Has the app itself said that it is up? Where this is missing, it counts that it keeps running. */
    isUp?: (data: string, since: number) => boolean;
    /** After it has worked. */
    finish: (target: string, version: string) => void;
}

/** Everything that differs between operating systems. One implementation each, chosen in `index.ts`. */
export interface Platform {
    programs: {
        /** Where programs usually are, even if the PATH does not say so. */
        usual: string[];
        fileNames: (name: string) => string[];
        isFullPath: (path: string) => boolean;
        /** The PATH as the person has it in a terminal. */
        loginPath: () => Promise<string>;
        /** How to start a program that `findTool` has found. */
        start: (path: string, args: string[]) => Start;
    };
    shell: {
        /** For the person to type in. */
        open: () => Start;
        claude: (args: string[]) => Start;
        /** A program with everything the person's profile sets. */
        program: (path: string, args: string[]) => Start;
        /** A line written by the person. */
        line: (command: string) => Start;
        /** The script of a project as it is typed into a terminal. */
        typed: (command: string) => string;
        /** Runs without a window, `output` leaves out what the profile itself says. */
        background: (command: string, cwd: string) => { child: ChildProcess; output: (Readable | null | undefined)[] };
        /** Ends such a command with everything it has started. */
        endBackground: (child: ChildProcess, isFinal: boolean) => void;
    };
    processes: {
        list: () => Promise<Map<number, ProcessInfo>>;
        load: () => Promise<Load>;
        listeners: () => Promise<Listener[]>;
        /** In which folder each one runs. Only what belongs to the person, not to the system. */
        folders: (pids: number[], places: Places) => Promise<Map<number, string>>;
        /** Is this really a server of a project, so that the app may offer to end it? Editors and databases also have open ports. */
        isServer: (pid: number, places: Places) => boolean;
        /** Ends what this file itself keeps running. */
        stop: () => void;
    };
    files: {
        sizeOf: (path: string) => Promise<number>;
        /** The disks to show, the one with this folder first. */
        disks: (folder: string) => Promise<Disk[]>;
        /** The other fixed drives, where projects may be as well. Empty where everything is in the home folder. */
        otherRoots: () => Promise<string[]>;
        /** The one spelling of a path, whoever it comes from: Git, Claude Code, a transcript or the settings. */
        native: (path: string) => string;
    };
    editors: {
        installed: () => Editor[];
        open: (chosen: string, path: string, line?: number) => Promise<void>;
    };
    claude: ClaudeCalls;
    app: {
        /** The folder of the finished app, empty if it runs from the source folder. */
        folderOf: (executable: string) => string;
        executableOf: (bundle: string) => string;
        release: ReleaseFiles;
        machine: SwapMachine;
        leftovers: (executable: string) => LeftoverSteps;
    };
    setup: {
        firstName: () => string;
        hasGit: () => Promise<boolean>;
        /** Commands for the person to copy. */
        install: { claude: string; git: string; github: string; docker: string };
    };
    openDocker: () => Promise<void>;
}
