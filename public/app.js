'use strict';

const EPOCH = 2051222400000;
let _welcomeActive = true;

// The splash is a green-phosphor CRT. Without GSAP, or with reduced motion,
// it sits still.
function crtStill() {
  return !window.gsap ||
    !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// The tube's own life while the splash is up: a 2-4% dip now and then, never
// a strobe, and one slow band of refresh rolling down the glass.
function crtLife() {
  if (crtStill()) return () => {};
  const gsap = window.gsap;
  let on = true;
  (function dip() {
    if (!on) return;
    gsap.to('#welcome-flick', {
      opacity: 0.02 + Math.random() * 0.02, duration: 0.06, yoyo: true, repeat: 1,
      onComplete: () => gsap.delayedCall(0.4 + Math.random() * 2.2, dip),
    });
  })();
  const roll = gsap.to('#welcome-roll', { top: '110%', duration: 7, ease: 'none', repeat: -1 });
  return () => { on = false; roll.kill(); gsap.killTweensOf('#welcome-flick'); };
}

const IDENT_WORDS = ['dead', 'internet', 'radio.'];

// Draws the station ID flat, then remaps it through a barrel lens so the
// middle swells toward the viewer and the edges stay pinned, like glass
// bulging out.
function drawIdent(ident, canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.min(window.innerWidth * 0.86, 980);
  const h = Math.min(window.innerHeight * 0.62, w * 0.72);
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  canvas.width = W; canvas.height = H;
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;

  const flat = document.createElement('canvas');
  flat.width = W; flat.height = H;
  const f = flat.getContext('2d');
  const family = getComputedStyle(ident).fontFamily;
  const lh = H / (IDENT_WORDS.length + 0.9);
  let size = lh * 0.92;
  f.font = `500 ${size}px ${family}`;
  const widest = Math.max(...IDENT_WORDS.map((t) => f.measureText(t).width));
  if (widest > W * 0.72) size *= (W * 0.72) / widest;
  f.font = `500 ${size}px ${family}`;
  f.fillStyle = '#b0ffbf';
  f.textAlign = 'center';
  f.textBaseline = 'middle';
  IDENT_WORDS.forEach((t, i) => f.fillText(t, W / 2, H / 2 + (i - (IDENT_WORDS.length - 1) / 2) * size * 1.08));

  const src = f.getImageData(0, 0, W, H).data;
  const g = canvas.getContext('2d');
  const out = g.createImageData(W, H);
  const k = 0.28;
  for (let y = 0; y < H; y += 1) {
    const ny = (y / H) * 2 - 1;
    for (let x = 0; x < W; x += 1) {
      const nx = (x / W) * 2 - 1;
      const s = (1 + k * (nx * nx + ny * ny)) / (1 + k);
      const sx = Math.round(((nx * s + 1) / 2) * W);
      const sy = Math.round(((ny * s + 1) / 2) * H);
      if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
      const i = (y * W + x) * 4;
      const j = (sy * W + sx) * 4;
      out.data[i] = src[j]; out.data[i + 1] = src[j + 1]; out.data[i + 2] = src[j + 2]; out.data[i + 3] = src[j + 3];
    }
  }
  g.putImageData(out, 0, 0);
}

// The power-on, one breath of the beam: the ID holds at least this long.
const IDENT_HOLD_S = 0.4 + 0.45 + 2.6;

// Puts the station ID on the glass. Returns its power-off, which resolves
// once the picture has squeezed to a dot and gone.
function welcomeIdentOn(box) {
  const ident = document.getElementById('welcome-ident');
  const canvas = ident && ident.querySelector('canvas');
  if (!canvas) return () => Promise.resolve();
  drawIdent(ident, canvas);
  if (crtStill()) {
    box.style.opacity = 0;
    ident.style.opacity = 1;
    return () => { ident.style.opacity = 0; return Promise.resolve(); };
  }
  const gsap = window.gsap;
  const on = gsap.timeline()
    .to(box, { opacity: 0, duration: 0.4 })
    // The ident powers on: a hot line opens out to the full picture.
    .set(ident, { opacity: 1 })
    .fromTo(canvas, { scaleY: 0.01, scaleX: 0.85, filter: 'brightness(5)' },
      { scaleY: 1, scaleX: 1, filter: 'brightness(1)', duration: 0.45, ease: 'power3.out' })
    // It sits on the glass with a faint breathing of the beam.
    .to(canvas, { scale: 1.012, duration: 1.3, ease: 'sine.inOut', yoyo: true, repeat: -1 });
  return () => new Promise((resolve) => {
    const off = () => {
      on.kill();
      // Power off: it squeezes to a line, then to a dot, and the dot fades.
      gsap.timeline({ onComplete: resolve })
        .to(canvas, { scaleY: 0.008, filter: 'brightness(5)', duration: 0.2, ease: 'power2.in' })
        .to(canvas, { scaleX: 0.004, duration: 0.16, ease: 'power2.in' })
        .to(ident, { opacity: 0, duration: 0.35 });
    };
    const left = IDENT_HOLD_S - on.time();
    if (left > 0) gsap.delayedCall(left, off);
    else off();
  });
}

// The station's own picks lean hard on video and GIFs: the video archive
// takes about 45% of changes, Giphy 25%, Aliens 15%, and every other artwork
// shares 15%. All three play fresh clips on their own, so any may keep the screen.
const FAVOURED_SHARES = { prelinger_broll: 0.45, giphy: 0.25, aliens: 0.15 };
// The other artworks in a weighted random order, the current one left out.
function artworkOrder(skip) {
  const ids = visuals.getList().map((v) => v.id).filter((id) => !skip.includes(id));
  const restShare = 1 - Object.values(FAVOURED_SHARES).reduce((a, b) => a + b, 0);
  const rest = ids.filter((id) => !(id in FAVOURED_SHARES)).length || 1;
  const weight = (id) => FAVOURED_SHARES[id] || restShare / rest;
  // Weighted shuffle: smaller key goes first.
  return ids.map((id) => [id, -Math.log(Math.random()) / weight(id)]).sort((a, b) => a[1] - b[1]).map((p) => p[0]);
}

function randomArtwork() {
  const current = visuals.getCurrentId();
  return artworkOrder(current in FAVOURED_SHARES ? [] : [current]).some((id) => visuals.activate(id));
}

// The site opens on a random artwork, never the one it opened on last time.
function openingArtwork() {
  let last = null;
  try { last = localStorage.getItem('opening-artwork'); } catch (e) {}
  const id = artworkOrder([last]).find((x) => visuals.activate(x));
  if (!id) return;
  try { localStorage.setItem('opening-artwork', id); } catch (e) {}
}

// An empty WAV: asks the browser for sound without making any.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

function refusedIn(ms, promise) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(reject, ms))]);
}

// True when the browser lets this page play sound without a click. Both have
// to be open: the player runs through the AudioContext, so a suspended one
// plays silence even after audio.play() succeeds.
async function autoplayAllowed() {
  const Context = window.AudioContext || window.webkitAudioContext;
  let probe = null;
  let ctx = null;
  try {
    probe = new Audio(SILENCE);
    await refusedIn(1000, probe.play());
    if (!Context) return true;
    ctx = new Context();
    if (ctx.state !== 'running') await refusedIn(300, ctx.resume());
    return ctx.state === 'running';
  } catch (e) {
    return false;
  } finally {
    if (probe) probe.pause();
    if (ctx) ctx.close().catch(() => {});
  }
}

