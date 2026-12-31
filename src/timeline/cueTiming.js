// The "Timing" block both cue editors share: length in bars (music is counted
// in bars, not seconds), a fade in and a fade out, and the track the cue is on.

import { clamp } from '../ui/dom.js';
import { barLen } from './snap.js';

const MIN_LEN = 0.25; // seconds
const secs = (v) => (v > 0.001 ? `${v.toFixed(v < 1 ? 2 : 1).replace(/(\.\d)0$/, '$1')} s` : 'off');

export function timingHtml() {
  const fade = (k, label, title) => `<label class="prop" title="${title}"><span class="name">${label}</span><span class="ctl"><input type="range" min="0" max="4" step="0.05" data-tm="${k}" aria-label="${label}" /><span class="val" data-tmv="${k}"></span></span></label>`;
  return `
    <div class="sec">
      <div class="sec-title">Timing</div>
      <label class="prop"><span class="name">Length</span><span class="ctl"><input type="number" min="0.25" step="1" data-tm="bars" aria-label="Length in bars" style="width:64px" /><span class="muted small">bars · <span data-tmv="secs"></span></span></span></label>
      ${fade('fadeIn', 'Fade in', 'How long it takes to come up at the start')}
      ${fade('fadeOut', 'Fade out', 'How long it takes to go dark at the end')}
      <div class="prop"><span class="name">Track</span><span class="ctl"><button type="button" class="btn sm ghost trk-link" data-act="track" title="Edit this clip's track: what it plays on, mute, solo"></button></span></div>
    </div>`;
}

/** Write a cue's timing into the block (skips the field being typed in). */
export function showTiming(root, cue, transport, trackName = null) {
  const q = (s) => root.querySelector(s);
  const bars = q('[data-tm="bars"]');
  if (document.activeElement !== bars) bars.value = +(cue.duration / barLen(transport)).toFixed(2);
  q('[data-tmv="secs"]').textContent = `${cue.duration.toFixed(1)} s`;
  for (const k of ['fadeIn', 'fadeOut']) {
    const el = q(`[data-tm="${k}"]`), v = cue[k] || 0;
    el.max = String(Math.max(0.5, Math.min(8, +cue.duration.toFixed(2))));
    if (Math.abs(+el.value - v) > 1e-3) el.value = v;
    q(`[data-tmv="${k}"]`).textContent = secs(v);
  }
  if (trackName != null) q('[data-act="track"]').textContent = trackName;
}

/** A field of the block changed: apply it to every cue. False when it isn't one of ours. */
export function timingInput(el, cues, transport) {
  const k = el.dataset.tm;
  if (!k) return false;
  const v = parseFloat(el.value);
  if (!Number.isFinite(v)) return true;
  for (const c of cues) {
    if (k === 'bars') {
      if (v <= 0) continue;
      c.duration = Math.max(MIN_LEN, v * barLen(transport)); // (its fades wait for timingDone: "12" starts with a "1")
    } else if (v > 0.001) c[k] = clamp(v, 0, c.duration);
    else delete c[k];
  }
  return true;
}

/** …and now it's meant: fades that are longer than their clip end with it. */
export function timingDone(cues) {
  for (const c of cues) for (const f of ['fadeIn', 'fadeOut']) if (c[f] > c.duration) c[f] = c.duration;
}
