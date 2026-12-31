---
title: iPhone heard only the DJ after a failed track or an interrupted audio context
date: 2026-12-31
category: integration-issues
module: web_player
problem_type: integration_issue
component: player_audio
severity: high
symptoms:
  - On iPhone Safari the station went silent except for DJ voiceovers
  - Track fetches failed, then the mix never brought the song back
  - The music element looked as if it was playing
tags: [audio, ios, voiceover, media, range, apps1]
---

# iPhone heard only the DJ

Two separate faults produce the same symptom, because the song and the DJ
do not share an output path.

The music `#player` is captured with `createMediaElementSource` and sent
through a gain node, so iOS can duck it under the voice. The DJ
`#voiceover-el` plays as a plain `<audio>` element. Once the music element
is captured, a held or silent Web Audio graph is silence, even when
`play()` succeeds. A voiceover that has already loaded keeps talking.

## What failed on the night

The station had been playing, then track fetches failed and the DJ kept
going. The mix starts the *next* song's voiceover in the last four seconds
(`beginTail`) while the current song fades. If the next master then fails
to load, the voice is already on air and the music element is empty or
errored. `retryAudio` only ran on `error`, retried the same file, and never
skipped. A timeline miss at track end (`/broadcast` down during a restart)
left the ended song silent while that early voiceover continued.

Voiceovers are tens of kilobytes; songs are megabytes. A short media stall
hits the song first.

The live files later returned 206 again, so the fetch failures were
transient. `MediaController` answered Range requests by reading the whole
requested span into memory (`IO.binread`). An open `bytes=0-` is the whole
song, once per listener. Suffix ranges such as `bytes=-4` were ignored and
the full file was sent as 200.

## What else can make the iPhone DJ-only

iOS Safari sets `AudioContext.state` to `interrupted` after a lock, a
background tab, a call, or a route change. The player only resumed when
the state was `suspended`, so the music graph stayed held. Desktop Chrome
uses `suspended`, which is why this hid there.

## What it does now

- Resume the music context whenever it is not `running`, including
  `interrupted`, on visibility, pageshow, focus, a gesture, and
  `statechange`. A watchdog recovers a graph that stays held or muted.
- A voiceover that ends, errors, pauses, or fails to start restores the
  music gain.
- A failed song stops the early DJ drop, retries with backoff, then skips
  to the next playable segment and resyncs from `/broadcast`, falling back
  to `/airing`.
- Media Range responses stream in chunks and honour suffix ranges.

## Deploy

The live site is the Rails app on apps1, served from `public/` (PlayerPage
hashes `app.js`). Merging this repo does not ship by itself: apps1 is
updated by the server-side `push-code.sh` / `dir.sh` path, which is not in
this repository. After that deploy, listeners need a reload so the hashed
`app.js` URL changes.