// The station's own story, typed out on the splash like a terminal.
// Empty strings are the blank lines between verses.
// A '|' marks where a line breaks on a phone, so no word is left alone.
const LORE = [
  'somewhere out there,',
  'bands that never existed',
  "are playing songs |nobody's ever heard.",
  '',
  "we're picking up their signals.",
  'transmissions from |the latent space.',
  '',
  'dead internet radio.',
];
const fitLore = (words) => words.replace(/ \|/g, window.innerWidth < 600 ? '\n' : ' ');
const LORE_CHAR_S = 0.03;
const LORE_PAUSE_S = 0.4;

// One line at a time behind a block cursor. Resolves once the last line is
// in. Without GSAP, or with reduced motion, the lines are simply there.
// It starts after the given delay, once the tube has warmed up.
function typeLore(box, delay = 0) {
  if (!box) return Promise.resolve();
  const lines = LORE.map(fitLore).map((words) => {
    const line = document.createElement('div');
    line.className = 'lore-line';
    box.append(line);
    return [line, words];
  });
  const cursor = document.createElement('span');
  cursor.className = 'lore-cursor';
  const gsap = window.gsap;
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!gsap || still) {
    lines.forEach(([line, words]) => { line.textContent = words; });
    lines.at(-1)[0].append(cursor);
    return Promise.resolve();
  }
  // The cursor holds still while it types and blinks once it waits.
  box.classList.add('typing');
  return new Promise((resolve) => {
    const tl = gsap.timeline({ delay, onComplete: () => { box.classList.remove('typing'); resolve(); } });
    lines.forEach(([line, words]) => {
      const typed = { n: 0 };
      const text = document.createTextNode('');
      tl.call(() => line.append(text, cursor))
        .to(typed, {
          n: words.length,
          duration: words.length * LORE_CHAR_S,
          ease: 'none',
          onUpdate: () => { text.data = words.slice(0, Math.round(typed.n)); },
        })
        .to({}, { duration: LORE_PAUSE_S });
    });
  });
}

// Where the browser wants a gesture first, the terminal asks for one on the
// line after the story, typed like the rest, as a real button.
function typePrompt(box) {
  if (!box) return null;
  const touch = window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const words = touch ? '> tap to tune in' : '> press any key to tune in';
  const line = document.createElement('button');
  line.type = 'button';
  line.className = 'lore-line lore-prompt';
  line.setAttribute('aria-label', touch ? 'Tap to tune in' : 'Press any key to tune in');
  const old = box.querySelector && box.querySelector('.lore-cursor');
  if (old) old.remove();
  const cursor = document.createElement('span');
  cursor.className = 'lore-cursor';
  const text = document.createTextNode('');
  line.append(text, cursor);
  box.append(line);
  if (line.focus) line.focus({ preventScroll: true });
  const gsap = window.gsap;
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!gsap || still) { text.data = words; return line; }
  box.classList.add('typing');
  const typed = { n: 0 };
  gsap.to(typed, {
    n: words.length,
    duration: words.length * LORE_CHAR_S,
    ease: 'none',
    onUpdate: () => { text.data = words.slice(0, Math.round(typed.n)); },
    onComplete: () => box.classList.remove('typing'),
  });
  return line;
}

// Longest the splash holds once the station starts, whatever the clip does.
const START_CAP_MS = 15000;

// Every start of the station runs the same way, whatever the browser
// remembers of earlier visits: the story types out, the station ID plays,
// then the music comes in. Where the browser wants a click first, the story
// types while it waits.
function showWelcome(allowed) {
  const splash = document.getElementById('welcome-splash');
  const audio = document.getElementById('welcome-audio');
  if (!splash || !audio) return;
  // Nothing plays until the station ID has.
  musicDue = false;
  const box = document.getElementById('welcome-lore');
  // Keys reach the splash from the first moment, before the prompt is typed.
  if (!allowed && splash.focus) { splash.tabIndex = -1; splash.focus({ preventScroll: true }); }
  // The tube warms up: a bright line opens to the full face, then it types.
  const tube = document.getElementById('welcome-tube');
  let warm = 0;
  if (tube && !crtStill()) {
    window.gsap.fromTo(tube, { scaleY: 0.004, scaleX: 0.7, filter: 'brightness(4)' },
      { scaleY: 1, scaleX: 1, filter: 'brightness(1)', duration: 0.55, ease: 'power3.out' });
    warm = 0.55 + 0.25;
  }
  const quiet = crtLife();
  const lore = typeLore(box, warm);
  const onAir = idents.onAir();

  let dismissed = false;
  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    quiet();
    audio.volume = 0;
    audio.pause();
    splash.classList.add('fade-out');
    _welcomeActive = false;
    setTimeout(() => {
      visuals.cancelPrewarm();
      openingArtwork();
      splash.style.display = 'none';
      if (playlist && playlist.tracks.length > 0) {
        setupAudio();
        updateTrackInfo();
      }
    }, 900);
  }

  let started = false;
  function start() {
    if (started) return;
    started = true;
    document.removeEventListener('keydown', onKey);
    // The click unlocks the clip's element, so it may play once the story ends.
    let airing = false;
    if (!allowed) {
      audio.muted = true;
      audio.src = SILENCE;
      const unlock = audio.play();
      const unlocked = () => { if (!airing) audio.pause(); audio.muted = false; };
      if (unlock && unlock.then) unlock.then(unlocked, unlocked);
      else unlocked();
    }
    unlockMusicPath();
    Promise.all([onAir, lore]).then(([{ audio: clips }]) => {
      if (dismissed) return;
      airing = true;
      setTimeout(dismiss, START_CAP_MS);
      audio.muted = false;
      const identOff = welcomeIdentOn(box);
      return idents.playClip(idents.clipName(clips), audio).then(identOff);
    }).then(dismiss);
  }

  // Any key tunes in, as a terminal would; Tab still moves focus and Escape
  // never counts as a gesture the browser will accept.
  function onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey ||
        ['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
    e.preventDefault();
    start();
  }
  if (allowed) start();
  else {
    splash.addEventListener('click', start);
    document.addEventListener('keydown', onKey);
    lore.then(() => { if (!started) typePrompt(box); });
  }
}

const LOCAL_PREVIEW_PLAYLIST = {
  epoch: EPOCH,
  tracks: [
    {
      file: '',
      durationMs: 180000,
      title: 'Buffering Memories',
      artist: 'Dead Internet Radio',
      caption: 'Dead Internet Radio — Buffering Memories',
      bpm: 80,
      key: 'A MIN',
    },
    {
      file: '',
      durationMs: 180000,
      title: 'Lost Transmissions',
      artist: 'Dead Internet Radio',
      caption: 'Dead Internet Radio — Lost Transmissions',
      bpm: 72,
      key: 'C MIN',
    },
  ],
};

let playlist = null;
let currentTrack = 0;

function currentTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

// Music leaves the element through this graph, so a held AudioContext is
// silence even while #player.play() succeeds. The DJ voice is a plain
// <audio> element and keeps talking. iOS reports that hold as "interrupted",
// not "suspended", after a lock, a call, or another app taking the route.
function audioContextHeld() {
  return !!(audioCtx && audioCtx.state !== 'running' && audioCtx.state !== 'closed');
}

function resumeAudioContext() {
  if (!audioCtx || audioCtx.state === 'running' || audioCtx.state === 'closed') return Promise.resolve();
  try {
    const resumed = audioCtx.resume();
    return resumed && resumed.then ? resumed.catch(() => {}) : Promise.resolve();
  } catch (e) {
    return Promise.resolve();
  }
}

function preferPlaybackSession() {
  try {
    if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
      navigator.audioSession.type = 'playback';
    }
  } catch (e) {}
}

function unlockMusicPath() {
  preferPlaybackSession();
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!audioCtx && Context) {
    try {
      audioCtx = new Context();
      audioCtx.addEventListener('statechange', onAudioContextState);
    } catch (e) {}
  }
  return resumeAudioContext();
}

