import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto';

/** Key and certificate of this device. The other one remembers the key, nobody else vouches for it. */
export interface Identity {
    key: string;
    certificate: string;
}

const der = (tag: number, ...parts: Buffer[]): Buffer => {
    const body = Buffer.concat(parts);
    if (body.length < 0x80) return Buffer.concat([Buffer.from([tag, body.length]), body]);
    // BoringSSL only accepts the shortest form of a length.
    const size = body.length > 0xff ? [0x82, body.length >> 8, body.length & 0xff] : [0x81, body.length];
    return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const sequence = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));

const ECDSA_WITH_SHA256 = sequence(oid('2a8648ce3d040302'));
const COMMON_NAME = '550403';
/** Says nothing about the person, the device or the app. */
const SUBJECT = sequence(der(0x31, sequence(oid(COMMON_NAME), der(0x0c, Buffer.from('device')))));
const VALIDITY = sequence(der(0x17, Buffer.from('250101000000Z')), der(0x17, Buffer.from('491231235959Z')));

/** Node reads certificates but cannot write one. Only the envelope is put together here, key and signature come from `crypto`. */
function selfSigned(publicKey: KeyObject, privateKey: KeyObject): string {
    const serial = der(0x02, Buffer.concat([Buffer.from([0x01]), randomBytes(15)]));
    const version3 = der(0xa0, der(0x02, Buffer.from([2])));
    const content = sequence(version3, serial, ECDSA_WITH_SHA256, SUBJECT, VALIDITY, SUBJECT, publicKey.export({ type: 'spki', format: 'der' }));
    const signature = der(0x03, Buffer.from([0]), sign('sha256', content, privateKey));
    return new X509Certificate(sequence(content, ECDSA_WITH_SHA256, signature)).toString();
}

export function createIdentity(): Identity {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), certificate: selfSigned(publicKey, privateKey) };
}

/** Every device is known by its public key: 64 hexadecimal characters. */
export const deviceId = (certificate: X509Certificate): string => createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
