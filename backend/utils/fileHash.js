import { createHash } from 'node:crypto';

export async function fileHash(source) {
  const digest = createHash('sha256');
  if (Buffer.isBuffer(source)) {
    digest.update(source);
  } else {
    for await (const chunk of source) digest.update(chunk);
  }
  return `0x${digest.digest('hex')}`;
}
