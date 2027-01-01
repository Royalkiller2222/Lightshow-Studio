// Edits the selected laser cues, in the order you'd want things:
//   what it is           a live preview, the pattern, the colour
//   move with the music  chips (Pulse, Spin, Sway…) with how much and how often
//                        (laser/moves.js), Flow for patterns that move by
//                        themselves, and the Trail that what moves leaves behind
//   size and place       the BEYOND-style Key Effects
//   timing               length in bars, fades, the track (cueTiming.js)
// The preview runs also when the song is paused, so switching a move on shows
// what it does. With several clips selected every edit goes to all of them.
//
// Keyframes are a Pro thing: there each Key Effect has a ◆ that keys it at the
// playhead, and once it has keys, editing it writes a key there (like After
// Effects; Auto-key does that for all of them). The curves are edited in the
// timeline, in lanes under the track. In Simple nothing of that shows, so a
// slider moves the whole curve instead of quietly adding a key.
// See Docs/DESIGN_DECISIONS.md "Keyframe envelopes".

import { allPatterns, patternByKey, PATTERN_GROUPS, cleanText, TEXT_MAX, DEFAULT_TEXT, frameCount, hasFlow, onPatternsChanged } from '../laser/patterns.js';
import { LASER_PARAMS, PARAM_BY_KEY, EASES, isAnimated, valueAt, setKey, clearKeys } from '../laser/envelopes.js';
import { MOVES, RATES, SOUNDS, newMove } from '../laser/moves.js';
import { CYCLE_RATES, LASER_COLORS, MAX_COLORS, defaultPalettes, newPaletteId, paletteColor } from '../laser/palettes.js';
import { LaserFrame, buildFrame, drawFrame, drawAerial, drawFront } from '../laser/frame.js';
import { laserParams } from '../show/ShowEngine.js';
import { icon } from '../ui/icons.js';
import { esc, more, hexToRgb, rgbToHex, clamp, prefs } from '../ui/dom.js';
import { snapKeyU } from './snap.js';
import { timingHtml, showTiming, timingInput, timingDone } from './cueTiming.js';

const FPS_CHOICES = [10, 12, 15, 20, 24, 25, 30, 50, 60];
const BASIC = ['size', 'brightness', 'rotZ', 'posX', 'posY'];
const ADVANCED = ['rotX', 'rotY', 'points', 'scan'];
const ROWS = ['trail', ...BASIC, ...ADVANCED];
const SOURCES = [['fixed', 'One colour'], ['mix', 'Several at once'], ['pick', 'From a palette'], ['blend', 'One into another'], ['cycle', 'Palette, on the beat']];
const MOVE_ON = [[0, 'Never'], ...CYCLE_RATES.map((r) => [r.key, r.label])];

const opt = (list, cur) => list.map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.012);

export class LaserCueView {
  /**
   * deps: transport, engine, isPro(), levels(t) (the song's sound levels),
   *       onChange() (the timeline has to be drawn again), onTint() (only a
   *       clip's looks changed), onCommit() (undo checkpoint), onDelete(cue),
   *       onDuplicate(), onPickParam(cue, key) (show its curve lane),
   *       onSelectTrack(track), onToFront(cue) (put its track above the one hiding it)
   */
  constructor(deps) {
    this.d = deps;
    this.cue = null;   // the one shown…
    this.cues = [];    // …and every selected one (edits go to all)
    this.autoKey = false;
    this.envParam = 'size';   // parameter whose curve is focused
    this._held = null;        // parameter being dragged (no live updates on it)
    this._grab = null;        // curves as they were when a slider was grabbed
    this._frame = new LaserFrame();
    this._run = 0; this._at = 0; this._tick = 0;

    this.el = document.createElement('div');
    this.el.className = 'cue-insp';
    this.el.hidden = true;
    this.el.innerHTML = this._html();
    this.$ = (s) => this.el.querySelector(s);
    this.canvas = this.$('[data-role="preview"]');
    this._wire();
  }