function onAudioContextState() {
  if (listenerStopped) return;
  const audio = document.getElementById('player');
  if (audio && !audio.paused && audioContextHeld()) resumeAudioContext();
}

function voiceIsTalking() {
  const vo = document.getElementById('voiceover-el');
  return !!(vo && vo.getAttribute('src') && !vo.paused && !vo.ended);
}

let musicPathBrokenSince = 0;
let lastMusicClock = 0;
let lastMusicWall = 0;

function musicPathBroken() {
  const audio = document.getElementById('player');
  if (!audio || listenerStopped || audio.paused || !audio.getAttribute('src')) return false;
  if (audioContextHeld()) return true;
  if (musicGain && musicGain.gain.value < 0.01 && !voiceIsTalking()) return true;
  if (audioCtx && audioCtx.state === 'running') {
    const wall = Date.now();
    const clock = audioCtx.currentTime;
    const frozen = lastMusicWall && wall - lastMusicWall >= 1500 && clock - lastMusicClock < 0.05;
    lastMusicClock = clock;
    lastMusicWall = wall;
    if (frozen) return true;
  }
  return false;
}

async function recoverMusicPath() {
  const audio = document.getElementById('player');
  if (!audio || listenerStopped) return;
  preferPlaybackSession();
  if (audioContextHeld()) {
    await resumeAudioContext();
    // iOS sometimes stays silent until the context is parked and started again.
    if (audioContextHeld() && audioCtx.suspend) {
      try { await audioCtx.suspend(); } catch (e) {}
      await resumeAudioContext();
    }
  }
  if (musicGain && musicGain.gain.value < 0.01 && !voiceIsTalking()) {
    setMusicLevel(tailFor ? 0.22 : 1);
  }
}

function watchMusicPath() {
  const audio = document.getElementById('player');
  if (audio && !listenerStopped && !audio.paused && audio.getAttribute('src') && audio.readyState < 2) {
    if (!musicPathBrokenSince) musicPathBrokenSince = Date.now();
    if (Date.now() - musicPathBrokenSince >= 3000) retryAudio();
    return;
  }
  if (!musicPathBroken()) {
    musicPathBrokenSince = 0;
    return;
  }
  if (!musicPathBrokenSince) musicPathBrokenSince = Date.now();
  resumeAudioContext();
  if (Date.now() - musicPathBrokenSince >= 3000) recoverMusicPath();
}

