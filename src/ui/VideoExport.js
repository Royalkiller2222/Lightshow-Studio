// "Save as a video": makes an MP4 of the show with its song — how you show a
// show to people when the lasers aren't in the room.
//
// It isn't filmed, it is drawn: picture by picture at exactly 60 a second, at the
// video's own size, each one handed to the browser's H.264 encoder. So a slow
// computer makes the same smooth video as a fast one, only later, and light and
// sound agree to the millisecond (a real-time recorder can't promise either). Our own
// MP4 writer (media/mp4.js) puts it together, and it goes to disk while it grows
// (video-file.js). Meanwhile the 3D view shows the pictures as they are made.

import { icon } from './icons.js';
import { prefs, fmtTime } from './dom.js';
import { toast } from './overlays.js';
import { Mp4 } from '../media/mp4.js';

// bits: a second. Generous: a dark room that fills with light from one picture to
// the next is the hardest thing there is to compress, and turns to blocks at less.
export const VIDEO_SIZES = [
  { key: 'hd', label: 'HD', w: 1280, h: 720, bits: 14e6, codec: 'avc1.640020' },
  { key: 'full', label: 'Full HD', w: 1920, h: 1080, bits: 28e6, codec: 'avc1.64002A' },
  { key: '4k', label: '4K', w: 3840, h: 2160, bits: 70e6, codec: 'avc1.640034' },
];
const FPS = 60;
const KEY = 2 * FPS;         // a whole picture this often: where a player can jump to
const QUEUE = 8;             // pictures waiting for the encoder; more only costs memory
const SOUND_BITS = 192e3;
const OPUS_SKIP = 312;       // samples of silence Opus starts with (this AAC encoder has none: measured with a click)
// names of colour systems -> their numbers in the file
const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6 }, TRANSFER = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }, MATRIX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

const breathe = () => new Promise((r) => setTimeout(r, 0));
const megabytes = (n) => (n < 1e9 ? `${Math.max(1, Math.round(n / 1e6))} MB` : `${(n / 1e9).toFixed(1)} GB`);
const bytesOf = (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); return b; };

/**
 * A song as encoded sound: { kind, rate, channels, skip, setup, parts: [{ data }],
 * step (samples in each) }, or null if this PC can't. AAC, which every player
 * knows, at the song's own rate; else Opus, which only comes at 48 kHz.
 */
async function encodeSong(buffer, secs) {
  const pick = async (kind, codec, sampleRate) => { const c = { codec, sampleRate, numberOfChannels: 2, bitrate: SOUND_BITS }; return (await AudioEncoder.isConfigSupported(c).catch(() => ({}))).supported ? { kind, c } : null; };
  const how = await pick('aac', 'mp4a.40.2', buffer.sampleRate === 44100 ? 44100 : 48000) || await pick('opus', 'opus', 48000);
  if (!how) return null;
  const rate = how.c.sampleRate;
  let song = buffer;
  if (buffer.sampleRate !== rate || buffer.numberOfChannels > 2) { // some other rate: have the browser convert it
    const off = new OfflineAudioContext(2, Math.ceil(buffer.duration * rate), rate), src = off.createBufferSource();
    src.buffer = buffer; src.connect(off.destination); src.start();
    song = await off.startRendering();
  }
  const parts = [], out = { kind: how.kind, rate, channels: 2, bits: SOUND_BITS, skip: how.kind === 'aac' ? 0 : OPUS_SKIP, step: how.kind === 'aac' ? 1024 : 960, setup: null, parts };
  let failed = null;
  const enc = new AudioEncoder({ error: (e) => { failed = e; }, output: (chunk, meta) => { parts.push({ data: bytesOf(chunk) }); if (meta?.decoderConfig?.description) { const d = meta.decoderConfig.description; out.setup = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)) : new Uint8Array(d.slice(0)); } } });
  enc.configure(how.c);
  const L = song.getChannelData(0), R = song.numberOfChannels > 1 ? song.getChannelData(1) : L, n = Math.min(L.length, Math.ceil(secs * rate)), size = 9600;
  for (let i = 0; i < n && !failed; i += size) {
    const len = Math.min(size, n - i), data = new Float32Array(len * 2);
    data.set(L.subarray(i, i + len), 0);
    data.set(R.subarray(i, i + len), len);
    const piece = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: len, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / rate), data });
    enc.encode(piece);
    piece.close();
    if (enc.encodeQueueSize > 50) await breathe();
  }
  await enc.flush();
  enc.close();
  if (failed) throw failed;
  return out;
}