  // ------------------------------------------------------------------ markup
  _html() {
    const row = (key) => {
      const p = PARAM_BY_KEY[key];
      return `<div class="lp-row" data-lp="${key}">
          <button type="button" class="keybtn pro" data-key="${key}" title="Set a ${esc(p.label)} keyframe at the playhead">${icon('diamond')}</button>
          <span class="name" data-pick="${key}">${esc(p.label)}</span>
          <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" data-lpv="${key}" aria-label="${esc(p.label)}" title="Double-click to reset" /><span class="val" data-lpval="${key}"></span>
        </div>`;
    };
    const swatches = LASER_COLORS.map((c, i) => `<button type="button" class="sw" data-color="${i}" style="background:${rgbToHex(c.c)}" title="${c.name}" aria-label="${c.name}"></button>`).join('');
    return `
      <div class="lc-head">
        <canvas width="208" height="130" data-role="preview" aria-label="What this clip looks like"></canvas>
        <div class="txt">
          <div class="kicker" data-role="kicker">Laser clip</div>
          <select data-lmeta="pattern" aria-label="Pattern" title="The pattern: what the laser draws"></select>
        </div>
      </div>
      <div class="lc-covered" data-role="covered" hidden></div>
      <div class="sec">
        <label class="prop" data-role="txt-row" hidden><span class="name">Text</span><span class="ctl"><input type="text" class="lmeta-text" maxlength="${TEXT_MAX}" data-lmeta="text" spellcheck="false" aria-label="Text to draw" placeholder="${DEFAULT_TEXT}" /><span class="muted small">A–Z, 0–9</span></span></label>
        <label class="prop" data-role="fps-row" hidden><span class="name">Frame rate</span><span class="ctl"><select data-lmeta="fps" title="How fast the file's frames play">${FPS_CHOICES.map((n) => `<option value="${n}">${n} fps</option>`).join('')}</select><span class="muted small" data-role="frames"></span></span></label>
        <div class="lp-row lc-colour" data-lp="color">
          <button type="button" class="keybtn pro" data-key="color" title="Set a colour keyframe at the playhead">${icon('diamond')}</button>
          <span class="name" data-pick="color">Colour</span>
          <select data-pal="src" aria-label="Where the colour comes from">${opt(SOURCES, 'fixed')}</select>
        </div>
        <div class="sw-strip" data-role="strip">${swatches}<label class="sw any" title="Any colour"><input type="color" data-lpv="color" aria-label="Any colour" /></label></div>
        <div data-role="pal"></div>
        <p class="muted small lc-tint" data-role="tint-hint" hidden>This pattern has its own colours; the colour here tints them (white keeps them).</p>
      </div>
      <div class="sec">
        <div class="sec-title">Move with the music</div>
        <div class="mv-chips" data-role="chips">${MOVES.map((m) => `<button type="button" class="mv" data-move="${m.key}" aria-pressed="false" title="${esc(m.hint)}">${esc(m.label)}</button>`).join('')}</div>
        <div data-role="moves"></div>
        <div class="lc-trail" title="Whatever moves leaves its way behind it, fading">${row('trail')}</div>
      </div>
      <div class="sec">
        <div class="sec-title">Size and place<span class="grow"></span>
          <label class="pro small muted lc-auto" title="When on, changing any of these writes a keyframe at the playhead (ones that have keyframes always do)">Auto-key <input type="checkbox" class="switch" data-role="autokey" /></label>
        </div>
        ${BASIC.map(row).join('')}
        ${more('laser-params', ADVANCED.map(row).join(''), 'More')}
        <div class="curve-row pro">
          <span class="t" data-role="env-title"></span>
          <select data-role="env-ease" title="How the value moves between keyframes">${EASES.map((e) => `<option value="${e.key}">${esc(e.label)}</option>`).join('')}</select>
          <button type="button" class="btn sm ghost" data-act="env-clear" title="Remove its keyframes from this clip (it keeps its current value)">Clear</button>
        </div>
        <p class="muted small pro" style="margin:6px 0 0">Press ◆ to set a keyframe at the playhead. Shape the curve in the timeline, under this clip's track.</p>
      </div>
      ${timingHtml()}
      <div class="ifoot">
        <button type="button" class="btn" data-act="duplicate" title="Put a copy right behind it (Ctrl+D)">${icon('copy', 'sm')}Duplicate</button>
        <button type="button" class="btn danger" data-act="del-cue" title="Delete (Del)">${icon('trash', 'sm')}Delete</button>
      </div>`;
  }

  // ------------------------------------------------------------------ wiring
  _wire() {
    const el = this.el;
    el.addEventListener('click', (e) => this._onClick(e));
    el.addEventListener('input', (e) => { if (this.cue) this._onInput(e.target); });
    // 'change' (slider released / choice made) is the undo checkpoint.
    el.addEventListener('change', (e) => {
      const t = e.target;
      this._grab = null;
      if (t.dataset.role === 'autokey') { this.autoKey = t.checked; return; }
      if (t.dataset.tm) { timingDone(this.cues); this.refreshMeta(); }
      if (t.dataset.pal === 'palette' && this.cue) { this._pickPalette(t.value); this.$('[data-pal="palette"]')?.focus(); } // (here, not on 'input': it draws the block again)
      if (t.dataset.pal === 'every' && this.cue?.colorRef?.mode === 'mix') { this._renderPalette(this.cue); this.$('[data-pal="every"]')?.focus(); } // (colours that move on can blend)
      if (t.dataset.role === 'env-ease' && this.cue && isAnimated(this.cue, this.envParam)) {
        this.cue.anim[this.envParam].ease = t.value;
        this.d.onChange();
      }
      this.d.onCommit();
    });
    el.addEventListener('dblclick', (e) => {
      const key = e.target.dataset.lpv;
      if (!key || key === 'color' || !this.cue) return;
      this._setParam(key, laserParams()[key]);
      this._showParam(PARAM_BY_KEY[key], laserParams()[key], true);
      this._grab = null;
      this.d.onCommit();
    });
    // Don't fight the user: skip live updates on the slider being dragged.
    el.addEventListener('pointerdown', (e) => { if (e.target.dataset.lpv) { this._held = e.target.dataset.lpv; this._grab = null; } });
    window.addEventListener('pointerup', () => { this._held = null; });
    // an import / removal changes the Pattern menu
    onPatternsChanged(() => { if (this.cue) this.refresh(); });
  }