function bindMusicPathRecovery() {
  if (bindMusicPathRecovery.done) return;
  bindMusicPathRecovery.done = true;
  const wake = () => {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    unlockMusicPath();
    const audio = document.getElementById('player');
    if (audio && !listenerStopped && audio.getAttribute('src') && !audio.paused) {
      audio.play().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('focus', wake);
  document.addEventListener('pointerdown', wake, true);
  document.addEventListener('touchstart', wake, true);
  document.addEventListener('keydown', wake, true);
  setInterval(watchMusicPath, 1000);
}

function setupAudioAnalysis() {
  if (audioAnalysisReady) return;
  const audio = document.getElementById('player');
  if (!audio || !audio.src) return;
  try {
    unlockMusicPath();
    if (!audioCtx) throw new Error('no audio context');
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    frequencyData = new Uint8Array(analyser.frequencyBinCount);
    timeData = new Uint8Array(analyser.fftSize);
    const source = audioCtx.createMediaElementSource(audio);
    musicGain = audioCtx.createGain();
    source.connect(analyser);
    analyser.connect(musicGain);
    musicGain.connect(audioCtx.destination);
    audioAnalysisReady = true;
    resumeAudioContext();
  } catch (e) {
    console.warn('Audio analysis not available:', e);
  }
}

function setupAudio(noSeek) {
  const tracks = playlist.tracks;
  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);
  if (totalMs === 0 || tracks.every((track) => !track.file)) return;

  let seekSeconds = 0;

  if (playlist.live) {
    // Shared timeline: play whatever segment covers server-now. The 500ms
    // slack stops an early 'ended' from replaying the tail of the same track.
    const now = liveNow() + 500;
    currentTrack = Math.max(0, tracks.findIndex((t) => now < t.startsAt + t.durationMs));
    currentTrack = nextPlayableTrack(currentTrack);
    seekSeconds = Math.max(0, liveNow() - tracks[currentTrack].startsAt) / 1000;
  } else if (noSeek) {
    currentTrack = 0;
  } else {
    const rawOffset = Date.now() - (playlist.epoch || EPOCH);
    const offset = ((rawOffset % totalMs) + totalMs) % totalMs;

    let cumulative = 0;
    currentTrack = 0;
    for (let index = 0; index < tracks.length; index += 1) {
      if (offset < cumulative + tracks[index].durationMs) {
        currentTrack = index;
        break;
      }
      cumulative += tracks[index].durationMs;
    }
    seekSeconds = (offset - cumulative) / 1000;
  }

  const audio = document.getElementById('player');
  audio.src = sourceFor(playlistBase + tracks[currentTrack].file);

  setupAudioAnalysis();

  if (!noSeek) {
    const applySeek = () => {
      audio.currentTime = Math.min(seekSeconds, audio.duration || seekSeconds);
    };
    if (audio.readyState >= 1) applySeek();
    else audio.addEventListener('loadedmetadata', applySeek, { once: true });
  }

  audio.removeEventListener('ended', onTrackEnd);
  audio.addEventListener('ended', onTrackEnd);
  audio.removeEventListener('timeupdate', onSegmentTime);
  audio.addEventListener('timeupdate', onSegmentTime);
  segmentLeaving = null;

  const tryPlay = (e) => {
    if (e && e.target && e.target.closest && (e.target.closest('.transport') || e.target.closest('.deck-transport') || e.target.closest('#btn-gallery'))) {
      unlockMusicPath();
      return;
    }
    audio.play().catch(() => {});
    unlockMusicPath();
    document.removeEventListener('keydown', tryPlay);
    document.removeEventListener('click', tryPlay, true);
  };

  audio.play().catch(() => {
    document.addEventListener('keydown', tryPlay);
    document.addEventListener('click', tryPlay, true);
  });

  // Joining mid-track: the DJ drop belongs to the top of the track.
  // Arriving from the tail: the DJ is already talking, and the song fades in.
  const arrived = playlist.tracks[currentTrack];
  const fromTail = arrived && tailFor === (arrived.id || arrived.file);
  if (fromTail) tailFor = null;
  if (seekSeconds < 5 || fromTail) startVoiceoverIfNeeded();
  if (fromTail) fadeMusicTo(arrived.voiceoverFile ? MUSIC_UNDER_VOICE : 1, 2.2);
  bufferNext();
}

// The next track is held in memory from the moment this one starts, so a track
// change needs nothing from the network: a slow connection, a new set landing
// or a server restart can't stop the music. Not ready in time? It streams.
// Station talk runs seconds, too short to buffer ahead of itself, so the hold
// runs through any short clips up to and including the next song.
const SONG_MS = 60000;
const ahead = new Map();
let heldUrl = '';
let cushionWait = 0;

// Everything that loads in the background waits for this. On a slow connection
// it would otherwise take the bandwidth the music is living on. That includes
// the moments before the music has a source: on open it is on its way.
const CUSHION_S = 20;
let musicDue = true;
function musicHasCushion() {
  const audio = document.getElementById('player');
  if (!audio || listenerStopped || heldUrl) return true;
  if (!audio.getAttribute('src')) return !musicDue;
  const left = (audio.duration || Infinity) - audio.currentTime - 0.5;
  const b = audio.buffered;
  if (!b) return true;
  for (let i = 0; i < b.length; i += 1) {
    if (b.start(i) <= audio.currentTime + 0.1 && b.end(i) - audio.currentTime >= Math.min(CUSHION_S, left)) return true;
  }
  return false;
}

function dropAhead(file) {
  const held = ahead.get(file);
  if (!held) return;
  if (held.abort) held.abort.abort();
  if (held.url) URL.revokeObjectURL(held.url);
  ahead.delete(file);
}

function filesAhead() {
  const tracks = playlist.tracks;
  const files = [];
  for (let step = 1; step <= tracks.length; step += 1) {
    const at = currentTrack + step;
    const next = tracks[playlist.live ? at : at % tracks.length];
    if (!next) break;
    if (next.file) files.push(playlistBase + next.file);
    if (next.durationMs >= SONG_MS) break;
  }
  return files;
}

// One download at a time, nearest first.
function bufferNext() {
  const wanted = filesAhead();
  [...ahead.keys()].filter((file) => !wanted.includes(file)).forEach(dropAhead);
  if ([...ahead.values()].some((held) => !held.url)) return;
  const file = wanted.find((candidate) => !ahead.has(candidate));
  if (!file) return;
  clearTimeout(cushionWait);
  if (!musicHasCushion()) {
    cushionWait = setTimeout(() => { if (playlist) bufferNext(); }, 2000);
    return;
  }
  const abort = new AbortController();
  const held = { url: '', abort };
  ahead.set(file, held);
  fetch(file, { signal: abort.signal, priority: 'low' })
    .then((res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.blob();
    })
    .then((blob) => {
      if (!blob || blob.size < 1) throw new Error('empty track');
      return blob;
    })
    .then((blob) => {
      if (ahead.get(file) !== held) return;
      held.url = URL.createObjectURL(blob);
      bufferNext();
    })
    .catch((err) => {
      if (ahead.get(file) !== held) return;
      console.warn('DIR preload failed:', file, err && err.message);
      dropAhead(file);
      setTimeout(() => { if (playlist) bufferNext(); }, 5000);
    });
}

function sourceFor(file) {
  if (heldUrl) URL.revokeObjectURL(heldUrl);
  const held = ahead.get(file);
  heldUrl = held ? held.url : '';
  if (heldUrl) ahead.delete(file);
  return heldUrl || file;
}

// A dropped stream comes back on its own, quietly, as often as it takes.
// After a few misses the current file is skipped so a dead mix cannot leave
// the DJ talking over silence.
const TRACK_RETRY_LIMIT = 3;
let audioRetries = 0;
let audioRetry = 0;
let listenerStopped = false;
const failedFiles = new Set();

function trackFileKey(track) {
  return track && (playlistBase + (track.file || ''));
}

function nextPlayableTrack(from) {
  if (!playlist || !playlist.tracks.length) return from;
  const tracks = playlist.tracks;
  for (let step = 0; step < tracks.length; step += 1) {
    const at = playlist.live ? from + step : (from + step) % tracks.length;
    if (playlist.live && at >= tracks.length) break;
    const track = tracks[at];
    if (track && track.file && !failedFiles.has(trackFileKey(track))) return at;
  }
  return from;
}

function skipFailedTrack() {
  const audio = document.getElementById('player');
  const failed = playlist && playlist.tracks[currentTrack];
  if (failed && failed.file) failedFiles.add(trackFileKey(failed));
  console.warn('DIR track failed, skipping', failed && (failed.title || failed.file), audio && audio.error);
  stopVoiceover();
  setMusicLevel(1);
  audioRetries = 0;
  if (playlist && playlist.live) {
    goLive(true, false);
    return;
  }
  advanceTrack(false);
}

function retryAudio() {
  const audio = document.getElementById('player');
  if (listenerStopped || !audio || !audio.getAttribute('src') || !playlist) return;
  if (!audio.error && audio.readyState >= 3) return;
  clearTimeout(audioRetry);
  audioRetry = setTimeout(() => {
    if (listenerStopped) return;
    if (audioRetries >= TRACK_RETRY_LIMIT) {
      skipFailedTrack();
      return;
    }
    if (playlist.live) {
      setupAudio();
      return;
    }
    const at = audio.currentTime;
    audio.src = audio.src;
    audio.currentTime = at;
    audio.play().catch(() => {});
  }, Math.min(8000, 1000 * 2 ** audioRetries));
  audioRetries += 1;
}

function onMusicError() {
  stopVoiceover();
  setMusicLevel(1);
  retryAudio();
}

let trackChangeInProgress = false;

function onTrackEnd() {
  const onAir = playlist && playlist.live ? playlist.tracks[currentTrack] : null;
  if (onAir && segmentLeaving === onAir.id) return;
  advanceTrack(true);
}

// The live timeline books a song only up to where its sound ends, so the next
// one comes straight in instead of after its silent tail. The timeline is
// fetched a few seconds early so the change itself waits on nothing.
const TIMELINE_AHEAD_S = 6;
let segmentLeaving = null;
let segmentRefreshed = null;

// The outgoing song fades under the DJ, and the next one fades in. No hard cut.
const CROSS_S = 4;
let tailFor = null;

function upcomingTrack() {
  if (!playlist) return null;
  const at = currentTrack + 1;
  if (playlist.live) return playlist.tracks[at] || null;
  if (!playlist.tracks.length) return null;
  return playlist.tracks[at % playlist.tracks.length];
}

function fadeMusicTo(level, seconds) {
  const audio = document.getElementById('player');
  if (musicGain && audioCtx) {
    const now = audioCtx.currentTime;
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setValueAtTime(musicGain.gain.value, now);
    musicGain.gain.linearRampToValueAtTime(level, now + seconds);
  } else if (audio) {
    audio.volume = level;
  }
}

function voiceoverIs(track) {
  if (!track || !track.voiceoverFile) return false;
  const vo = document.getElementById('voiceover-el');
  return !!(vo && vo.getAttribute('src') === playlistBase + track.voiceoverFile && !vo.paused);
}

function beginTail(next) {
  const key = next.id || next.file;
  if (tailFor === key) return;
  tailFor = key;
  fadeMusicTo(0.22, CROSS_S * 0.7);
  // The next song has to be in hand, or at least not already known dead,
  // before its DJ drop starts. Otherwise a failed mix leaves only the voice.
  if (next.voiceoverFile && !voiceoverIs(next) && !failedFiles.has(trackFileKey(next))) {
    startVoiceoverIfNeeded(next);
  }
}

function onSegmentTime() {
  if (!playlist) return;
  const onAir = playlist.tracks[currentTrack];
  const audio = document.getElementById('player');
  if (!onAir || !audio || audio.paused) return;
  const length = playlist.live ? onAir.durationMs / 1000 : audio.duration;
  if (!length || !isFinite(length)) return;
  const left = length - audio.currentTime;
  if (playlist.live && left < TIMELINE_AHEAD_S && segmentRefreshed !== onAir.id) {
    segmentRefreshed = onAir.id;
    refreshTimeline().catch(() => {});
  }
  const next = upcomingTrack();
  if (next && left < CROSS_S && left > 0.2) beginTail(next);
  if (playlist.live && left <= 0.15 && segmentLeaving !== onAir.id) {
    segmentLeaving = onAir.id;
    advanceTrack(true);
  }
}

function advanceTrack(ident) {
  if (trackChangeInProgress) return;
  if (playlist && playlist.live) {
    goLive(true, ident);
    return;
  }
  if (playlist && playlist.tracks.length < 2 && showsList.length > 1) {
    nextStation(ident);
    return;
  }
  trackChangeInProgress = true;
  try {
    currentTrack = (currentTrack + 1) % playlist.tracks.length;
    // A new track brings a new artwork, unless the listener is at the deck.
    gallery.whenQuiet(randomArtwork);
    visuals.notify('trackChange');
    updateTrackInfo();
    updatePlayBtn();
    // Same show, next track: no ident. Idents mark a change of set
    // (nextStation / selectShow / goLive when the show changes).
    const arrived = playlist.tracks[currentTrack];
    const fromTail = arrived && tailFor === (arrived.id || arrived.file);
    if (fromTail) tailFor = null;
    const audio = document.getElementById('player');
    if (!fromTail || musicGain) audio.volume = 1;
    audio.src = sourceFor(playlistBase + arrived.file);
    audio.currentTime = 0;
    audio.play().catch(() => {});
    unlockMusicPath();
    startVoiceoverIfNeeded();
    if (fromTail) fadeMusicTo(arrived.voiceoverFile ? MUSIC_UNDER_VOICE : 1, 2.2);
    bufferNext();
  } finally {
    trackChangeInProgress = false;
  }
}

function updateNowPlaying() {
  updateTrackInfo();
  gallery.markPlaying();
}

function currentShowName() {
  if (playlist && playlist.live) {
    const seg = playlist.tracks[currentTrack];
    return (seg && seg.showName) || 'D.I.R.';
  }
  if (playlist && playlist.showName) return playlist.showName;
  const show = showsList.find(s => s.id === currentShowId);
  return show ? (show.name || show.djName || '') : '';
}

function currentDjName() {
  if (playlist && playlist.live) {
    const seg = playlist.tracks[currentTrack];
    if (seg && seg.djName) return seg.djName;
  }
  if (playlist && playlist.djName) return playlist.djName;
  const show = showsList.find(s => s.id === currentShowId);
  return show ? (show.djName || '') : '';
}

function updateTrackInfo() {
  const showEl = document.querySelector('.npd-show');
  const djEl = document.querySelector('.npd-dj');
  const trackEl = document.querySelector('.npd-track');
  const artistEl = document.querySelector('.npd-artist');
  const fxArtworkEl = document.querySelector('.fx-artwork-name');
  const miniEl = document.getElementById('mini-track');

  if (showEl) showEl.textContent = currentShowName() || '—';
  if (djEl) djEl.textContent = currentDjName() || '—';

  if (!playlist) {
    if (trackEl) trackEl.textContent = '—';
    if (artistEl) artistEl.textContent = '';
    if (fxArtworkEl) fxArtworkEl.textContent = '';
    if (miniEl) miniEl.textContent = '—';
    return;
  }

    const track = playlist.tracks[currentTrack];
    if (!track) {
      if (trackEl) trackEl.textContent = '—';
      if (artistEl) artistEl.textContent = '';
      if (fxArtworkEl) fxArtworkEl.textContent = '';
      if (miniEl) miniEl.textContent = '—';
      return;
    }

    if (trackEl) trackEl.textContent = track.title || track.caption || track.file || '—';
    if (typeof votes !== 'undefined') votes.show(track);
    if (artistEl) artistEl.textContent = track.artist || 'Dead Internet Radio';
    window.dispatchEvent(new CustomEvent('dir:track', { detail: {
      title: track.title || track.caption || track.file || '—',
      artist: track.artist || 'Dead Internet Radio'
    } }));

    const visName = visuals.getCurrentName ? visuals.getCurrentName() : '';
    if (fxArtworkEl) fxArtworkEl.textContent = visName || '';

    if (miniEl) {
      const showName = currentShowName() || '—';
      const djName = currentDjName() || '—';
      const trackName = track.title || track.caption || track.file || '—';
      const artistName = track.artist || '—';
      const vName = visName || '—';
      miniEl.textContent = `SHOW: ${showName}  · DJ: ${djName}  · TRACK: ${trackName} · ${artistName}  · VISUAL: ${vName}`;
    }
}

function setupDeckRetraction() {
  const deck = document.getElementById('deck');
  if (!deck) return;
  let idleTimer;

  function expand() {
    if (cooldown) return;
    if (deck.classList.contains('ejected')) return;
    deck.classList.add('expanded');
    clearTimeout(idleTimer);
  }

  function scheduleRetract() {
    if (deck.classList.contains('ejected')) return;
    // the filter drawer hangs off the bar, so keep the bar up while it is open
    const panel = document.querySelector('.gallery-panel');
    if (panel && panel.classList.contains('open')) return;
    // the set list sits under the open bar, so the bar stays while it shows
    if (document.body.classList.contains('set-open')) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      deck.classList.remove('expanded');
      cooldown = true;
      setTimeout(() => { cooldown = false; }, 400);
    }, 600);
  }

  let cooldown = false;

  deck.addEventListener('mouseenter', expand);
  deck.addEventListener('mousemove', () => clearTimeout(idleTimer));
  deck.addEventListener('mouseleave', scheduleRetract);

  const hitZone = document.createElement('div');
  hitZone.className = 'deck-hit-zone';
  hitZone.setAttribute('aria-hidden', 'true');
  document.body.appendChild(hitZone);
  hitZone.addEventListener('mouseenter', () => {
    clearTimeout(idleTimer);
    expand();
  });

  if (!matchMedia('(hover: hover)').matches) {
    const toggle = () => {
      if (deck.classList.contains('ejected')) return;
      if (document.body.classList.contains('set-open')) return;
      if (deck.classList.contains('expanded')) deck.classList.remove('expanded');
      else expand();
    };
    deck.addEventListener('click', (e) => {
      if (e.target.closest('button, .rams-knob')) return;
      toggle();
    });
    hitZone.addEventListener('click', toggle);
    document.addEventListener('click', (e) => {
      if (e.target.closest('#deck') || deck.classList.contains('ejected')) return;
      if (document.body.classList.contains('set-open')) return;
      deck.classList.remove('expanded');
    });
  }
}