export class VideoExport {
  /**
   * deps: canvas, audio, transport, bridge (window.videoBridge),
   *       name() (the show's), length() (seconds it plays),
   *       arriving() (another show or song is being read: not now),
   *       begin(size) (get the show ready and draw the 3D view at { w, h }), end(),
   *       picture(t, dt) (draw the show as it is at t seconds, dt after the last one)
   */
  constructor(deps) {
    this.d = deps;
    this.job = null; // the video being made
    this.size = VIDEO_SIZES.some((s) => s.key === prefs.get('video.size')) ? prefs.get('video.size') : 'full';

    this.back = document.createElement('div');
    this.back.className = 'cmdk-back';
    this.back.hidden = true;
    this.root = document.createElement('div');
    this.root.className = 'ad';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Save the show as a video');
    this.root.hidden = true;
    this.bar = document.createElement('div');
    this.bar.className = 'rec-bar';
    this.bar.setAttribute('role', 'status');
    this.bar.innerHTML = `<span class="rec-dot"></span><b data-role="what"></b><span class="rec-line"><i data-role="line"></i></span><span class="rec-t" data-role="time"></span>
      <button type="button" class="btn sm" data-act="keep" title="Stop here and keep the video up to this point">Stop and save</button>
      <button type="button" class="btn sm ghost" data-act="drop">Cancel</button>`;
    document.body.append(this.back, this.root, this.bar);

    this.back.addEventListener('pointerdown', () => this.close());
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b?.dataset.size) { prefs.set('video.size', this.size = b.dataset.size); this.render(); this.root.querySelector(`[data-size="${this.size}"]`).focus(); }
      else if (b?.dataset.act === 'close') this.close();
      else if (b?.dataset.act === 'make') this.make();
    });
    this.bar.addEventListener('click', (e) => { const act = e.target.closest('[data-act]')?.dataset.act; if (act && this.job) this.job.stop ||= act; });
  }

  /** Can this computer do it at all? */
  static get possible() { return !!window.videoBridge && 'VideoEncoder' in window; }

  get isOpen() { return !this.root.hidden; }
  /** Making a video: nothing else may touch the show, or draw it. */
  get busy() { return !!this.job; }

  open() {
    if (this.busy || this._wait()) return;
    if (this.d.length() < 0.5) { toast('There is nothing to show yet: add a song or a clip first.'); return; }
    this.back.hidden = this.root.hidden = false;
    this.render();
    this.root.querySelector('[data-act="make"]').focus();
  }

  close() { this.back.hidden = this.root.hidden = true; }

  /** (Else it would begin with the show that is about to go.) */
  _wait() {
    if (!this.d.arriving()) return false;
    toast('One moment: a song is still being read.');
    return true;
  }

  render() {
    const size = VIDEO_SIZES.find((s) => s.key === this.size), secs = this.d.length(), song = this.d.transport.hasAudio;
    this.root.innerHTML = `
      <div class="ad-head">${icon('video')}<span class="ad-title">Save as a video</span>
        <button type="button" class="btn ghost icon sm" data-act="close" title="Close (Esc)" aria-label="Close">${icon('x', 'sm')}</button></div>
      <div class="ad-body">
        <p class="ad-p">Makes a video of the whole show${song ? ' with its song' : ''} (${fmtTime(secs, false)}), seen the way you have the 3D view now. So pick the angle you like first.</p>
        <div class="st-line"><span class="grow">Size</span><div class="seg" role="group" aria-label="Size">${VIDEO_SIZES.map((s) => `<button type="button" data-size="${s.key}" class="${s.key === '4k' ? 'pro' : ''}" aria-pressed="${s === size}" title="${s.w} × ${s.h}">${s.label}</button>`).join('')}</div></div>
        <p class="ad-p small muted">${size.w} × ${size.h}, 60 pictures a second, about ${megabytes((secs * (size.bits + SOUND_BITS)) / 8)}. How long it takes depends on this computer; smaller is quicker.${song ? '' : ' There is no song loaded, so it will be silent.'}</p>
      </div>
      <div class="ad-foot"><span class="grow"></span><button type="button" class="btn" data-act="close">Cancel</button>
        <button type="button" class="btn primary" data-act="make">${icon('video', 'sm')}Save…</button></div>`;
  }

  /** Ask for the file, then draw the show into it. */
  async make() {
    const { audio, transport, bridge, canvas } = this.d, size = VIDEO_SIZES.find((s) => s.key === this.size);
    if (this._picking || this._wait()) return; // (a double-click)
    this._picking = true;
    const file = await bridge.begin({ name: this.d.name(), ext: 'mp4' }).finally(() => { this._picking = false; });
    if (file.cancelled) return;
    if (file.error) { toast(`Can't make the video: ${file.error}.`, { kind: 'error', ms: 9000 }); return; }
    this.close();
    const secs = this.d.length(), job = this.job = { stop: null }; // stop: 'keep' or 'drop' once a button was pressed
    const before = transport.time, total = Math.max(1, Math.round(secs * FPS));
    let failed = null, enc = null, mute = false;
    document.body.classList.add('recording');
    this._show(0, secs, 'Listening…');
    try {
      transport.pause();
      const sound = transport.hasAudio ? await encodeSong(audio.buffer, secs) : null;
      mute = transport.hasAudio && !sound;
      const film = new Mp4({ video: { width: size.w, height: size.h, fps: FPS }, audio: sound });
      const write = async (bytes) => { const r = await bridge.write(bytes); if (r?.error) throw new Error(r.error); };
      const waiting = []; // finished pictures, not in the file yet
      let config = null, pictures = 0, sounds = 0;
      enc = new VideoEncoder({ error: (e) => { failed ||= e; }, output: (chunk, meta) => { waiting.push({ data: bytesOf(chunk), key: chunk.type === 'key' }); config ||= meta?.decoderConfig; } });
      enc.configure({ codec: size.codec, width: size.w, height: size.h, framerate: FPS, bitrate: size.bits, avc: { format: 'avc' }, latencyMode: 'quality' });
      /** Into the file: the pictures that are done, and the sound up to there (all: to the end). */
      const flush = async (all) => {
        const p = waiting.splice(0);
        pictures += p.length;
        const upTo = sound ? Math.min(sound.parts.length, Math.ceil((((pictures / FPS) * sound.rate) + sound.skip) / sound.step)) : 0, s = sound ? sound.parts.slice(sounds, upTo) : [];
        sounds = Math.max(sounds, upTo);
        if (p.length || (all && s.length)) await write(film.piece(p, s));
      };

      await write(film.head());
      this.d.begin(size);
      const t0 = performance.now();
      let seen = t0, n = 0;
      for (; n < total && !job.stop && !failed; n++) {
        this.d.picture(n / FPS, 1 / FPS);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(frame, { keyFrame: n % KEY === 0 });
        frame.close();
        while (enc.encodeQueueSize > QUEUE && !failed) await breathe();
        if (performance.now() - seen > 40) { // let the window show it, and react
          seen = performance.now();
          const left = n > FPS ? (((seen - t0) / n) * (total - n)) / 1000 : null;
          this._show(n / FPS, secs, 'Making the video', left);
          await breathe();
        }
        if (waiting.length >= FPS) await flush();
      }
      if (!n && !failed) job.stop = 'drop'; // stopped before the first picture: there is nothing to keep
      if (job.stop !== 'drop' && !failed) {
        this._show(n / FPS, secs, 'Finishing…');
        await enc.flush();
        await flush(true);
        const c = config.colorSpace, colour = c && PRIMARIES[c.primaries] && TRANSFER[c.transfer] && c.matrix in MATRIX ? { primaries: PRIMARIES[c.primaries], transfer: TRANSFER[c.transfer], matrix: MATRIX[c.matrix], fullRange: !!c.fullRange } : null;
        const d = config.description;
        await write(film.tail({ avcC: ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d), setup: sound?.setup, colour }));
      }
    } catch (e) { failed ||= e; }
    if (enc && enc.state !== 'closed') enc.close();
    if (failed) console.warn('The video failed:', failed);
    const r = await bridge.end({ keep: !failed && job.stop !== 'drop' });
    this.d.end();
    this.job = null;
    document.body.classList.remove('recording');
    transport.seek(before);
    if (failed || r.error) toast(`The video wasn't saved: ${failed?.message || r.error}.`, { kind: 'error', ms: 9000 });
    else if (r.cancelled) toast('No video was saved.');
    else {
      const why = `${r.moved ? ' The one it should replace is open in another program, so it got a name of its own.' : ''}${mute ? " It has no sound: this computer can't put any into a video." : ''}`;
      toast(`Saved "${r.name}" (${megabytes(r.bytes)}).${why}`, { kind: 'ok', ms: why ? 20000 : 12000, action: { label: 'Show in folder', run: () => bridge.show() } });
    }
  }

  _show(t, secs, what, left = null) {
    const el = (role) => this.bar.querySelector(`[data-role="${role}"]`);
    el('what').textContent = what;
    el('line').style.width = `${Math.min(100, (100 * t) / (secs || 1))}%`;
    el('time').textContent = left == null ? `${fmtTime(t, false)} / ${fmtTime(secs, false)}` : `${left < 90 ? `${Math.max(1, Math.round(left))} s` : `${Math.round(left / 60)} min`} left`;
  }
}