  _onClick(e) {
    if (!this.cue) return;
    const at = (attr) => e.target.closest(`[data-${attr}]`)?.dataset[attr];
    let k;
    if ((k = at('color')) !== undefined) { this._setColor(LASER_COLORS[+k].c); this.d.onCommit(); return; }
    if ((k = at('move'))) { this._toggleMove(k); return; }
    if ((k = at('dir'))) { this._turnRound(k); return; }
    if ((k = at('swatch')) !== undefined && this.cue.colorRef) { this._each((c) => { if (c.colorRef) c.colorRef.index = +k; }); this._paletteEdited(true); this.$(`[data-swatch="${k}"]`)?.focus(); return; }
    if ((k = at('swatchof')) !== undefined && this.cue.colorRef) { this._pickOfMix(+k); this.$(`[data-swatchof="${k}"]`)?.focus(); return; }
    if ((k = at('swatchto')) !== undefined && this.cue.colorRef) { this._each((c) => { if (c.colorRef) c.colorRef.to = +k; }); this._paletteEdited(true); this.$(`[data-swatchto="${k}"]`)?.focus(); return; }
    if ((k = at('key'))) { this._keyParam(k); return; }
    if ((k = at('pick')) && this.d.isPro()) { this._pickParam(k); return; }
    const act = at('act');
    if (act?.startsWith('pal-')) { if (this.cue.colorRef) this._paletteAction(act); return; }
    if (act === 'del-cue') this.d.onDelete(this.cue);
    else if (act === 'duplicate') this.d.onDuplicate();
    else if (act === 'env-clear') this._clearEnvelope();
    else if (act === 'track') this.d.onSelectTrack(this.d.engine.trackOf(this.cue));
    else if (act === 'to-front') { this.d.onToFront(this.cue); this._showCovered(this.cue); }
  }

  _onInput(el) {
    if (timingInput(el, this.cues, this.d.transport)) { showTiming(this.el, this.cue, this.d.transport); this.d.onChange(); return; }
    if (el.dataset.pal) { this._onPaletteInput(el); return; }
    if (el.dataset.palCol) { this._onPaletteColor(el); return; }
    if (el.dataset.lmeta) { this._onMeta(el); return; }
    if (el.dataset.mv) { this._onMoveInput(el); return; }
    if (el.dataset.flow) { const s = Math.sign(this.cue.params.flow) || 1, v = parseFloat(el.value); this._each((c) => { c.params.flow = s * v; }); this._flowText(); return; }
    const key = el.dataset.lpv;
    if (key === 'color') this._setColor(hexToRgb(el.value));
    else if (key) this._setParam(key, parseFloat(el.value));
  }

  _each(fn) { for (const c of this.cues) fn(c); }

  // ----------------------------------------------------------------- showing
  /** Show `cue`; others: the rest of the selected laser cues. */
  show(cue, others = []) {
    if (cue !== this.cue) { this._run = 0; this._grab = null; }
    this.cue = cue;
    this.cues = cue ? [cue, ...others.filter((c) => c !== cue)] : [];
    this.el.hidden = !cue;
    if (!cue) return;
    if (!isAnimated(cue, this.envParam)) {
      const anim = LASER_PARAMS.find((p) => isAnimated(cue, p.key));
      if (anim) this.envParam = anim.key;
    }
    this.refresh();
  }

  /** Read the cue again (keys edited in the timeline, undo, Simple/Pro…). */
  refresh() {
    const cue = this.cue;
    if (!cue) return;
    const n = this.cues.length;
    this.$('[data-role="kicker"]').textContent = n > 1 ? `${n} clips, changed together` : 'Laser clip';
    this._patternOptions(cue);
    this.$('[data-lmeta="pattern"]').value = cue.pattern;
    this.$('[data-role="autokey"]').checked = this.autoKey;
    this._patternRows(cue);
    const u = this._cueU(cue);
    for (const key of ROWS) this._showParam(PARAM_BY_KEY[key], valueAt(cue, key, u), true);
    this._colorHex ||= '-';
    this._showColor(valueAt(cue, 'color', u), true);
    this._markRows(cue);
    this._renderPalette(cue);
    this._renderMoves(cue);
    this._showCovered(cue);
    this.refreshMeta();
  }

  /** The clip was moved or resized in the timeline. */
  refreshMeta() {
    if (this.cue) showTiming(this.el, this.cue, this.d.transport, this.d.engine.trackOf(this.cue)?.name ?? '—');
  }

