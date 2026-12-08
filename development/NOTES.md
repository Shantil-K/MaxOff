# MaxOff development notes

## How the HBO Max webOS app works

The HBO Max IPK (`com.wbd.stream` 7.8.0, US/DE/GB store) is a launcher: its
(NCG-encrypted) `index.html` is

```html
<script>location.href='https://webos.play.max.com?binaryVersion=7.8.0.110';</script>
```

The web app is the WBD "Beam" CTV client (`@wbd/fuse-ctv-apps-max`): seven entry
chunks plus 566 lazily loaded webpack chunks (`<id>.<hash>.sha.js`). The API host is
`*.prd.api.discomax.com` (`default.any-any.prd.api.discomax.com` for playback).

Not available in the Indian LG store, so not tested on the development TV.

## Where the ads come from

| Ad | Mechanism in the bundle | MaxOff counter-measure | Morphe equivalent |
|---|---|---|---|
| Stitched ad breaks (SSAI) | `POST /any/playback/v1/playbackInfo` (chunk 87615, `L="/any/playback/v1/playbackInfo"`). The deserializer `Q(e)` builds `streamInfos = [z(e.drm,e.cdn,e.manifest,e.videos,ssaiInfo,e.capabilities,0,e.playlistId), z(e.fallback.…,1,…)]`. Type 0 = PRIMARY (ad-stitched `…/dash.mpd`), 1 = FALLBACK (clean `…_fallback.mpd`), used only by resiliency recovery. The timeline payload is the top-level `ssaiInfo`. | Copy `manifest, videos, drm, cdn, capabilities, playlistId` from `fallback` to the top level and remove `ssaiInfo`. `fallback` stays, because `Q` reads `e.fallback.ssaiInfo` unconditionally. | "Prefer Ad-Free Stream" (`getStreamInfo` PRIMARY → FALLBACK) |
| Ad breaks / pause / overlays | `ssaiInfo = {forecastTimeline, vendorAttributes:{breaks, nonLinearAds, pdt, sessionId}}`, parsed by `Pt`/`Ct` in chunk 30604. `nonLinearAds[].type`: `pause` → `PAUSE_AD` (overlay `pause_ad` → `PauseAdsOverlay`), `branded-content`, `ticket-stub`. | Gone with the fallback promotion. Without a fallback, `nonLinearAds` is emptied and `breaks` is kept, so chapter markers keep their stitched time base. | "Disable Ads" (Bolt non-linear ads, `SsaiInfoTimelineBuilder`) |
| Google IMA / VPAID / Brightline | Chunk 78132 (`imasdk.googleapis.com`, `pubads.g.doubleclick.net`, `pagead2.googlesyndication.com`, `/vpaid_adapter`), `cdn-media.brightline.tv` | Requests failed | — |
| Mux data | `img.litix.io` beacons | Answered empty, and blocked in `/etc/hosts` | — |

Not done: "Remove Ad Periods (keep 5.1)", which filters the stitched DASH periods from the
PRIMARY manifest by matching period durations against the fallback manifest. It would keep
5.1 audio, but it needs on-device testing first.

Useful searches when the bundle changes: `/any/playback/v1/playbackInfo`,
`e.fallback.ssaiInfo`, `_buildTimelineFromSsaiInfo`, `nonLinearAds`, `PauseAdsOverlay`.
