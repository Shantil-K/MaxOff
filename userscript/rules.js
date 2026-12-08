/*
 * MaxOff rules for the HBO Max webOS app (com.wbd.stream 7.8.0, launcher for
 * https://webos.play.max.com, "@wbd/fuse-ctv-apps-max" bundle). See
 * development/NOTES.md for where each ad comes from.
 *
 * Mirrors the Morphe HBO Max Android TV patches (ajstrick81):
 *  1. "Prefer Ad-Free Stream": the playbackInfo response
 *     (POST .../any/playback/v1/playbackInfo) describes the ad-stitched
 *     PRIMARY stream at the top level (manifest, videos, drm, cdn, ssaiInfo,
 *     capabilities, playlistId) and HBO's clean stream under "fallback". The
 *     player only switches to the fallback after a load error. MaxOff copies
 *     the fallback stream to the top level, so it plays from the first request:
 *     no stitched ad breaks, ad counter or seek lock. The fallback stream is
 *     stereo (same trade-off as Morphe).
 *  2. "Disable Ads": stitched breaks, pause ads (nonLinearAds type "pause"),
 *     branded overlays and ticket stubs come from ssaiInfo.vendorAttributes.
 *     With the fallback promoted there is no ad ssaiInfo left. When a title has
 *     no fallback, only the nonLinearAds are removed: the breaks are kept so
 *     the chapter markers (skip intro, next episode) stay aligned.
 *  3. Google IMA / VPAID / Brightline ad requests are failed; Mux data
 *     (img.litix.io) telemetry is answered empty.
 */
var STREAM_KEYS = ['manifest', 'videos', 'drm', 'cdn', 'capabilities', 'playlistId'];

function hasManifest(s) {
  return !!(s && typeof s === 'object' && s.manifest && typeof s.manifest.url === 'string' && s.manifest.url);
}

// Removes nonLinearAds (pause ads, overlays) from an ssaiInfo object.
function stripNonLinear(ssaiInfo) {
  var va = ssaiInfo && ssaiInfo.vendorAttributes;
  if (!va || !OffCore.util.isArray(va.nonLinearAds) || !va.nonLinearAds.length) return false;
  va.nonLinearAds = [];
  return true;
}

function preferFallback(pi, api) {
  var fb = pi.fallback;
  if (!hasManifest(fb) || !hasManifest(pi)) return false;
  if (fb.manifest.url === pi.manifest.url && !pi.ssaiInfo) return false; // already done
  for (var i = 0; i < STREAM_KEYS.length; i++) {
    var k = STREAM_KEYS[i];
    if (fb[k] !== undefined) pi[k] = fb[k];
  }
  // The timeline (ad UI, seek lock, chapter mapping) is built from the
  // top-level ssaiInfo: use the fallback's (normally absent = no ads).
  if (fb.ssaiInfo) {
    stripNonLinear(fb.ssaiInfo);
    pi.ssaiInfo = fb.ssaiInfo;
  } else {
    delete pi.ssaiInfo;
  }
  api.count('fallback');
  return true;
}

OffCore.run({
  name: 'MaxOff',
  version: SERVICE_VERSION,
  global: '__MAXOFF__',
  pages: /(^|\.)(max\.com|hbomax\.com)$/,

  telemetry: /^https?:\/\/[^\/]*litix\.io\//i,

  block: /^https?:\/\/([^\/]*\.)?(imasdk\.googleapis\.com|pubads\.g\.doubleclick\.net|securepubads\.g\.doubleclick\.net|pagead2\.googlesyndication\.com|partner\.googleadservices\.com|cdn-media\.brightline\.tv)\//i,

  json: [{
    // https://default.any-any.prd.api.discomax.com/any/playback/v1/playbackInfo
    url: /\/any\/playback\/v\d+\/playbackInfo/,
    name: 'playbackInfo',
    fn: function (pi, ctx) {
      if (!pi || typeof pi !== 'object') return false;
      if (preferFallback(pi, ctx.api)) return true;
      // No fallback stream: keep the breaks, drop pause / overlay ads.
      var changed = stripNonLinear(pi.ssaiInfo);
      if (pi.fallback && stripNonLinear(pi.fallback.ssaiInfo)) changed = true;
      if (changed) ctx.api.count('nonLinear');
      return changed;
    }
  }]
});