  /** The Pattern menu, grouped like the library; rebuilt when imports change. */
  _patternOptions(cue) {
    const pats = allPatterns();
    const sig = pats.map((p) => p.key + ':' + p.label).join('|') + (patternByKey(cue.pattern) ? '' : '#' + cue.pattern);
    if (sig === this._patSig) return;
    this._patSig = sig;
    this.$('[data-lmeta="pattern"]').innerHTML = PATTERN_GROUPS.map((g) => {
      const list = pats.filter((p) => (p.group || 'graphics') === g.key);
      return list.length ? `<optgroup label="${esc(g.label)}">${opt(list.map((p) => [p.key, p.label]))}</optgroup>` : '';
    }).join('') + (patternByKey(cue.pattern) ? '' : `<option value="${esc(cue.pattern)}">${esc(cue.pattern)} (missing)</option>`);
  }

  /** Text row (Text pattern), Frame rate row (animated import), tint hint. */
  _patternRows(cue) {
    const pat = patternByKey(cue.pattern);
    const txt = this.$('[data-lmeta="text"]');
    this.$('[data-role="txt-row"]').hidden = !pat?.text;
    if (pat?.text && document.activeElement !== txt) txt.value = cue.text ?? DEFAULT_TEXT;
    const n = pat ? frameCount(pat) : 1;
    this.$('[data-role="fps-row"]').hidden = n < 2;
    if (n > 1) {
      const fps = cue.fps || pat.fps || 30;
      const sel = this.$('[data-lmeta="fps"]');
      if (![...sel.options].some((o) => +o.value === fps)) sel.insertAdjacentHTML('beforeend', `<option value="${fps}">${fps} fps</option>`);
      sel.value = String(fps);
      this.$('[data-role="frames"]').textContent = `${n} frames · ${(n / fps).toFixed(1)} s loop`;
    }
    this.$('[data-role="tint-hint"]').hidden = !pat?.colored || !!cue.colorRef;
  }

  /** Say so when another clip hides this one. */
  _showCovered(cue) {
    const by = this.cues.length === 1 ? this.d.engine.coveredBy(cue) : null;
    const track = by && this.d.engine.trackOf(by);
    const sig = by ? `${by.id}|${by.pattern}|${track?.name}` : '';
    if (sig === this._coveredSig) return;
    this._coveredSig = sig;
    const box = this.$('[data-role="covered"]');
    box.hidden = !by;
    if (by) {
      const other = track && track !== this.d.engine.trackOf(cue);
      box.innerHTML = `${icon('warning', 'sm')}<div>You don't see this one: <b>${esc(patternByKey(by.pattern)?.label || by.pattern)}</b>${other ? ` on the track above, <b>${esc(track.name)}</b>,` : ''} plays over it.${other ? '<button type="button" class="btn sm" data-act="to-front">Bring to the front</button>' : ''}</div>`;
    }
  }

  // ----------------------------------------------------------------- pattern
  _onMeta(el) {
    const cue = this.cue, k = el.dataset.lmeta;
    if (k === 'pattern') {
      const pat = patternByKey(el.value);
      this._each((c) => {
        // switching to a pattern with its own colours: start white so they show
        if (pat?.colored && !patternByKey(c.pattern)?.colored && !c.colorRef && !isAnimated(c, 'color')) c.params.color = [1, 1, 1];
        c.pattern = el.value;
      });
      this.refresh();
    } else if (k === 'text') { this._each((c) => { c.text = cleanText(el.value); }); this._patternRows(cue); }
    else if (k === 'fps') { this._each((c) => { c.fps = clamp(parseInt(el.value, 10) || 30, 1, 120); }); this._patternRows(cue); }
    this.d.onChange();
  }

  // ------------------------------------------------------------------- moves
  _renderMoves(cue) {
    const on = cue.moves || {}, pat = patternByKey(cue.pattern);
    for (const b of this.el.querySelectorAll('[data-move]')) b.setAttribute('aria-pressed', String(!!on[b.dataset.move]));
    const dirBtn = (key, back) => `<button type="button" class="btn ghost icon sm" data-dir="${key}" title="The other way round" aria-label="The other way round">${icon(back ? 'undo' : 'redo', 'sm')}</button>`;
    const flow = hasFlow(pat) ? `<div class="mv-row" title="How fast the pattern itself moves"><span class="name">Flow</span>
        <input type="range" min="0" max="4" step="0.25" value="${Math.abs(cue.params.flow || 0)}" data-flow="speed" aria-label="Flow" /><span class="mv-end"><span class="val" data-role="flow-val"></span>${dirBtn('flow', cue.params.flow < 0)}</span></div>` : '';
    this.$('[data-role="moves"]').innerHTML = flow + MOVES.filter((m) => on[m.key]).map((m) => {
      const v = on[m.key];
      const amount = m.noAmount ? '' : `<input type="range" min="0.05" max="1" step="0.05" value="${v.amount}" data-mv="${m.key}" data-f="amount" aria-label="${m.label}: how much" title="How much" />`;
      const often = m.sound ? `<select data-mv="${m.key}" data-f="to" aria-label="What it follows">${opt(SOUNDS.map((s) => [s.key, s.label]), v.to)}</select>`
        : !m.rates ? '' : `<select data-mv="${m.key}" data-f="every" aria-label="${m.label}: how often" title="How often">${opt(RATES.filter((r) => m.rates.includes(r.key)).map((r) => [r.key, m.everyLabel ? `${m.everyLabel} ${r.label[0].toLowerCase()}${r.label.slice(1)}` : r.label]), v.every)}</select>`;
      return `<div class="mv-row${m.noAmount ? ' wide' : ''}" title="${esc(m.hint)}"><span class="name">${esc(m.short || m.label)}</span>${amount}<span class="mv-end">${often}${m.dir ? dirBtn(m.key, v.dir < 0) : ''}</span></div>`;
    }).join('');
    this._flowText();
  }

