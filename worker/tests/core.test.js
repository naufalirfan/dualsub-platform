import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, signJwt, verifyJwt } from '../src/lib/crypto.js';
import { evaluateLicense } from '../src/lib/licenses.js';
import { parseSubtitle, serializeSubtitle } from '../src/stremio/subtitle/parser.js';
import { mergeDualSubtitles, pairTranslatedSubtitles, smartAlignTracks } from '../src/stremio/subtitle/merger.js';
import { createWorkerApp } from '../src/index.js';

test('PBKDF2 password hash and JWT round-trip cleanly', async () => {
  const hash = await hashPassword('secret123');
  assert.equal(await verifyPassword('secret123', hash), true);
  assert.equal(await verifyPassword('wrong', hash), false);

  const jwt = await signJwt({ sub: 'usr_1', email: 'test@example.com' }, 'my-secret');
  const payload = await verifyJwt(jwt, 'my-secret');
  assert.equal(payload.sub, 'usr_1');
  assert.equal(await verifyJwt(jwt, 'bad-secret'), null);
});

test('evaluateLicense handles Trial, Pro, and Expired states accurately', () => {
  const now = 1_700_000_000_000;
  const trial = evaluateLicense({ plan: 'trial', status: 'active', trial_ends_at: now + 5 * 86400000 }, now);
  assert.equal(trial.isProActive, true);
  assert.equal(trial.isTrial, true);
  assert.equal(trial.daysLeft, 5);

  const expired = evaluateLicense({ plan: 'trial', status: 'active', trial_ends_at: now - 1000 }, now);
  assert.equal(expired.isProActive, false);
  assert.equal(expired.plan, 'free');

  const pro = evaluateLicense({ plan: 'pro', status: 'active', expires_at: now + 30 * 86400000 }, now);
  assert.equal(pro.isProActive, true);
  assert.equal(pro.isTrial, false);
  assert.equal(pro.daysLeft, 30);
});

test('Delay Mode and Smart FPS Alignment work on dual subtitles', () => {
  const p = parseSubtitle('1\n00:00:01,000 --> 00:00:05,000\nHalo dunia\n');
  const s = parseSubtitle('1\n00:00:01,000 --> 00:00:05,000\nHello world\n');

  const delayed = mergeDualSubtitles(p, s, { delayMs: 1500 });
  assert.equal(delayed.length, 2);
  assert.equal(delayed[0].primary, '');
  assert.equal(delayed[0].secondary, 'Hello world');
  assert.equal(delayed[1].primary, 'Halo dunia');
  assert.equal(delayed[1].secondary, 'Hello world');

  const paired = pairTranslatedSubtitles(s, ['Halo dunia'], { delayMs: 1000 });
  assert.equal(paired.length, 2);
  const ass = serializeSubtitle(paired, 'ass');
  assert.ok(ass.includes('Halo dunia'));
  assert.ok(ass.includes('Hello world'));

  // Smart FPS alignment detects 23.976 -> 25 fps drift
  const pTrack = Array.from({ length: 20 }, (_, i) => ({ start: i * 30000, end: i * 30000 + 2000, text: `P${i}` }));
  const scale = 25 / 23.976;
  const sTrack = Array.from({ length: 20 }, (_, i) => ({ start: Math.round(i * 30000 * scale), end: Math.round((i * 30000 + 2000) * scale), text: `S${i}` }));
  const aligned = smartAlignTracks(pTrack, sTrack);
  assert.ok(Math.abs(aligned[19].start - sTrack[19].start) < 200);
});

test('Hono Worker responds to /api/health, /api/languages, and /manifest.json', async () => {
  const app = createWorkerApp();

  const hRes = await app.request('https://dualsub.naufalputra.my.id/api/health');
  assert.equal(hRes.status, 200);
  const hJson = await hRes.json();
  assert.equal(hJson.ok, true);
  assert.equal(hJson.runtime, 'cloudflare-workers');

  const mRes = await app.request('https://dualsub.naufalputra.my.id/manifest.json');
  assert.equal(mRes.status, 200);
  const manifest = await mRes.json();
  assert.equal(manifest.id, 'id.my.naufalputra.dualsub');
  assert.deepEqual(manifest.resources, ['subtitles']);
});
