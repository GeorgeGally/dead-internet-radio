'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');

function audioEl(id) {
  const listeners = {};
  return {
    id,
    src: '',
    paused: true,
    ended: false,
    readyState: 0,
    currentTime: 0,
    volume: 1,
    error: null,
    attrs: {},
    getAttribute(name) { return name === 'src' ? this.src || null : this.attrs[name] || null; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      listeners[type] = (listeners[type] || []).filter((held) => held !== fn);
    },
    dispatch(type) { (listeners[type] || []).forEach((fn) => fn({ type, target: this })); },
    play() { this.paused = false; this.dispatch('play'); return Promise.resolve(); },
    pause() { this.paused = true; this.dispatch('pause'); },
    load() {},
  };
}

class FakeGain {
  constructor() {
    this.gain = {
      value: 1,
      cancelScheduledValues() {},
      setValueAtTime(v) { this.value = v; },
      linearRampToValueAtTime(v) { this.value = v; },
      setTargetAtTime(v) { this.value = v; },
    };
  }
  connect() {}
}

class FakeContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 0;
    this.destination = {};
    this.listeners = [];
    FakeContext.last = this;
  }
  addEventListener(type, fn) { if (type === 'statechange') this.listeners.push(fn); }
  createAnalyser() {
    return { fftSize: 0, frequencyBinCount: 8, connect() {} };
  }
  createGain() { return new FakeGain(); }
  createMediaElementSource() { return { connect() {} }; }
  resume() {
    this.state = 'running';
    this.listeners.forEach((fn) => fn());
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    this.listeners.forEach((fn) => fn());
    return Promise.resolve();
  }
  interrupt() {
    this.state = 'interrupted';
    this.listeners.forEach((fn) => fn());
  }
}

function loadPlayer() {
  const player = audioEl('player');
  const voice = audioEl('voiceover-el');
  const els = {
    player,
    'voiceover-el': voice,
    'btn-play': { setAttribute() {}, title: '' },
    'led-play': { classList: { toggle() {}, contains: () => false } },
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: {
      visibilityState: 'visible',
      getElementById: (id) => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    },
    location: { protocol: 'http:', hostname: 'radio.test', port: '', pathname: '/' },
    window: {
      location: { pathname: '/' },
      addEventListener() {},
      dispatchEvent() {},
      AudioContext: FakeContext,
    },
    CustomEvent: class CustomEvent {
      constructor(type, init) { this.type = type; this.detail = init && init.detail; }
    },
    navigator: {},
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    AbortController,
    AbortSignal: { timeout: () => ({}) },
    requestAnimationFrame: () => 0,
    URL: { revokeObjectURL() {}, createObjectURL: () => 'blob:held' },
    visuals: { init() {}, next() {}, notify() {}, getList: () => [], getCurrentId: () => null, activate: () => true },
    canvasFilters: {},
    gallery: { init() {}, whenQuiet: (fn) => fn(), markPlaying() {} },
    idents: { init() {}, play() {}, stop() {}, loadDone() {} },
    greeting: { stop() {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(js, sandbox);
  return { sandbox, player, voice, run: (code) => vm.runInContext(code, sandbox) };
}

test('an interrupted music context is resumed; checking only suspended misses it', async () => {
  const page = loadPlayer();
  page.player.src = '/media/tracks/1';
  page.run('setupAudioAnalysis()');
  const ctx = FakeContext.last;
  ctx.interrupt();
  assert.equal(ctx.state, 'interrupted');
  assert.equal(page.run("audioCtx.state === 'suspended'"), false);
  await page.run('resumeAudioContext()');
  assert.equal(ctx.state, 'running');
});

test('a voiceover that errors or pauses brings the music back up', () => {
  const page = loadPlayer();
  page.player.src = '/media/tracks/1';
  page.run('setupAudioAnalysis()');
  page.run(`
    playlist = { live: true, tracks: [{ file: '/media/tracks/1', voiceoverFile: '/media/tracks/1/voiceover' }] };
    currentTrack = 0;
    startVoiceoverIfNeeded();
  `);
  page.voice.dispatch('playing');
  assert.equal(page.run('musicGain.gain.value'), 0.25);
  page.voice.dispatch('error');
  assert.equal(page.run('musicGain.gain.value'), 1);

  page.run('startVoiceoverIfNeeded()');
  page.voice.dispatch('playing');
  assert.equal(page.run('musicGain.gain.value'), 0.25);
  page.voice.pause();
  assert.equal(page.run('musicGain.gain.value'), 1);
});

test('a failed music load stops the DJ drop and retries instead of leaving voice-only silence', () => {
  const page = loadPlayer();
  page.player.src = '/media/tracks/2';
  page.player.error = { code: 4 };
  page.player.paused = false;
  page.run('setupAudioAnalysis()');
  page.run(`
    playlist = { live: false, tracks: [
      { file: '/media/tracks/1', voiceoverFile: '/media/tracks/1/voiceover' },
      { file: '/media/tracks/2', voiceoverFile: '/media/tracks/2/voiceover' },
    ] };
    currentTrack = 1;
    playlistBase = '';
    startVoiceoverIfNeeded();
  `);
  page.voice.paused = false;
  page.run('onMusicError()');
  assert.equal(page.voice.src, '');
  assert.equal(page.run('musicGain.gain.value'), 1);
  assert.equal(page.run('audioRetries'), 1);
});

test('after repeated track failures the player skips to the next playable file', () => {
  const page = loadPlayer();
  page.player.src = '/media/tracks/1';
  page.run(`
    playlist = { live: false, tracks: [
      { file: '/media/tracks/1', title: 'Dead' },
      { file: '/media/tracks/2', title: 'Next' },
    ] };
    currentTrack = 0;
    playlistBase = '';
    audioRetries = 3;
    skipFailedTrack();
  `);
  assert.equal(page.run('currentTrack'), 1);
  assert.equal(page.player.src, '/media/tracks/2');
});

test('the live player source resumes any held context and recovers a failed mix', () => {
  assert.match(js, /state !== 'running'/);
  assert.match(js, /visibilitychange/);
  assert.match(js, /function watchMusicPath/);
  assert.match(js, /function skipFailedTrack/);
  assert.match(js, /apiUrl\('\/airing'\)/);
  assert.doesNotMatch(js, /state === 'suspended'/);
});
