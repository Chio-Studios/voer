import { createHash } from 'node:crypto';

export const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex');