function setupLogoHover() {
  const logo = document.querySelector('.deck-logo');
  const textEl = document.querySelector('.logo-text');
  const cursorEl = document.querySelector('.logo-cursor');
  if (!logo || !textEl || !cursorEl) return;
  const fullText = 'DEAD INTERNET RADIO';
  let typingTimer;

  function typeOut() {
    clearTimeout(typingTimer);
    textEl.textContent = '';
    cursorEl.style.display = 'inline';
    let i = 0;
    function step() {
      if (i <= fullText.length) {
        textEl.textContent = fullText.slice(0, i);
        if (i > 0) textEl.classList.add('has-text');
        i++;
        typingTimer = setTimeout(step, 55);
      } else {
        cursorEl.style.display = 'none';
      }
    }
    step();
  }

  function clearText() {
    clearTimeout(typingTimer);
    textEl.textContent = '';
    textEl.classList.remove('has-text');
    cursorEl.style.display = 'none';
  }

  logo.addEventListener('mouseenter', typeOut);
  logo.addEventListener('mouseleave', clearText);
}

function stopPlayback() {
  stopVoiceover();
  const audio = document.getElementById('player');
  if (!audio) return;
  listenerStopped = true;
  audio.pause();
  audio.volume = 1;
  updatePlayBtn();
}

function togglePlay() {
  const audio = document.getElementById('player');
  if (!audio || !audio.src) return;
  if (audio.paused) {
    audio.play().catch(() => {});
    unlockMusicPath();
  } else {
    stopPlayback();
  }
  updatePlayBtn();
}

function updatePlayBtn() {
  const audio = document.getElementById('player');
  const playing = audio && !audio.paused;
  // Asked to play but no sound yet: say so instead of claiming it plays.
  const loading = playing && audio.readyState < 3;
  if (_flashActive) return;
  const led = document.getElementById('led-play');
  if (led) {
    led.classList.toggle('on', !!playing && !loading);
    led.classList.toggle('loading', !!loading);
  }
  // Swap between play and pause icons, while the lamp shows the loading state.
  const btn = document.getElementById('btn-play');
  if (btn) {
    btn.title = loading ? 'Stop loading' : playing ? 'Pause' : 'Play';
    btn.setAttribute('aria-label', loading ? 'Stop loading' : playing ? 'Pause' : 'Play');
    btn.setAttribute('aria-pressed', String(!!playing));
  }
}

