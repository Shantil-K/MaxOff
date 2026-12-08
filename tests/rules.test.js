// MaxOff rule tests. Run: node tests/rules.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const { load } = require('../core/test/harness');

const ROOT = path.join(__dirname, '..');
const PIR = 'https://default.any-any.prd.api.discomax.com/any/playback/v1/playbackInfo';

function ssai() {
  return {
    forecastTimeline: [
      { event: { schema: 'adBreak', action: 'start', duration: 60, adBreakIndex: 0 }, time: { streamPosition: 0 }, triggerTime: 0 },
      { event: { schema: 'chapter', action: 'start', duration: 30 }, time: { streamPosition: 90 }, triggerTime: 90 }
    ],
    vendorAttributes: {
      breaks: [{ timeOffset: 0, duration: 60, ads: [{ id: 'a1' }] }],
      nonLinearAds: [{ type: 'pause', offset: 0, creative: { url: 'https://ads.example/p.png' } },
        { type: 'branded-content', offset: 120 }],
      sessionId: 's1', pdt: '2026-12-08T00:00:00Z'
    }
  };
}

// Shape read by the player's playbackInfo deserializer (Q in chunk 87615).
function playbackInfo(withFallback) {
  const pi = {
    manifest: { url: 'https://akm.prd.media.max.com/x/1234-uuid/dash.mpd', format: 'dash', type: 'SSAI' },
    videos: [{ id: 'v', reportingProperties: [] }],
    drm: { schemes: { widevine: { licenseUrl: 'https://busy.any-any.prd.api.discomax.com/drm-proxy/any/drm-proxy/drm/license/widevine' } } },
    cdn: { provider: 'akamai' },
    capabilities: ['ssai'],
    playlistId: 'p-primary',
    ssaiInfo: ssai(),
    streamMode: 'vod',
    watermark: null,
    entitledUntilDate: '2027-01-01T00:00:00Z'
  };
  pi.fallback = withFallback ? {
    manifest: { url: 'https://cf.prd.media.max.com/x/1234-uuid/abcd_fallback.mpd', format: 'dash', type: 'NON_SSAI' },
    videos: [{ id: 'vf', reportingProperties: [] }],
    drm: { schemes: { widevine: { licenseUrl: 'https://busy.any-any.prd.api.discomax.com/drm-proxy/fb' } } },
    cdn: { provider: 'cloudfront' },
    capabilities: [],
    playlistId: 'p-fallback'
  } : {};
  return pi;
}

(async function () {
  const t = load(ROOT, { hostname: 'webos.play.max.com' });
  const api = t.api;
  assert(api && api.internal, 'debug handle');
  assert.strictEqual(t.svc.target.appIds[0], 'com.wbd.stream');

  // 1. Fallback stream promoted, ad timeline gone, fallback kept (player reads it)
  let x = t.xhr('POST', PIR, { body: '{"consumptionType":"streaming"}', text: playbackInfo(true) });
  let out = JSON.parse(x.responseText);
  const fb = playbackInfo(true).fallback;
  assert.deepStrictEqual(out.manifest, fb.manifest);
  assert.deepStrictEqual(out.videos, fb.videos);
  assert.deepStrictEqual(out.drm, fb.drm);
  assert.deepStrictEqual(out.cdn, fb.cdn);
  assert.deepStrictEqual(out.capabilities, []);
  assert.strictEqual(out.playlistId, 'p-fallback');
  assert(!('ssaiInfo' in out), 'stitched ad timeline removed');
  assert.deepStrictEqual(out.fallback, fb, 'fallback object kept: the player reads fallback.ssaiInfo');
  assert.strictEqual(out.streamMode, 'vod');
  assert.strictEqual(out.entitledUntilDate, '2027-01-01T00:00:00Z');

  // second pass over an already rewritten response changes nothing
  assert.strictEqual(api.internal.transformText(PIR, JSON.stringify(out)), null);

  // fallback carrying its own ssaiInfo: used, but without pause / overlay ads
  const withFbSsai = playbackInfo(true);
  withFbSsai.fallback.ssaiInfo = ssai();
  out = JSON.parse(api.internal.transformText(PIR, JSON.stringify(withFbSsai)));
  assert.deepStrictEqual(out.ssaiInfo.vendorAttributes.nonLinearAds, []);

  // 2. No fallback: breaks kept (chapters stay aligned), pause/overlay ads removed
  out = JSON.parse(api.internal.transformText(PIR, JSON.stringify(playbackInfo(false))));
  assert.strictEqual(out.manifest.url, playbackInfo(false).manifest.url);
  assert.deepStrictEqual(out.ssaiInfo.vendorAttributes.breaks, ssai().vendorAttributes.breaks);
  assert.deepStrictEqual(out.ssaiInfo.vendorAttributes.nonLinearAds, []);
  assert.deepStrictEqual(out.ssaiInfo.forecastTimeline, ssai().forecastTimeline);

  // ad-free tier (no ssaiInfo, no fallback): untouched
  const adFree = playbackInfo(false); delete adFree.ssaiInfo;
  assert.strictEqual(api.internal.transformText(PIR, JSON.stringify(adFree)), null);

  // other endpoints untouched
  assert.strictEqual(api.internal.transformText('https://default.any-any.prd.api.discomax.com/cms/routes/home', JSON.stringify(playbackInfo(true))), null);

  // fetch path as well
  const tf = load(ROOT, { hostname: 'webos.play.max.com', responses: [{ match: /playbackInfo/, body: playbackInfo(true) }] });
  const r = await tf.fetch(PIR, { method: 'POST', body: '{}' });
  assert.strictEqual((await r.json()).playlistId, 'p-fallback');

  // 3. Ad / telemetry hosts
  for (const u of ['https://imasdk.googleapis.com/js/sdkloader/ima3.js', 'https://pubads.g.doubleclick.net/gampad/ads?x',
    'https://pagead2.googlesyndication.com/bg/x', 'https://cdn-media.brightline.tv/x.js']) {
    assert(api.internal.isBlocked(u), u);
  }
  assert(api.internal.isTelemetry('https://img.litix.io/a/1.gif?x'));
  for (const u of [PIR, 'https://default.any-any.prd.api.discomax.com/cms/routes/home',
    'https://busy.any-any.prd.api.discomax.com/drm-proxy/x', 'https://cf.prd.media.max.com/x/fallback.mpd']) {
    assert(!api.internal.isBlocked(u) && !api.internal.isTelemetry(u), u);
  }
  assert(t.fetched.length === 0);

  console.log('MaxOff: ALL TESTS PASSED', JSON.stringify(api.stats));
})().catch(function (e) { console.error(e); process.exit(1); });