  _flowText() {
    const el = this.$('[data-role="flow-val"]');
    if (el) el.textContent = PARAM_BY_KEY.flow.fmt(Math.abs(this.cue.params.flow || 0));
  }

  /** (Ctrl+K) the same as clicking a chip / a colour, moving the Trail slider, choosing "Several at once". */
  toggleMove(key) { if (this.cue) this._toggleMove(key); }
  toggleTrail() {
    if (!this.cue) return;
    const v = valueAt(this.cue, 'trail', this._cueU(this.cue)) > 0.02 ? 0 : 0.5;
    this._grab = null; this._setParam('trail', v); this._grab = null;
    this._showParam(PARAM_BY_KEY.trail, v, true);
    this.d.onCommit();
  }
  mixColours() { if (this.cue) { this._onPaletteInput({ dataset: { pal: 'src' }, value: 'mix' }); this.d.onCommit(); } }
  pickColor(i) { if (this.cue) { this._setColor(LASER_COLORS[i].c); this.d.onCommit(); } }

  _toggleMove(key) {
    const off = !!this.cue.moves?.[key];
    this._each((c) => {
      const m = { ...(c.moves || {}) };
      if (off) delete m[key]; else m[key] ||= newMove(key);
      if (Object.keys(m).length) c.moves = m; else delete c.moves;
    });
    this._renderMoves(this.cue);
    this.d.onTint();
    this.d.onCommit();
  }

  _onMoveInput(el) {
    const { mv, f } = el.dataset;
    const v = f === 'to' ? el.value : parseFloat(el.value);
    this._each((c) => { if (c.moves?.[mv]) c.moves[mv][f] = v; });
  }

  /** Spin / Flow the other way. */
  _turnRound(key) {
    if (key === 'flow') { const v = -(this.cue.params.flow || 1); this._each((c) => { c.params.flow = v; }); }
    else { const d = this.cue.moves[key].dir === -1 ? 1 : -1; this._each((c) => { if (c.moves?.[key]) c.moves[key].dir = d; }); }
    this._renderMoves(this.cue);
    this.el.querySelector(`[data-dir="${key}"]`)?.focus();
    this.d.onCommit();
  }

  // ------------------------------------------------------------------ colour
  _setColor(v) {
    this._each((c) => {
      if (this.d.isPro() && c === this.cue && (isAnimated(c, 'color') || this.autoKey)) this._writeKey('color', v);
      else { if (c.anim?.color) delete c.anim.color; c.params.color = [...v]; }
      c.colorRef = null;
    });
    if (this.$('[data-pal="src"]').value !== 'fixed') { this._renderPalette(this.cue); this._patternRows(this.cue); }
    this._showColor(v, true);
    this.d.onTint();
  }

  _showColor(v, force = false) {
    if (this.cue.colorRef) v = null; // the palette's swatches say it
    const el = this.$('[data-lpv="color"]');
    if (!v && this._colorHex) { this._colorHex = ''; for (const b of this.el.querySelectorAll('[data-color]')) b.setAttribute('aria-pressed', 'false'); this.$('.sw.any').classList.remove('on'); }
    if (!v || (!force && document.activeElement === el && this._held === 'color')) return;
    const hex = rgbToHex(v);
    if (hex === this._colorHex && !force) return;
    this._colorHex = hex;
    if (document.activeElement !== el) el.value = hex;
    let known = false;
    for (const b of this.el.querySelectorAll('[data-color]')) {
      const on = near(LASER_COLORS[+b.dataset.color].c, v);
      known ||= on;
      b.setAttribute('aria-pressed', String(on));
    }
    const any = this.$('.sw.any');
    any.classList.toggle('on', !known);
    any.style.setProperty('--sw', hex);
  }

  /** Which colours of its palette a mix is made of (at least one stays). */
  _ofMix(ref, n) { const of = (ref.of?.length ? ref.of : Array.from({ length: n }, (_, i) => i)).filter((i) => i < n); return of.length ? of : [0]; }
  _pickOfMix(i) {
    const n = this.d.engine.paletteById(this.cue.colorRef.palette)?.colors.length || 1, now = this._ofMix(this.cue.colorRef, n), of = now.includes(i) ? now.filter((x) => x !== i) : [...now, i];
    if (!of.length) return;
    this._each((c) => { if (c.colorRef?.mode === 'mix') c.colorRef.of = [...of]; });
    this._paletteEdited(true);
  }