function playAudio() {
  const audio = document.getElementById('player');
  if (!audio || !audio.src) return;
  audio.play().catch(() => {});
  unlockMusicPath();
}

function prevTrack() {
  stopVoiceover();
  if (!playlist) return;
  idents.stop();
  if (playlist.live) {
    goLive(false, false);  // live radio can't rewind; resync instead
    return;
  }
  currentTrack = (currentTrack - 1 + playlist.tracks.length) % playlist.tracks.length;
  visuals.notify('trackChange');
  updateTrackInfo();
  const audio = document.getElementById('player');
  audio.volume = 1;
  audio.src = playlistBase + playlist.tracks[currentTrack].file;
  audio.currentTime = 0;
  audio.play().catch(() => {});
  updatePlayBtn();
  startVoiceoverIfNeeded();
}

function nextTrack() {
  if (!playlist) return;
  idents.stop();
  advanceTrack(false);
}

// DJ voices are about 7 dB quieter than the songs, so the music drops well
// under them. iOS ignores element volume: the gain node does the work there.
const MUSIC_UNDER_VOICE = 0.25;
let voiceoverListeners = null;

function setMusicLevel(level) {
  if (musicGain) musicGain.gain.setTargetAtTime(level, audioCtx.currentTime, 0.08);
  else document.getElementById('player').volume = level;
}

function stopVoiceover() {
  if (typeof greeting !== 'undefined') greeting.stop();
  if (voiceoverListeners) voiceoverListeners.abort();
  voiceoverListeners = null;
  const vo = document.getElementById('voiceover-el');
  if (vo) {
    vo.pause();
    vo.src = '';
  }
  setMusicLevel(1);
}

function startVoiceoverIfNeeded(track) {
  if (!playlist) return;
  track = track || playlist.tracks[currentTrack];
  if (!track || !track.voiceoverFile) {
    stopVoiceover();
    return;
  }
  if (voiceoverIs(track)) {
    setMusicLevel(MUSIC_UNDER_VOICE);
    return;
  }

  const player = document.getElementById('player');
  const vo = document.getElementById('voiceover-el');
  if (!player || !vo) return;

  stopVoiceover();

  voiceoverListeners = new AbortController();
  const { signal } = voiceoverListeners;
  // Only once the voice is really there: a slow load must not sink the music.
  vo.addEventListener('playing', () => setMusicLevel(MUSIC_UNDER_VOICE), { signal });
  vo.addEventListener('ended', () => setMusicLevel(1), { signal });
  vo.addEventListener('error', () => setMusicLevel(1), { signal });
  vo.addEventListener('pause', () => setMusicLevel(1), { signal });

  vo.src = playlistBase + track.voiceoverFile;
  vo.load();
  vo.play().catch(() => setMusicLevel(1));
}

let _flashActive = false;

function flashLed(id, ms = 800) {
  const el = document.getElementById(id);
  if (!el) return;
  _flashActive = true;
  const playLed = document.getElementById('led-play');
  if (playLed) playLed.classList.remove('on', 'loading');
  el.classList.add('on');
  clearTimeout(el._flashTimer);
  el._flashTimer = setTimeout(() => {
    el.classList.remove('on');
    _flashActive = false;
    updatePlayBtn();
  }, ms);
}

function setupControls() {
  visuals.onChange = updateNowPlaying;

  document.getElementById('btn-play').addEventListener('click', () => {
    togglePlay();
  });
  const galleryBtn = document.getElementById('btn-gallery');
  galleryBtn.addEventListener('click', () => {
    gallery.toggle();
  });

  // The artwork's own dials: cutoff (5-255, rest 130), resonance (0-100, rest
  // 50) and sensitivity (0-100, rest 50, the audio input gain). They have no
  // knobs: they sit at rest unless a saved slot restores them.
  const ART_DIALS = {
    cutoff: { min: 5, max: 255, rest: 130, set: (v) => {
      window._cutoffVal = v;
      window._pixelBlockSize = Math.round(v * 0.3 + 4);
      canvasFilters.setThreshold(v);
    } },
    resonance: { min: 0, max: 100, rest: 50, set: (v) => {
      window._resonanceVal = v;
      window.soundSensitivity = v;
    } },
    sensitivity: { min: 0, max: 100, rest: 50, set: (v) => { window.audioInputGain = v; } },
  };
  function setArtDial(name, v) {
    const d = ART_DIALS[name];
    d.set(Math.max(d.min, Math.min(d.max, v)));
  }
  Object.keys(ART_DIALS).forEach((n) => setArtDial(n, ART_DIALS[n].rest));
  window._restoreCutoff = (v) => setArtDial('cutoff', v);
  window._restoreResonance = (v) => setArtDial('resonance', v);
  window._restoreStrength = (v) => canvasFilters.setStrength(v);
  window._filterStrengthVal = 100;
  gallery.bindFxUnit();

  // Slot preset knob — click or drag to change slot 1-9
  const slotKnob = document.getElementById('slot-knob');
  if (slotKnob) {
    gallery.updateSlotUI();
    (function() {
      let moved = 0;
      let dragAccum = 0;
      const DRAG_THRESHOLD = 4;
      const CLICK_THRESHOLD = 5;
      function onDown(e) {
        moved = 0;
        dragAccum = 0;
        slotKnob.setPointerCapture(e.pointerId);
        slotKnob.classList.add('dragging');
        slotKnob.addEventListener('pointermove', onMove);
        slotKnob.addEventListener('pointerup', onUp);
        slotKnob.addEventListener('pointercancel', onUp);
      }
      function onMove(e) {
        const my = e.movementY || 0;
        moved += Math.abs(my);
        if (moved > CLICK_THRESHOLD) {
          dragAccum += my;
          while (dragAccum >= DRAG_THRESHOLD) {
            gallery.nextSlot(-1);
            dragAccum -= DRAG_THRESHOLD;
          }
          while (dragAccum <= -DRAG_THRESHOLD) {
            gallery.nextSlot(1);
            dragAccum += DRAG_THRESHOLD;
          }
        }
      }
      function onUp(e) {
        slotKnob.removeEventListener('pointermove', onMove);
        slotKnob.removeEventListener('pointerup', onUp);
        slotKnob.removeEventListener('pointercancel', onUp);
        slotKnob.classList.remove('dragging');
        if (moved < CLICK_THRESHOLD) {
          gallery.nextSlot(1, true);
        }
      }
      slotKnob.addEventListener('pointerdown', onDown);
    })();
    slotKnob.addEventListener('wheel', (e) => {
      e.preventDefault();
      gallery.nextSlot(Math.sign(e.deltaY) > 0 ? -1 : 1);
    }, { passive: false });
  }

  const saveBtn = document.getElementById('btn-save-slot');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      // Save what's on screen, where the dial is.
      gallery.saveSlot(gallery.getActiveSlot());
    });
  }

  // The FX unit (filters.js) calls back on every change: keys, the FX knobs,
  // slot presets.
  canvasFilters.subscribe(() => {
    updateNowPlaying();
    window._filterStrengthVal = Math.round(canvasFilters.getWet() * 100);
    gallery.saveCurrentPreset();
  });

  const audio = document.getElementById('player');
  ['play', 'pause', 'playing', 'waiting', 'canplay', 'emptied'].forEach((e) => audio.addEventListener(e, updatePlayBtn));
  audio.addEventListener('ended', () => {
    updatePlayBtn();
    updateTrackInfo();
  });
}

function startClock() {
  document.getElementById('clock').textContent = currentTime();
  setInterval(() => {
    document.getElementById('clock').textContent = currentTime();
  }, 1000);
}

