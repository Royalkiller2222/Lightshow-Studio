// The master show clock. When an audio track is loaded it follows the audio
// engine's position; otherwise it free-runs so the demo still animates with no
// track loaded. Everything time-based (the show engine, the beat grid, video)
// reads `time` / `beat` from here.

export class Transport {
  constructor(audio = null) {
    this.audio = audio;
    this.bpm = 126;
    this.beatOffset = 0; // seconds to the first downbeat = where bar 1 starts (from the song analysis)
    this.byHand = false; // the user set the tempo / bar 1 (so loading the same song again keeps it)
    this.playing = true; // free-run on launch so the demo is alive immediately
    this._freeTime = 0;
    this.loop = null;    // { a, b }: play this part over and over (once you're in it: whoever jumps past its end hears the rest)
    this._at = 0;        // where it was at the last update, to see it reach the loop's end
    this.held = null;    // seconds: the clock stands here, whatever plays (a video is being made, picture by picture)
    this.loopEnd = 0;    // with no track, free-run wraps here (the show's end) so it never runs dark
    this.listeners = new Set();
  }

  get hasAudio() { return !!(this.audio && this.audio.buffer); }
  get duration() { return this.hasAudio ? this.audio.duration : 0; }
  get time() { return this.held ?? (this.hasAudio ? this.audio.currentTime : this._freeTime); }
  /** Is the show moving on? */
  get running() { return this.playing || this.held != null; }
  get beat() { return ((this.time - this.beatOffset) * this.bpm) / 60; }

  update(dt) {
    if (this.playing && !this.hasAudio) this._freeTime += dt;
    const L = this.loop, at = this.hasAudio ? this.audio.position : this._freeTime, inLoop = L && this._at < L.b - 1e-3;
    this._at = at;
    if (!this.playing) return;
    if (inLoop) {
      // Round and round: jump when the sound card gets to the end (the speakers are
      // still playing the last bit), and by as much as it is past it, to stay on the beat.
      if (at >= L.b - 1e-3) this.seek(L.a + Math.min(Math.max(0, at - L.b), (L.b - L.a) / 2), 'loop');
    } else if (!this.hasAudio) {
      if (this.loopEnd > 0 && at >= this.loopEnd) this.seek(0, 'loop');
    } else if (this.audio.currentTime >= this.audio.duration - 1e-3) this.pause(); // the natural end of the song
  }

  play() {
    this.playing = true;
    if (this.hasAudio) this.audio.play();
    this._emit();
  }

  pause() {
    this.playing = false;
    if (this.hasAudio) this.audio.pause();
    this._emit();
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  stop() {
    this.playing = false;
    if (this.hasAudio) this.audio.stop();
    this._freeTime = this._at = 0; // (both clocks: the song may be about to go)
    this._emit();
  }

  /** why: 'loop' when it went round by itself (nobody jumped). */
  seek(t, why = '') {
    const clamped = this.hasAudio ? Math.max(0, Math.min(t, this.duration)) : Math.max(0, t);
    if (this.hasAudio && this.playing && clamped >= this.duration - 0.05) this.pause(); // (playing at the end would start over)
    if (this.hasAudio) this.audio.seek(clamped); else this._freeTime = clamped;
    this._at = clamped;
    this._emit(why);
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(why = '') { for (const f of this.listeners) f(this, why); }
}
