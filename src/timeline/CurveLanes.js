// The curve lanes under a laser track (Pro): one lane per keyframed Key Effect,
// lined up with the music. Click a lane to add a keyframe, drag it to move it,
// double-click or Del to remove it. Works for the TimelinePanel it belongs to
// and reads its view (which time is where) from it.

import {
  LASER_PARAMS, PARAM_BY_KEY, keyEps, isAnimated, valueAt, setKey, removeKey, sortKeys,
} from '../laser/envelopes.js';
import { icon } from '../ui/icons.js';
import { esc, clamp } from '../ui/dom.js';
import { tc, onThemeChange } from '../ui/theme.js';
import { snapKeyU } from './snap.js';

const HIT = 7;  // px radius for grabbing a keyframe
const SLIP = 3; // px the mouse may move in a click without moving the key

export class CurveLanes {
  constructor(panel) {
    this.p = panel;
    this.focus = null; // { trackId, key } — a lane shown even when nothing in it is keyframed
    this.sel = null;   // { cue, key, k } — the selected keyframe
    this.lanes = [];   // { canvas, track, key }
    this.stale = true; // something the lanes show has changed: draw them again
    this._grid = '';
    onThemeChange(() => { this.stale = true; });
  }

  /** No keyframe is picked out any more. */
  dropKey() { if (this.sel) { this.sel = null; this.stale = true; } }
  /** …when its lane is gone (closed, Simple, another curve shown): Del must not delete what nobody sees. */
  dropHiddenKey() { if (this.sel && !this.lanes.some((l) => l.key === this.sel.key && l.track?.id === this.sel.cue.track)) this.dropKey(); }

  _specs(track) {
    const cues = this.p.engine.cues.filter((c) => c.track === track.id);
    const list = LASER_PARAMS.filter((s) => !s.noKey && (cues.some((c) => isAnimated(c, s.key)) || (this.focus?.trackId === track.id && this.focus.key === s.key)));
    return list.length ? list : [PARAM_BY_KEY.size];
  }

  html(track) {
    return this._specs(track).map((s) => `
      <div class="crv${this.focus?.trackId === track.id && this.focus.key === s.key ? ' cur' : ''}">
        <div class="crv-head" data-pick-curve="${s.key}" data-track="${track.id}" title="${esc(s.label)} keyframes for this track">${icon('diamond', 'sm')}${esc(s.label)}</div>
        <div class="crv-body"><canvas data-lane="${s.key}" data-track="${track.id}" tabindex="0" aria-label="${esc(s.label)} curve"></canvas></div>
      </div>`).join('');
  }

  /** The rows were drawn again: find the canvases. */
  collect(root, tracks) {
    this.lanes = [...root.querySelectorAll('canvas[data-lane]')].map((canvas) => ({
      canvas, track: tracks.find((t) => t.id === Number(canvas.dataset.track)), key: canvas.dataset.lane,
    }));
  }

  // ---- geometry
  _geom(canvas) { return { t: 5, b: canvas.clientHeight - 5 }; }
  _vToY(spec, v, g) { return g.b - ((clamp(v, spec.min, spec.max) - spec.min) / (spec.max - spec.min)) * (g.b - g.t); }
  _yToV(spec, y, g) { return clamp(spec.min + ((g.b - y) / ((g.b - g.t) || 1)) * (spec.max - spec.min), spec.min, spec.max); }
  _keyY(spec, k, g) { return spec.kind === 'color' ? (g.t + g.b) / 2 : this._vToY(spec, k.v, g); }

  _cueAt(trackId, t) {
    const hits = this.p.engine.cues.filter((c) => c.track === trackId && c.kind === 'laser' && t >= c.start && t <= c.start + c.duration);
    return hits.find((c) => c === this.p.selected) || hits[0] || null;
  }

  _hit(cue, key, x, y, canvas) {
    if (!isAnimated(cue, key)) return null;
    const spec = PARAM_BY_KEY[key], g = this._geom(canvas);
    let best = null, bestD = HIT * HIT;
    for (const k of cue.anim[key].keys) {
      const dx = x - this.p.x(cue.start + k.t * cue.duration), dy = y - this._keyY(spec, k, g), d = dx * dx + dy * dy;
      if (d <= bestD) { bestD = d; best = k; }
    }
    return best;
  }