async function fetchJson(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

function isLocalPreview() {
  return location.protocol === 'file:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}

function pageDir() {
  return window.location.pathname.replace(/\/[^/]*$/, '/');
}

function apiUrl(path) {
  const port = location.port ? `:${location.port}` : '';
  const host = location.hostname;
  return `${location.protocol}//${host}${port}/api/v1${path}`;
}

// Only artworks switched on in the admin page play. No API (static deploy)
// or every artwork switched off leaves the full list in place.
async function loadActiveVisuals() {
  try {
    const active = await fetchJson(apiUrl('/visuals'), { signal: AbortSignal.timeout(3000) });
    visuals.setEnabled(active.map(v => v.slug));
    visuals.setNames(Object.fromEntries(active.filter(v => v.name).map(v => [v.slug, v.name])));
  } catch (e) {
    // Fall back to every registered artwork.
  }
}

// Server clock minus local clock, so every listener agrees on "now".
let serverOffsetMs = 0;

function liveNow() {
  return Date.now() + serverOffsetMs;
}

function liveFetchOptions() {
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
    return { signal: AbortSignal.timeout(8000) };
  }
  return undefined;
}

async function fetchLive() {
  const sent = Date.now();
  let data;
  try {
    data = await fetchJson(apiUrl('/broadcast'), liveFetchOptions());
  } catch (e) {
    console.warn('DIR broadcast failed, resyncing from airing:', e && e.message);
    data = await fetchJson(apiUrl('/airing'), liveFetchOptions());
  }
  serverOffsetMs = data.serverTime - (sent + Date.now()) / 2;
  if (!Array.isArray(data.segments) || !data.segments.length) throw new Error('dead air');
  return { live: true, tracks: data.segments };
}

// New sets and requests reach the timeline here; what's playing is left alone.
async function refreshTimeline() {
  if (!playlist || !playlist.live) return;
  const fresh = await fetchLive();
  if (!playlist || !playlist.live) return;
  const onAir = playlist.tracks[currentTrack];
  const at = fresh.tracks.findIndex((t) => onAir && t.id === onAir.id);
  if (at < 0 && onAir) fresh.tracks.unshift(onAir);
  playlist = fresh;
  currentTrack = Math.max(at, 0);
  timelineFetchedAt = Date.now();
  bufferNext();
}

function timelineCoversNow() {
  return !!(playlist && playlist.live)
    && playlist.tracks.some((t) => liveNow() + 500 < t.startsAt + t.durationMs);
}

// A segment that never finished loading has no 'ended' to move on with.
function rejoinIfStranded() {
  const audio = document.getElementById('player');
  if (!playlist || !playlist.live || listenerStopped || audio.paused || audio.readyState >= 3) return;
  const onAir = playlist.tracks[currentTrack];
  if (onAir && liveNow() > onAir.startsAt + onAir.durationMs + 1000) goLive(true, false);
}

const TIMELINE_POLL_MS = 30000;
const TIMELINE_WAIT_MS = 1500;
const TIMELINE_FRESH_MS = 10000;
let timelineFetchedAt = 0;
const LIVE_RETRY_MS = 2000;
let liveRetry = 0;

// A booked station ID clip opens with the ident; with none booked, the change
// of show does (on its opening). The set after the clip brings no second one.
function setChange(before, now) {
  if (!before || !now) return false;
  if (now.interlude) return !before.interlude;
  return !before.interlude && before.showName !== now.showName;
}

// Tune to the shared timeline (also used to resync after each segment). A
// timeline already in hand plays on after a short wait for a newer one.
async function goLive(fromTrackEnd, ident) {
  clearTimeout(liveRetry);
  let next = playlist;
  if (timelineCoversNow()) {
    if (Date.now() - timelineFetchedAt > TIMELINE_FRESH_MS) {
      await Promise.race([
        refreshTimeline().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, TIMELINE_WAIT_MS)),
      ]);
    }
    next = playlist;
  } else {
    try {
      next = await fetchLive();
    } catch (e) {
      console.warn('DIR timeline failed:', e && e.message);
      stopVoiceover();
      if (fromTrackEnd) liveRetry = setTimeout(() => goLive(true, ident), LIVE_RETRY_MS);
      return;
    }
  }
  const before = playlist && playlist.tracks ? playlist.tracks[currentTrack] : null;
  playlist = next;
  playlistBase = '';
  currentShowId = null;
  if (fromTrackEnd) gallery.whenQuiet(randomArtwork);
  visuals.notify('trackChange');
  setupAudio();
  // The live timeline resyncs after every segment; the ident plays only where
  // one set hands over to the next.
  if (ident && setChange(before, playlist.tracks[currentTrack])) idents.play();
  updateTrackInfo();
  updatePlayBtn();
}

async function loadBroadcastData() {
  // Use the Rails API whenever served over http(s). Static json fallback is
  // only for file:// previews of the exported dist/ bundle.
  if (location.protocol !== 'file:') {
    try {
      const data = await fetchLive();
      playlistBase = '';  // API returns root-absolute /media/... urls
      return data;
    } catch (e) {
      // No broadcast timeline yet; try the old single-show playlist.
    }
    try {
      const data = await fetchJson(apiUrl('/playlist'));
      playlistBase = '';
      return data;
    } catch (e) {
      // API not available (e.g. static Netlify deploy), fall back to files
    }
  }

  const bases = [pageDir(), '../dist/', '/dist/', ''];

  for (const base of bases) {
    try {
      const data = await fetchJson(base + 'playlist.json');
      playlistBase = base;
      return data;
    } catch (error) {
      if (!isLocalPreview()) throw error;
    }
  }

  return LOCAL_PREVIEW_PLAYLIST;
}

let showsList = [];
let currentShowId = null;
let playlistBase = '';
let showsBase = '';

async function loadShows() {
  if (location.protocol !== 'file:') {
    try {
      const data = await fetchJson(apiUrl('/shows'));
      if (Array.isArray(data) && data.length > 0) {
        showsList = data;
        showsBase = '';
        if (playlist && playlist.live) return;  // already tuned to the broadcast
        const initialShow = showsList.find(s => s.trackCount > 1) || showsList[0];
        return selectShow(initialShow.id, false);
      }
    } catch (e) {
      // API not available, fall back to static files
    }
  }

  const bases = [pageDir(), '../dist/', '/dist/', '../', ''];

  for (const base of bases) {
    try {
      const data = await fetchJson(base + 'shows.json');
      const shows = data.shows || [];
      if (shows.length) {
        showsList = shows;
        showsBase = base;
        const initialShow = showsList.find(s => s.trackCount > 1) || showsList[0];
        return selectShow(initialShow.id, false);
      }
    } catch (e) {
      if (!isLocalPreview()) throw e;
    }
  }

  console.warn('No shows.json found');
}

function nextStation(ident) {
  if (!showsList.length) return;
  const idx = showsList.findIndex(s => s.id === currentShowId);
  // Archive shows cycle back round to the live broadcast (API only).
  if (idx === showsList.length - 1 && !showsBase && location.protocol !== 'file:') {
    goLive(false, ident);
    return;
  }
  const next = showsList[(idx + 1) % showsList.length];
  selectShow(next.id, ident);
}