  /**
   * One colour, several colours of a palette at the same time, one of them, one
   * turning into another while the clip lasts, or a palette stepping on the beat.
   * Also edits the chosen palette (name, colours) — palettes belong to the
   * show, so every cue using one changes with it.
   */
  _renderPalette(cue) {
    const box = this.$('[data-role="pal"]');
    const ref = cue.colorRef;
    const pal = ref && this.d.engine.paletteById(ref.palette);
    this.$('[data-key="color"]').disabled = !!pal; // (a palette colour can't be keyframed)
    this.$('[data-pal="src"]').value = pal ? ref.mode : 'fixed';
    if (!pal) { box.innerHTML = ''; return; }
    const row = (label, ctl) => `<label class="prop"><span class="name">${label}</span><span class="ctl">${ctl}</span></label>`;
    const n = pal.colors.length, cur = ref.index % n; // the chosen colour, or where a cycle starts
    let html = row('Palette', `<select data-pal="palette" aria-label="Palette">${opt([...this.d.engine.palettes.map((p) => [p.id, p.name]), ['__new', 'New palette…']], pal.id)}</select>`);
    const swatches = (attr, on, label, title) => `<div class="pal-swatches" role="group" aria-label="${label}">${pal.colors.map((c, i) => `<button type="button" class="pal-sw${i === on ? ' on' : ''}" data-${attr}="${i}" style="background:${rgbToHex(c)}" title="${title}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>`;
    if (ref.mode === 'blend') {
      const line = (label, ctl) => `<div class="prop"><span class="name">${label}</span><span class="ctl">${ctl}</span></div>`; // (not a <label>: a click beside a swatch would press it)
      html += line('Starts as', swatches('swatch', cur, 'Colour it starts as', 'Start as this colour')) + line('Turns into', swatches('swatchto', (ref.to ?? 0) % n, 'Colour it turns into', 'Turn into this colour'));
    } else if (ref.mode === 'mix') {
      const of = this._ofMix(ref, n);
      html += `<div class="pal-swatches" role="group" aria-label="Colours in the mix">${pal.colors.map((c, i) => `<button type="button" class="pal-sw${of.includes(i) ? ' on' : ''}" data-swatchof="${i}" aria-pressed="${of.includes(i)}" style="background:${rgbToHex(c)}" title="${of.includes(i) ? 'In the mix: click to leave it out' : 'Click to add it to the mix'}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>`;
      html += row('Move on', `<select data-pal="every" aria-label="How often the colours move on to the next beam" title="The colours move on from beam to beam">${opt(MOVE_ON, ref.every)}</select>`);
      if (ref.every) html += row('Blend', `<input type="checkbox" class="switch" data-pal="fade" ${ref.fade ? 'checked' : ''} /><span class="muted small">fade from colour to colour</span>`);
    } else html += swatches('swatch', cur, ref.mode === 'cycle' ? 'Colour it starts on' : 'Palette colour', ref.mode === 'cycle' ? 'Start on this colour' : 'Use this colour');
    if (ref.mode === 'cycle') {
      html += row('Changes', `<select data-pal="every" aria-label="How often the colour changes">${opt(CYCLE_RATES.map((r) => [r.key, r.label]), ref.every)}</select>`);
      html += row('Blend', `<input type="checkbox" class="switch" data-pal="fade" ${ref.fade ? 'checked' : ''} /><span class="muted small">fade from colour to colour</span>`);
    }
    const users = this.d.engine.paletteUsers(pal.id).length;
    const edit = `
      <label class="prop"><span class="name">Name</span><span class="ctl"><input type="text" data-pal="name" value="${esc(pal.name)}" spellcheck="false" aria-label="Palette name" /></span></label>
      <div class="pal-edit-cols">${pal.colors.map((c, i) => `<input type="color" value="${rgbToHex(c)}" data-pal-col="${i}" aria-label="Palette colour ${i + 1}" />`).join('')}</div>
      <div class="pal-edit-btns">
        <button type="button" class="btn sm" data-act="pal-add" ${n >= MAX_COLORS ? 'disabled' : ''}>${icon('plus', 'sm')}Add colour</button>
        <button type="button" class="btn sm ghost" data-act="pal-pop" ${n <= 1 ? 'disabled' : ''}>Remove last</button>
        <span class="grow"></span>
        <button type="button" class="btn sm ghost danger" data-act="pal-delete" title="Delete this palette — clips using it keep their current colour" aria-label="Delete this palette">${icon('trash', 'sm')}</button>
      </div>
      <p class="muted small" style="margin:4px 0 0">Used by ${users} laser clip${users === 1 ? '' : 's'}; changing it changes all of them.</p>`;
    box.innerHTML = `${html}<details class="more always pal-edit" data-more="palette-edit"${prefs.get('more.palette-edit', false) ? ' open' : ''}><summary>${icon('chev-right', 'sm')}Edit palette</summary><div class="more-body">${edit}</div></details>`;
  }