  // ---- editing
  onDown(e, canvas) {
    const p = this.p, trackId = Number(canvas.dataset.track), key = canvas.dataset.lane, spec = PARAM_BY_KEY[key];
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const cue = this._cueAt(trackId, p.t(px));
    canvas.focus();
    if (!cue) { this.sel = null; return; }
    if (cue !== p.selected) p.selectCue(cue);
    this.focus = { trackId, key };
    const g = this._geom(canvas);
    let k = this._hit(cue, key, px, py, canvas);
    if (!k) {
      const u = snapKeyU(p.transport, cue, (p.t(px) - cue.start) / cue.duration, e.shiftKey);
      k = setKey(cue, key, u, spec.kind === 'color' ? valueAt(cue, key, u) : this._yToV(spec, py, g));
    }
    this.sel = { cue, key, k };
    this.stale = true;
    const follow = () => { if (!p.transport.playing) p.transport.seek(cue.start + k.t * cue.duration); };
    follow();
    p.o.onCurveChange?.(cue);
    const env = cue.anim[key];
    let moved = false;
    const gone = () => !p.engine.cues.includes(cue); // (undone while the button was down)
    const move = (ev) => {
      if (gone()) { up(); return; }
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= SLIP) return;
      moved = true;
      this.stale = true;
      k.t = snapKeyU(p.transport, cue, (p.t(ev.clientX - r.left) - cue.start) / cue.duration, ev.shiftKey);
      if (spec.kind !== 'color') k.v = this._yToV(spec, ev.clientY - r.top, g);
      sortKeys(env);
      p.o.onCurveChange?.(cue);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (gone()) { this.sel = null; return; }
      // Dropping a key onto another replaces it (one key per time).
      const eps = keyEps(cue);
      env.keys = env.keys.filter((o) => o === k || Math.abs(o.t - k.t) >= eps);
      follow();
      p.render();
      p.o.onCurveChange?.(cue);
      p.o.onEdit?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  onDblClick(e, canvas) {
    const r = canvas.getBoundingClientRect(), key = canvas.dataset.lane;
    const cue = this._cueAt(Number(canvas.dataset.track), this.p.t(e.clientX - r.left));
    const k = cue && this._hit(cue, key, e.clientX - r.left, e.clientY - r.top, canvas);
    if (k) this.remove({ cue, key, k });
  }

  remove({ cue, key, k } = this.sel || {}) {
    if (!k) return;
    removeKey(cue, key, k);
    this.sel = null;
    this.p.render();
    this.p.o.onCurveChange?.(cue);
    this.p.o.onEdit?.();
  }

  // ---- drawing
  /** Per frame, but only does something when what they show changed (the playhead is drawn over them). */
  draw() {
    const { bpm, beatOffset } = this.p.transport, grid = `${bpm}|${beatOffset}`;
    if (!this.stale && grid === this._grid) return;
    this._grid = grid;
    this.stale = false;
    for (const lane of this.lanes) this._draw(lane);
  }

  _draw({ canvas, track, key }) {
    const p = this.p, s = p.sizeCanvas(canvas);
    if (!s || !track) return;
    const { ctx, w, h } = s, spec = PARAM_BY_KEY[key], g = this._geom(canvas);
    ctx.fillStyle = tc(this.focus?.trackId === track.id && this.focus.key === key ? '--tl-lane-cur' : '--tl-lane');
    ctx.fillRect(0, 0, w, h);
    p.drawGrid(ctx, w, h, 0.5);
    for (const cue of p.engine.cues) {
      if (cue.track !== track.id) continue;
      const x0 = p.x(cue.start), x1 = p.x(cue.start + cue.duration);
      if (x1 < 0 || x0 > w) continue;
      const sel = cue === p.selected;
      ctx.fillStyle = tc('--c-laser', sel ? 0.14 : 0.06);
      ctx.fillRect(x0, 0, x1 - x0, h);
      const animated = isAnimated(cue, key);
      const a = Math.max(0, Math.floor(x0)), b = Math.min(w, Math.ceil(x1));
      if (spec.kind === 'color') {
        for (let x = a; x < b; x += 2) {
          const v = valueAt(cue, key, (p.t(x) - cue.start) / cue.duration);
          ctx.fillStyle = `rgb(${(v[0] * 255) | 0},${(v[1] * 255) | 0},${(v[2] * 255) | 0})`;
          ctx.fillRect(x, g.t + (g.b - g.t) * 0.3, 2, (g.b - g.t) * 0.4);
        }
      } else {
        ctx.strokeStyle = tc('--c-laser-hi', animated ? (sel ? 1 : 0.7) : 0.3);
        ctx.lineWidth = 1.5;
        if (!animated) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let x = a; x <= b; x += 2) {
          const y = this._vToY(spec, valueAt(cue, key, clamp((p.t(x) - cue.start) / cue.duration, 0, 1)), g);
          if (x === a) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
      }
      if (animated) {
        for (const k of cue.anim[key].keys) {
          const x = p.x(cue.start + k.t * cue.duration), y = this._keyY(spec, k, g);
          ctx.fillStyle = this.sel?.k === k ? tc('--text-1') : tc('--c-key');
          ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = tc('--tl-lane'); ctx.stroke();
        }
      }
      // clip edges
      ctx.strokeStyle = tc('--c-laser-hi', 0.25);
      ctx.beginPath(); ctx.moveTo(x0 + 0.5, 0); ctx.lineTo(x0 + 0.5, h); ctx.moveTo(x1 - 0.5, 0); ctx.lineTo(x1 - 0.5, h); ctx.stroke();
    }
    if (spec.kind !== 'color') {
      ctx.fillStyle = tc('--tl-hint');
      ctx.font = '9.5px "Segoe UI", sans-serif';
      ctx.fillText(spec.fmt(spec.max), 3, 11);
      ctx.fillText(spec.fmt(spec.min), 3, h - 3);
    }
  }
}