async function selectShow(showId, ident = true) {
  const show = showsList.find(s => s.id === showId);
  if (!show) return;
  clearTimeout(liveRetry);

  let newPlaylist;

  if (show.playlist) {
    const resp = await fetch(showsBase + show.playlist).catch(() => {});
    if (!resp || !resp.ok) return;
    newPlaylist = await resp.json();
    playlistBase = showsBase + show.playlist.replace(/\/[^/]+$/, '/');
  } else {
    try {
      const resp = await fetch(apiUrl(`/shows/${showId}`));
      if (!resp.ok) return;
      const showData = await resp.json();
      newPlaylist = showDataToPlaylist(showData);
      playlistBase = '';  // API returns root-absolute /media/... urls
    } catch (e) {
      return;
    }
  }

  if (!Array.isArray(newPlaylist.tracks) || !newPlaylist.tracks.length) return;

  stopVoiceover();
  const audio = document.getElementById('player');
  if (audio) {
    audio.pause();
    audio.src = '';
  }

  playlist = newPlaylist;
  currentShowId = showId;

  visuals.notify('trackChange');
  setupAudio();
  if (ident) idents.play();
  updateTrackInfo();

  unlockMusicPath();
  if (audio) {
    audio.play().catch(() => {});
  }
}

function showDataToPlaylist(showData) {
  const epoch = showData.generatedAt
    ? new Date(showData.generatedAt).getTime()
    : Date.now();
  return {
    epoch,
    showName: showData.name,
    djName: showData.djName,
    tracks: (showData.tracks || []).map((t, i) => ({
      file: t.file || '',
      durationMs: t.durationMs || 180000,
      title: t.title || `Track ${i + 1}`,
      artist: t.artist || showData.djName,
      caption: t.caption || '',
      bpm: t.bpm,
      key: t.key,
      voiceoverFile: t.voiceoverFile,
    })),
  };
}

//
// Shared wave infrastructure
//

let waveCanvas = null;
let waveCtx = null;
let waveHistory = [];
const WAVE_BARS = 140;

function initWave() {
  waveCanvas = document.getElementById('wave');
  if (waveCanvas) waveCtx = waveCanvas.getContext('2d');
}

function feedWave(amp) {
  waveHistory.push(amp);
  while (waveHistory.length > WAVE_BARS) waveHistory.shift();
}

const EQ_BARS = 24;

// Small EQ spectrum bar graph on the LED screen, driven by the FFT.
function drawWave() {
  const cv = waveCanvas;
  if (!cv || !waveCtx) return;
  const ctx = waveCtx;

  const dpr = window.devicePixelRatio || 1;
  const cw = Math.round((cv.clientWidth || 240) * dpr);
  const ch = Math.round((cv.clientHeight || 48) * dpr);
  if (cw && cv.width !== cw) cv.width = cw;
  if (ch && cv.height !== ch) cv.height = ch;

  const w = cv.width;
  const h = cv.height;
  ctx.clearRect(0, 0, w, h);

  if (!analyser || !frequencyData) return;
  analyser.getByteFrequencyData(frequencyData);

  const usable = Math.floor(frequencyData.length * 0.7); // drop near-silent highs
  const per = Math.max(1, Math.floor(usable / EQ_BARS));
  const gap = Math.max(dpr, w * 0.012);
  const barW = (w - gap * (EQ_BARS - 1)) / EQ_BARS;

  ctx.fillStyle = '#ff5a1f';
  for (let b = 0; b < EQ_BARS; b++) {
    let sum = 0;
    for (let j = 0; j < per; j++) sum += frequencyData[b * per + j] || 0;
    const v = (sum / per) / 255;              // 0..1
    const bh = Math.max(dpr, v * v * h * 0.95); // v^2 = punchier dynamics
    ctx.fillRect(b * (barW + gap), h - bh, barW, bh);
  }
}

// One loop drives the EQ on every visual (per-visual draw calls only covered 4).
let eqRaf = null;
function startEqLoop() {
  if (eqRaf) return;
  const deck = document.getElementById('deck');
  const tick = () => {
    // Only redraw when the LED screen is actually visible (deck expanded).
    if (deck && deck.classList.contains('expanded')) drawWave();
    eqRaf = requestAnimationFrame(tick);
  };
  eqRaf = requestAnimationFrame(tick);
}

let audioCtx = null;
let musicGain = null;
let analyser = null;
let frequencyData = null;
let timeData = null;
let audioAnalysisReady = false;

  async function init() {
  const preview = new URLSearchParams(location.search);
  if (preview.has('preview')) {
    document.body.classList.add('slot-preview');
    setupControls();
    visuals.artworkEnded = () => {};
    try {
      const slot = Number(preview.get('slot'));
      if (Number.isInteger(slot) && slot >= 1 && slot <= 9 && await gallery.previewSlot(preview.get('preview'), slot)) return;
    } catch (error) {}
    document.body.textContent = 'Preview unavailable';
    return;
  }
  initWave();
  startEqLoop();
  window.addEventListener('resize', initWave);
  visuals.init();
  idents.init();
  const player = document.getElementById('player');
  if (player) {
    player.addEventListener('playing', idents.loadDone);
    player.addEventListener('error', idents.loadDone);
    player.addEventListener('error', onMusicError);
    player.addEventListener('stalled', () => {
      const audio = document.getElementById('player');
      if (audio && audio.readyState < 3) retryAudio();
    });
    player.addEventListener('playing', () => {
      audioRetries = 0;
      const track = playlist && playlist.tracks[currentTrack];
      if (track) failedFiles.delete(trackFileKey(track));
    });
    player.addEventListener('play', () => { listenerStopped = false; });
  }
  gallery.init();
  // An artwork that finishes its own run hands over to another, but not
  // while the listener is adjusting things.
  visuals.artworkEnded = () => gallery.whenQuiet(() => setTimeout(randomArtwork, 0));
  // engine.next/prev/random route through visuals.activate, so this wrapper
  // (and the per-visual preset) applies to every switch, not just gallery
  // clicks. random() relies on the boolean result.
  const origActivate = visuals.activate;
  // The artwork also moves on its own on an erratic clock (bursts of fast
  // cuts, ordinary runs, long holds), besides changing with the music; it
  // still waits out the 30 s after the listener touches anything.
  // The delayed lerp points drawings skip the quick cuts: they draw to the
  // end and hand over themselves, capped at two minutes.
  let quickCut = 0;
  const artClock = gallery.erratic();
  const LINGERS = /^delayed_lerp_points/;
  const LINGER_CAP_MS = 120000;
  visuals.activate = function(id) {
    gallery.saveCurrentPreset();
    const ok = origActivate.call(visuals, id);
    if (ok) {
      clearTimeout(quickCut);
      quickCut = setTimeout(() => gallery.whenQuiet(randomArtwork), LINGERS.test(id) ? LINGER_CAP_MS : artClock());
    }
    updateTrackInfo();
    if (ok) {
      gallery.loadPreset(id);
      gallery.applyRandomSlot(id);
    }
    return ok;
  };
  // Filter set/clear wrappers live in setupControls (one layer, not two).
  updateNowPlaying();
  setupControls();
  bindMusicPathRecovery();
  gallery.saveCurrentPreset();
  setupDeckRetraction();
  setupLogoHover();

  // The timeline is asked for alongside the autoplay check and the artwork
  // list, not after them: each is a round trip to a far-off server.
  const broadcast = loadBroadcastData();
  broadcast.catch(() => {});
  const autoplay = autoplayAllowed();
  await loadActiveVisuals();
  showWelcome(await autoplay);
  tuneIn(broadcast);
}

async function tuneIn(broadcast = loadBroadcastData()) {
  setInterval(() => refreshTimeline().catch(() => {}), TIMELINE_POLL_MS);
  setInterval(rejoinIfStranded, 2000);
  try {
    playlist = await broadcast;
    if (Array.isArray(playlist.tracks) && playlist.tracks.length > 0) {
      updateTrackInfo();
      if (!_welcomeActive) {
        setupAudio();
      }
    }
  } catch (error) {
    console.warn('No playlist found');
  }

  await loadShows().catch(() => {});
  if (!document.getElementById('player').getAttribute('src')) musicDue = false;
}

document.addEventListener('DOMContentLoaded', init);
