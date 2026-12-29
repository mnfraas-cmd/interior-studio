// @vitest-environment node
/**
 * Test van de S3-driver tegen een S3-compatibele server. Draait alleen als S3_TEST_ENDPOINT is gezet,
 * bijvoorbeeld met de lokale nabootsing `moto_server -p 5005` (pip install "moto[server]").
 */
import { describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import { AwsClient } from 'aws4fetch';
// @ts-expect-error JS-module zonder types
import { s3Storage, getJson, putJson } from './storage.mjs';

const endpoint = process.env.S3_TEST_ENDPOINT;
const d = endpoint ? describe : describe.skip;

d('S3-opslag (Railway Bucket-compatibel)', () => {
  const cfg = { endpoint: endpoint!, bucket: 'interior-test', region: 'us-east-1', accessKeyId: 'test', secretAccessKey: 'test' };
  it('maakt bucket, schrijft, leest, streamt, lijst en verwijdert', async () => {
    const aws = new AwsClient({ accessKeyId: 'test', secretAccessKey: 'test', service: 's3', region: 'us-east-1' });
    await aws.fetch(`${endpoint}/interior-test`, { method: 'PUT' });
    const s = s3Storage(cfg);
    await putJson(s, 'projects/p1/meta.json', { id: 'p1', name: 'Woning' });
    expect(await getJson(s, 'projects/p1/meta.json')).toEqual({ id: 'p1', name: 'Woning' });
    expect(await s.get('bestaat/niet.json')).toBeNull();
    const big = Buffer.alloc(3_000_000, 7);
    await s.putStream('assets/a1.bin', Readable.from([big.subarray(0, 1_000_000), big.subarray(1_000_000)]), big.length);
    expect(await s.head('assets/a1.bin')).toEqual({ size: 3_000_000 });
    const st = await s.getStream('assets/a1.bin');
    const chunks: Buffer[] = [];
    for await (const c of st.stream) chunks.push(Buffer.from(c));
    expect(Buffer.concat(chunks).equals(big)).toBe(true);
    for (let i = 0; i < 5; i += 1) await s.put(`versions/p1/v${i}.json`, Buffer.from('{}'));
    const list = await s.list('versions/p1/');
    expect(list.map((o: { key: string }) => o.key)).toEqual(['versions/p1/v0.json', 'versions/p1/v1.json', 'versions/p1/v2.json', 'versions/p1/v3.json', 'versions/p1/v4.json']);
    expect(list[0].size).toBe(2);
    await s.delete('versions/p1/v0.json');
    expect((await s.list('versions/')).length).toBe(4);
  });
});
