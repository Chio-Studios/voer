import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEVICE_PORT, MAX_DEVICE_NAME } from '../../shared/devices.ts';
import { system, type System } from '../../shared/platform.ts';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { createIdentity, type Identity } from './certificate.ts';
import type { Place } from './local-net.ts';
import type { Introduction } from './pairing.ts';

/** A device that both persons have confirmed. `id` is the fingerprint of its key. */
export interface PairedDevice extends Introduction {
    id: string;
    address: string;
    /** As the person has typed it, perhaps a name that survives a new address. */
    typed?: Place;
    lastSeenAt: number;
    /** May give tasks to Claude here. Only a click on this computer turns it on. */
    mayWork?: boolean;
    /** May operate this computer. Only a click here turns it on, pairing again turns it off. */
    mayOperate?: boolean;
    /** Unpaired over there, so there is no point in trying again. */
    isEnded?: boolean;
}

/** Encrypts with the keychain of the system. As an interface, because it only works in Electron. */
export interface DeviceVault {
    seal: (text: string) => Promise<string>;
    open: (sealed: string) => Promise<string>;
}

const FALLBACK: Record<System, string> = { mac: 'Mac', windows: 'Windows PC' };
const SAVE_AGAIN = 5000;
const isPort = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 65_536;

/** A name from another device is text and nothing else: no control characters and nothing that turns the writing direction around. */
export const cleanName = (value: unknown, system: System): string => textOf(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, MAX_DEVICE_NAME) || FALLBACK[system];

export function readIntroduction(message: Fields): Introduction | undefined {
    const { system, port } = message;
    if ((system !== 'mac' && system !== 'windows') || !isPort(port)) return undefined;
    return { name: cleanName(message.name, system), system, port };
}

function readDevice(value: unknown): PairedDevice[] {
    if (!isFields(value) || !/^[0-9a-f]{64}$/.test(textOf(value.id))) return [];
    const introduction = readIntroduction(value);
    if (!introduction) return [];
    const { typed } = value;
    return [{ ...introduction, id: textOf(value.id), address: textOf(value.address), lastSeenAt: Number(value.lastSeenAt) || 0, ...(isFields(typed) && isPort(typed.port) && textOf(typed.host) ? { typed: { host: textOf(typed.host), port: typed.port } } : {}), ...(value.mayWork === true ? { mayWork: true } : {}), ...(value.mayOperate === true ? { mayOperate: true } : {}), ...(value.isEnded === true ? { isEnded: true } : {}) }];
}

/** Switch, own name and paired devices. The key is in a file of its own and encrypted. */
export class DeviceStore {
    isOn: boolean;
    name: string;
    port: number;
    devices: PairedDevice[];
    /** `false` means that a restart would bring back the state before. */
    isSaved = true;
    private again: ReturnType<typeof setTimeout> | undefined;
    private readonly folder: string;
    private readonly vault: DeviceVault;

    constructor(folder: string, vault: DeviceVault) {
        this.folder = join(folder, 'devices');
        this.vault = vault;
        const saved = readJson(join(this.folder, 'devices.json'));
        const value = isFields(saved) ? saved : {};
        this.isOn = value.isOn === true;
        this.name = cleanName(value.name, system());
        this.port = isPort(value.port) ? value.port : DEVICE_PORT;
        this.devices = Array.isArray(value.devices) ? value.devices.flatMap(readDevice) : [];
    }

    find(id: string): PairedDevice | undefined {
        return this.devices.find((device) => device.id === id);
    }

    put(device: PairedDevice): void {
        this.devices = [...this.devices.filter((entry) => entry.id !== device.id), device];
        this.save();
    }

    remove(id: string): void {
        this.devices = this.devices.filter((entry) => entry.id !== id);
        this.save();
    }

    /** Never throws: closing a connection must not depend on the disk. */
    save(): void {
        const { isOn, name, port, devices } = this;
        clearTimeout(this.again);
        try {
            this.makeFolder();
            writeJson(join(this.folder, 'devices.json'), { isOn, name, port, devices });
            this.isSaved = true;
        } catch {
            this.isSaved = false;
            this.again = setTimeout(() => this.save(), SAVE_AGAIN);
            this.again.unref();
        }
    }

    private makeFolder(): void {
        mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    }

    /** A key that cannot be read is only replaced if no other device relies on it. */
    async identity(): Promise<Identity> {
        const path = join(this.folder, 'key.json');
        const saved = readJson(path);
        if (isFields(saved)) {
            try {
                return { certificate: textOf(saved.certificate), key: await this.vault.open(textOf(saved.key)) };
            } catch (error) {
                if (this.devices.length > 0) throw error;
            }
        }
        const fresh = createIdentity();
        const key = await this.vault.seal(fresh.key);
        this.makeFolder();
        writeFileSync(path, JSON.stringify({ certificate: fresh.certificate, key }), { mode: 0o600 });
        return fresh;
    }
}
