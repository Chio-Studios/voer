import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FrameReader, inputCommands } from '../src/main/simulator/axe.ts';
import { parseApps, parseSimulators } from '../src/main/simulator/simulators.ts';


test('Simulator: input becomes exactly one line per command', () => {
    assert.deepEqual(inputCommands({ kind: 'tap', x: 10.26, y: -4 }), ['tap -x 10.3 -y 0']);
    assert.deepEqual(inputCommands({ kind: 'text', text: "Größe's\nbutton lock" }), ["type -- 'Größe'", 'type "\'"', "type -- 's'", 'key 40', "type -- 'button lock'"]);
    for (const text of ['a\rtap', 'a\u2028b', '\x00\x1b[A']) for (const line of inputCommands({ kind: 'text', text })) assert.ok(!/[\n\r]/.test(line));
    assert.throws(() => inputCommands({ kind: 'tap', x: Number.NaN, y: 1 }));
});

test('Simulator: images arrive in arbitrary pieces', () => {
    const frame = (text: string) => Buffer.concat([Buffer.from([0, 0, 0, text.length]), Buffer.from(text)]);
    const stream = Buffer.concat([frame('eins'), frame('zwei!'), frame('x')]);
    const reader = new FrameReader();
    const found = [...stream].flatMap((_byte, index) => reader.read(stream.subarray(index, index + 1))).map(String);
    assert.deepEqual(found, ['eins', 'zwei!', 'x']);
});

test('Simulator: devices and own apps from simctl', () => {
    const list = parseSimulators(JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-2': [{ udid: 'A', name: 'iPhone', state: 'Shutdown' }, { udid: 'B', name: 'iPad', state: 'Booted' }] } }));
    assert.deepEqual(list.map(({ udid, system, state }) => [udid, system, state]), [['B', 'iOS 27.2', 'on'], ['A', 'iOS 27.2', 'off']]);
    const apps = '{\n    "app.a" =     {\n        ApplicationType = User;\n        CFBundleDisplayName = "Z\\U00fcge";\n        CFBundleIdentifier = "app.a";\n    };\n    "com.b" =     {\n        ApplicationType = System;\n        CFBundleIdentifier = "com.b";\n    };\n}';
    assert.deepEqual(parseApps(apps), [{ id: 'app.a', name: 'Züge' }]);
});
