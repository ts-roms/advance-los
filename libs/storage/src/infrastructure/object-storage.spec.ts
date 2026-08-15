import { describe, expect, it } from 'vitest';
import { InMemoryObjectStorage } from './s3-object-storage';

/**
 * The in-memory adapter is a real implementation of the port and is what tests
 * of other contexts will use in place of MinIO — so its behaviour has to be
 * pinned, or a divergence from the S3 adapter shows up as tests that pass
 * against memory and code that fails against a bucket.
 */
describe('InMemoryObjectStorage', () => {
  it('round-trips bytes exactly', async () => {
    const storage = new InMemoryObjectStorage();
    const body = Buffer.from('%PDF-1.7 test content', 'latin1');

    await storage.put({ bucket: 'docs', key: 'a/b.pdf', body, contentType: 'application/pdf' });

    expect((await storage.get('docs', 'a/b.pdf')).equals(body)).toBe(true);
  });

  it('reports the SHA-256 of what was stored', async () => {
    const storage = new InMemoryObjectStorage();
    const stored = await storage.put({
      bucket: 'docs',
      key: 'k',
      body: Buffer.from('hello'),
      contentType: 'application/pdf',
    });

    // Known digest of "hello" — the hash the document row will carry, and what
    // an integrity check recomputes later.
    expect(stored.contentHash).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
    expect(stored.sizeBytes).toBe(5);
  });

  it('keeps buckets separate', async () => {
    const storage = new InMemoryObjectStorage();
    await storage.put({ bucket: 'a', key: 'k', body: Buffer.from('one'), contentType: 'application/pdf' });

    expect(await storage.exists('a', 'k')).toBe(true);
    expect(await storage.exists('b', 'k')).toBe(false);
  });

  it('throws on a missing object rather than returning emptiness', async () => {
    const storage = new InMemoryObjectStorage();
    await expect(storage.get('docs', 'missing')).rejects.toThrow(/not found/);
  });

  it('removes an object', async () => {
    const storage = new InMemoryObjectStorage();
    await storage.put({ bucket: 'docs', key: 'k', body: Buffer.from('x'), contentType: 'application/pdf' });
    await storage.remove('docs', 'k');
    expect(await storage.exists('docs', 'k')).toBe(false);
  });
});
