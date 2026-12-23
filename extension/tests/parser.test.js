import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import '../src/subtitleParser.js';

const parser = globalThis.DualSubParser;

test('parses Netflix/Prime TTML subtitles accurately', () => {
  const ttml = `<tt><body><div><p begin="00:00:01.000" end="00:00:03.500">Hello<br/>world</p><p begin="100000000t" end="125000000t">Tick line</p></div></body></tt>`;
  const cues = parser.parseAnySubtitle(ttml);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1000);
  assert.equal(cues[0].end, 3500);
  assert.equal(cues[0].text, 'Hello\nworld');
  assert.equal(cues[1].start, 10000);
  assert.equal(cues[1].text, 'Tick line');
});

test('parses Disney+/HBO WebVTT and YouTube JSON3 subtitles', () => {
  const vtt = `WEBVTT\n\n00:00:02.000 --> 00:00:04.500\n<i>Good evening</i>`;
  const vttCues = parser.parseAnySubtitle(vtt);
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0].text, 'Good evening');

  const json3 = JSON.stringify({ events: [{ tStartMs: 1200, dDurationMs: 2000, segs: [{ utf8: 'Hi ' }, { utf8: 'there' }] }] });
  const jCues = parser.parseAnySubtitle(json3);
  assert.equal(jCues.length, 1);
  assert.equal(jCues[0].text, 'Hi there');
});

test('Chrome and Firefox MV3 manifests are valid JSON', () => {
  const chrome = JSON.parse(fs.readFileSync(path.resolve('extension/manifest.chrome.json'), 'utf8'));
  const firefox = JSON.parse(fs.readFileSync(path.resolve('extension/manifest.firefox.json'), 'utf8'));
  assert.equal(chrome.manifest_version, 3);
  assert.equal(firefox.manifest_version, 3);
  assert.ok(firefox.browser_specific_settings?.gecko?.id);
});