  /** A palette control changed. */
  _onPaletteInput(el) {
    const cue = this.cue, engine = this.d.engine, k = el.dataset.pal;
    if (k === 'src') {
      if (el.value === 'fixed') {
        // Keep showing the colour it had, now as the cue's own colour.
        this._each((c) => {
          const v = c.colorRef && paletteColor(engine.palettes, { ...c.colorRef, mode: 'pick', index: c.colorRef.of?.[0] ?? c.colorRef.index });
          if (v) { c.params.color = v; if (c.anim?.color) delete c.anim.color; }
          c.colorRef = null;
        });
      } else {
        if (!engine.palettes.length) engine.palettes.push(...defaultPalettes());
        const first = cue.colorRef?.palette || engine.palettes[0].id;
        this._each((c) => { c.colorRef = { ...(c.colorRef || { palette: first, index: 0, every: 1, fade: false }), mode: el.value }; if (el.value === 'blend') c.colorRef.to ??= c.colorRef.index + 1; if (el.value === 'mix') c.colorRef.every = 0; else c.colorRef.every ||= 1; }); // (into the next one, to begin with; a mix stands still)
      }
      this._paletteEdited(false);
      return;
    }
    const ref = cue.colorRef, pal = ref && engine.paletteById(ref.palette);
    if (!pal) return;
    const all = (change) => this._each((c) => { if (c.colorRef) Object.assign(c.colorRef, change); });
    if (k === 'every') { all({ every: parseFloat(el.value) }); this.d.onTint(); }
    else if (k === 'fade') { all({ fade: el.checked }); this.d.onTint(); }
    else if (k === 'name') { const v = el.value.trim(); if (v) { pal.name = v; const o = this.$(`[data-pal="palette"] option[value="${pal.id}"]`); if (o) o.textContent = v; } }
  }

  /** Another palette for these clips. */
  _pickPalette(id) {
    const engine = this.d.engine, pal = engine.paletteById(this.cue.colorRef?.palette);
    if (!pal) return;
    if (id === '__new') {
      // Starts as a copy of the one you were on, so there's something to tweak.
      id = newPaletteId(engine.palettes);
      engine.palettes.push({ id, name: `Palette ${engine.palettes.length + 1}`, colors: pal.colors.map((c) => [...c]) });
      prefs.set('more.palette-edit', true); // open the editor for the new one
    }
    this._each((c) => { if (c.colorRef) c.colorRef.palette = id; });
    this._paletteEdited(false);
  }

  /** Palette colour picker moved (live); the 'change' event commits. */
  _onPaletteColor(el) {
    const pal = this.cue.colorRef && this.d.engine.paletteById(this.cue.colorRef.palette);
    if (!pal) return;
    const i = +el.dataset.palCol;
    pal.colors[i] = hexToRgb(el.value);
    for (const sw of this.el.querySelectorAll(`[data-swatch="${i}"], [data-swatchto="${i}"]`)) sw.style.background = el.value;
    this.d.onTint();
  }

  _paletteAction(act) {
    const engine = this.d.engine, pal = engine.paletteById(this.cue.colorRef.palette);
    if (!pal) return;
    if (act === 'pal-add' && pal.colors.length < MAX_COLORS) pal.colors.push([...pal.colors[pal.colors.length - 1]]);
    else if (act === 'pal-pop' && pal.colors.length > 1) pal.colors.pop();
    else if (act === 'pal-delete') engine.removePalette(pal.id); // cues using it fall back to their own colour
    else return;
    this._paletteEdited(true);
  }

  /** After a palette change; `commit` = undo step now. */
  _paletteEdited(commit) {
    this._renderPalette(this.cue);
    this._patternRows(this.cue);
    this._showColor(valueAt(this.cue, 'color', this._cueU(this.cue)), true);
    this.d.onTint();
    if (commit) this.d.onCommit();
  }

  // -------------------------------------------------------------- parameters
  /** Cue-local time (0..1) of the playhead, clamped to the cue. */
  _cueU(cue) { return clamp((this.d.transport.time - cue.start) / (cue.duration || 1), 0, 1); }

  /**
   * Where an edit / ◆ press puts its key: exactly at the playhead while paused
   * (so the control shows what you set), on the half-beat grid while playing —
   * tap ◆ on the beat, and a slider drag records at most one key per half-beat
   * instead of one per frame.
   */
  _keyU(cue) {
    const u = this._cueU(cue);
    return this.d.transport.playing ? snapKeyU(this.d.transport, cue, u) : u;
  }

  _writeKey(key, v) {
    const cue = this.cue, was = isAnimated(cue, key);
    setKey(cue, key, this._keyU(cue), v);
    this.envParam = key;
    this._markRows(cue);
    if (!was) this.d.onPickParam(cue, key); // a new curve: open its lane
    this.d.onChange();
  }

