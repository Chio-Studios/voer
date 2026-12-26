import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { checkImages, readImage } from '../src/main/preview/images.ts';
import { choiceText } from '../src/shared/images.ts';

const folder = mkdtempSync(join(tmpdir(), 'workspace-images-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const put = (name: string, content: string | Buffer) => {
    const path = join(folder, name);
    writeFileSync(path, content);
    return path;
};

test('Showing images: the content decides, not the name', async () => {
    const good = put('ohne-endung', PNG);
    assert.deepEqual(await checkImages([{ path: good, title: ' A \n dunkel ' }, { path: good }]), [{ path: good, title: 'A dunkel' }, { path: good, title: 'ohne-endung' }]);
    assert.equal(await readImage(good), `data:image/png;base64,${PNG.toString('base64')}`);
    for (const [name, content] of [['a.png', '<html><script>1</script>'], ['b.png', '<svg xmlns="http://www.w3.org/2000/svg"/>'], ['c.webp', 'RIFF0000WAVE'], ['leer.gif', '']] as const) await assert.rejects(checkImages([{ path: put(name, content), title: 'x' }]), /kein Bild/, name);
});

test('Showing images: only full paths, no folders or pipes, size and number limited', async () => {
    const good = put('gut.png', PNG);
    await assert.rejects(checkImages([{ path: 'gut.png' }]), /voller Pfad/);
    await assert.rejects(checkImages([{ path: join(folder, 'fehlt.png') }]), /gibt es nicht/);
    await assert.rejects(checkImages([{ path: folder }]), /keine Datei/);
    const pipe = join(folder, 'pipe.png');
    execFileSync('mkfifo', [pipe]);
    await assert.rejects(checkImages([{ path: pipe }]), /keine Datei/);
    const big = put('gross.png', PNG);
    truncateSync(big, 21 * 1024 * 1024);
    await assert.rejects(checkImages([{ path: big }]), /zu groß/);
    await assert.rejects(checkImages([]), /mindestens/);
    await assert.rejects(checkImages(Array.from({ length: 9 }, () => ({ path: good }))), /Höchstens 8/);
    await assert.rejects(checkImages([{ path: good }, { path: join(folder, 'fehlt.png') }]), /gibt es nicht/);
});

test('The choice is a sentence in the input', () => {
    const images = [{ title: 'Hell', path: '/a' }, { title: 'Dunkel', path: '/b' }];
    assert.equal(choiceText('Startseite', images, 1, true), 'Bei „Startseite“ nehme ich Variante 2, „Dunkel“. ');
    assert.equal(choiceText('Startseite', images.slice(0, 1), 0, false), 'Zu „Startseite“: ');
    assert.equal(choiceText('Startseite', images, 1, false), 'Zu „Startseite, Dunkel“: ');
});