  _setParam(key, v) {
    const cue = this.cue, spec = PARAM_BY_KEY[key];
    // a curve moves as a whole, from where it was when the slider was grabbed
    this._grab ||= { from: valueAt(cue, key, this._cueU(cue)), keys: new Map(this.cues.filter((c) => isAnimated(c, key)).map((c) => [c, c.anim[key].keys.map((k) => k.v)])) };
    if (this.d.isPro() && (isAnimated(cue, key) || this.autoKey)) this._writeKey(key, v);
    this._each((c) => {
      if (c === cue && this.d.isPro() && isAnimated(c, key)) return;
      const was = this._grab.keys.get(c);
      if (!was) { c.params[key] = v; return; }
      c.anim[key].keys.forEach((k, i) => { k.v = clamp(was[i] + v - this._grab.from, spec.min, spec.max); });
    });
    const out = this.$(`[data-lpval="${key}"]`);
    if (out) out.textContent = spec.fmt(v);
    this.d.onTint(); // (its curve lane shows the value too)
  }

  /** Write a param's value into its control (+ readout). */
  _showParam(spec, v, force = false) {
    const el = this.$(`[data-lpv="${spec.key}"]`);
    if (!el || v === undefined || (!force && this._held === spec.key)) return;
    if (Math.abs(parseFloat(el.value) - v) > 1e-6) el.value = v;
    const out = this.$(`[data-lpval="${spec.key}"]`), text = spec.fmt(v);
    if (out && out.textContent !== text) out.textContent = text;
  }

  /** Highlight animated params (filled ◆) and the focused one. */
  _markRows(cue) {
    for (const row of this.el.querySelectorAll('[data-lp]')) {
      row.classList.toggle('anim', isAnimated(cue, row.dataset.lp));
      row.classList.toggle('cur', row.dataset.lp === this.envParam);
    }
    const spec = PARAM_BY_KEY[this.envParam], animated = isAnimated(cue, this.envParam);
    const n = animated ? cue.anim[this.envParam].keys.length : 0;
    this.$('[data-role="env-title"]').textContent = `${spec.label}: ${animated ? `${n} keyframe${n === 1 ? '' : 's'}` : 'not animated'}`;
    const ease = this.$('[data-role="env-ease"]');
    ease.disabled = !animated;
    ease.value = animated ? cue.anim[this.envParam].ease : 'linear';
    this.$('[data-act="env-clear"]').hidden = !animated;
  }

  /** ◆ button: key the parameter at the playhead with its current value. */
  _keyParam(key) {
    const cue = this.cue, u = this._keyU(cue);
    setKey(cue, key, u, valueAt(cue, key, u));
    this.envParam = key;
    this._markRows(cue);
    this.d.onPickParam(cue, key);
    this.d.onChange();
    this.d.onCommit();
  }

  _pickParam(key) {
    this.envParam = key;
    this._markRows(this.cue);
    this.d.onPickParam(this.cue, key);
  }

  /** The timeline focused another curve lane: follow it. */
  setFocus(key) {
    this.envParam = key;
    if (this.cue) this._markRows(this.cue);
  }

  _clearEnvelope() {
    if (!isAnimated(this.cue, this.envParam)) return;
    clearKeys(this.cue, this.envParam, this._cueU(this.cue));
    this.refresh();
    this.d.onChange();
    this.d.onCommit();
  }

  // --------------------------------------------------------------- per frame
  frame() {
    const cue = this.cue;
    if (!cue || !this.el.isConnected || this.el.hidden) return;
    const u = this._cueU(cue), t = this.d.transport;
    if (cue.anim) {
      for (const key of ROWS) if (isAnimated(cue, key)) this._showParam(PARAM_BY_KEY[key], valueAt(cue, key, u));
      if (isAnimated(cue, 'color')) this._showColor(valueAt(cue, 'color', u));
    }
    // A palette on the beat: ring the swatch that's playing.
    const ref = cue.colorRef, pal = ref?.mode === 'cycle' && this.d.engine.paletteById(ref.palette);
    if (pal) {
      const n = pal.colors.length;
      const now = (((ref.index + Math.floor(t.beat / (ref.every || 1))) % n) + n) % n;
      for (const sw of this.el.querySelectorAll('[data-swatch]')) sw.classList.toggle('now', +sw.dataset.swatch === now);
    }
    if (++this._tick % 20 === 0) this._showCovered(cue); // (another track may have been moved, muted…)
    this._drawPreview(cue);
  }

  /** The cue as it plays; while the song isn't in it, over and over. */
  _drawPreview(cue) {
    const pat = patternByKey(cue.pattern), t = this.d.transport, c = this.canvas, ctx = c.getContext('2d');
    const now = performance.now() / 1000, dt = Math.min(0.1, now - this._at);
    this._at = now;
    const live = t.playing && t.time >= cue.start && t.time < cue.start + cue.duration;
    this._run = live ? t.time - cue.start : (this._run + dt) % (cue.duration || 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, c.width, c.height);
    if (!pat) return;
    const time = cue.start + this._run, beat = ((time - (t.beatOffset || 0)) * (t.bpm || 120)) / 60;
    const { p, opts } = this.d.engine.moment(cue, pat, time, beat, this.d.levels(time), (t.bpm || 120) / 60);
    buildFrame(this._frame, pat, p, null, opts);
    ctx.globalCompositeOperation = 'lighter';
    (pat.opens ? drawFront : pat.group === 'beams' ? drawAerial : drawFrame)(ctx, this._frame, c.width, c.height);
  }
}
