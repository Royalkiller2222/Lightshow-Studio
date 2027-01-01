// "Real lasers": connect the lasers in the room with real ones, say where each may
// shine, and switch them on.
//
// The window looks for lasers while it is open (network and USB) and lists the show's
// lasers with a choice next to each. A connected one can be opened: where its light may
// go, how bright it gets, whether it is mounted the other way round, and in Pro what its
// data sheet says. "Test" lets one laser draw the test picture, in the room and for
// real, so the two can be compared. Everything is kept on this PC (laser/RealLasers.js).

import { icon } from './icons.js';
import { esc, more } from './dom.js';
import { WHERE, defaultSet, keptBy, pitchOf, hangWith } from '../laser/RealLasers.js';

const KIND = { ether: 'Ether Dream', idn: 'ILDA network', cube: 'LaserCube', usb: 'USB' };
const pct = (v) => `${Math.round(v * 100)}%`;
const LEVELS = { above: [0, 45], crowd: [0, 45] }; // degrees: what the line can be set to

const SAY = { looking: 'Looking for it…', ready: 'Ready', on: 'On', lost: 'Gone', fault: 'Stopped' };

export class LaserDialog {
  /**
   * deps: real (RealLasers), shell, labelOf(projector), onSwitch(on) (asks first),
   *       canFit(n), onFit(n): make the show for n lasers, canLift(), onLift(): hang the
   *       ready-made lasers so that they shine above people, onHang(projectors): hang
   *       those in the room like the real ones, onGuide()
   */
  constructor(deps) {
    this.d = deps;
    this.openId = null; // the one whose settings are shown
    this._sig = '';
    this.address = '';  // typed in, not asked yet (the window is drawn anew when a laser turns up)
    this.help = null;   // the part about what to do when it isn't found: opened or closed by hand
    this.back = document.createElement('div');
    this.back.className = 'cmdk-back';
    this.back.hidden = true;
    this.root = document.createElement('div');
    this.root.className = 'ad rl';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Real lasers');
    this.root.hidden = true;
    document.body.append(this.back, this.root);
    this.back.addEventListener('pointerdown', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); } else if (e.key === 'Enter' && e.target.dataset?.role === 'address') this._ask();
    });
    this.root.addEventListener('click', (e) => this._click(e));
    this.root.addEventListener('change', (e) => this._change(e, true));
    this.root.addEventListener('input', (e) => { if (e.target.type === 'range') this._change(e, false); else if (e.target.dataset.role === 'address') this.address = e.target.value; });
    this.root.addEventListener('click', (e) => { if (e.target.closest('summary') && e.target.closest('.rl-help')) this.help = !e.target.closest('details').open; }, true);
    this.root.addEventListener('dblclick', (e) => { const k = e.target.dataset?.set; if (k && e.target.type === 'range') { const v = defaultSet()[k]; this.d.real.change(this.openId, { [k]: v }); this.render(true); } });
    deps.real.onChange(() => { if (this.isOpen) this.render(); });
    deps.shell.onChange(() => { if (this.isOpen) this.render(); });
  }

  get isOpen() { return !this.root.hidden; }

  open() {
    const { real } = this.d, first = real.connected()[0];
    this.openId = first && real.connected().length === 1 ? real.linkOf(first).id : null;
    this.help = null;
    this.back.hidden = false;
    this.root.hidden = false;
    real.look(true);
    this.render(true);
    this.root.querySelector('.ad-body select, .ad-foot button:not(:disabled)')?.focus();
  }

  close() {
    this.back.hidden = true;
    this.root.hidden = true;
    this.d.real.look(false);
    this.d.real.testing = null;
  }

  // ------------------------------------------------------------------ drawing
  render(force = false) {
    const { real, shell, labelOf } = this.d, places = real.places(), devices = real.devices;
    const sig = JSON.stringify([shell.pro, this.openId, devices.map((d) => [d.id, d.name, d.address]), places.map((p, i) => [labelOf(p), real.links[i]?.id, real.links[i] && real.setOf(real.links[i].id).where, !!real.offBy(p)])]);
    if (force || sig !== this._sig) {
      this._sig = sig;
      const held = this.root.contains(document.activeElement) ? document.activeElement : null, again = held && ['set', 'link', 'act', 'where', 'role'].map((k) => held.dataset[k] && `[data-${k}="${held.dataset[k]}"]${held.dataset.id ? `[data-id="${held.dataset.id}"]` : ''}`).find(Boolean);
      const body = this.root.querySelector('.ad-body'), at = body?.scrollTop || 0;
      this.root.innerHTML = this._html(places, devices);
      if (body) this.root.querySelector('.ad-body').scrollTop = at;
      if (again) { const el = this.root.querySelector(again); el?.focus({ preventScroll: true }); if (el?.type === 'text') el.setSelectionRange(el.value.length, el.value.length); }
    }
    this._sync(places);
  }

  _html(places, devices) {
    const { real, labelOf } = this.d, used = new Map(places.map((p, i) => [real.links[i]?.id, labelOf(p)]));
    const found = devices.map((d) => `<li><b>${esc(d.name)}</b><span class="muted small">${esc(KIND[d.kind])}${d.address ? ` · ${esc(d.address)}` : ''}</span><span class="grow"></span><span class="muted small">${used.has(d.id) ? `plays “${esc(used.get(d.id))}”` : 'not used yet'}</span></li>`).join('');
    return `
      <div class="ad-head">${icon('laser')}<span class="ad-title">Real lasers</span>
        <button type="button" class="btn ghost icon sm" data-act="close" title="Close (Esc)" aria-label="Close">${icon('x', 'sm')}</button>
      </div>
      <div class="ad-body">
        <section class="st-sec">
          <h3>Found on your network and USB</h3>
          ${devices.length ? `<ul class="rl-found">${found}</ul>` : `<p class="ad-p rl-look"><span class="rl-spin"></span>Looking… Switch the laser on and connect it: with a network cable to the same router as this PC, or by USB.</p>`}
          <details class="rl-help"${this.help ?? (!devices.length || !!this.address) ? ' open' : ''}><summary>${icon('chev-right', 'sm')}It isn't in the list?</summary>
            <div>
              <p class="ad-p small muted">The app talks to <b>Ether Dream</b>, <b>LaserCube</b> (in LaserOS mode), <b>Helios</b> (USB) and every projector with the <b>ILDA Digital Network</b> (IDN). A laser with only an ILDA socket needs one of these interfaces in between; one that is played by DMX alone is a light, not a laser, to this app. Close other laser programs, and let the Windows firewall allow Lightshow Studio.</p>
              <div class="st-row"><span class="muted small">Ask at this address</span><input type="text" data-role="address" value="${esc(this.address)}" placeholder="192.168.1.50" spellcheck="false" size="15" aria-label="Network address of the laser" /><button type="button" class="btn sm" data-act="ask">Ask</button></div>
            </div>
          </details>
        </section>
        <section class="st-sec">
          <h3>The lasers of this show</h3>
          ${places.length ? `<div class="rl-list">${places.map((p, i) => this._row(p, real.links[i], devices)).join('')}</div>` : '<p class="ad-p muted">This show has no lasers in the room yet. Put some there in Build, or make a show from a song.</p>'}
          <div data-role="fit"></div>
        </section>
        <p class="tip rl-safe">${icon('warning', 'sm')}<span>A laser can hurt eyes faster than anyone can blink, also a weak one. Keep the light over people's heads (3 m above their floor is the usual rule), watch out for mirrors and glass, keep somebody next to the emergency stop, and ask what is allowed where you are. The app can't know where people really stand. <button type="button" class="ad-link" data-act="guide">Read this first</button></span></p>
      </div>
      <div class="ad-foot"><span class="muted small" data-role="state"></span><span class="grow"></span>
        <button type="button" class="btn rl-switch" data-act="switch"></button></div>`;
  }

  _row(pr, link, devices) {
    const { real, labelOf } = this.d, i = real.places().indexOf(pr);
    const list = link && !devices.some((d) => d.id === link.id) ? [link, ...devices] : devices;
    const open = link && this.openId === link.id;
    return `
      <div class="rl-row${open ? ' open' : ''}">
        <div class="rl-line">
          <span class="rl-dot" data-dot="${i}"></span>
          <span class="rl-name">${esc(labelOf(pr))}</span>
          <select data-link="${i}" aria-label="The real laser for ${esc(labelOf(pr))}"><option value="">No real laser</option>${list.map((d) => `<option value="${esc(d.id)}"${d.id === link?.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
          <span class="rl-say small" data-say="${i}"></span>
          ${link ? `<button type="button" class="btn sm" data-act="test" data-id="${i}" title="Let this laser draw the test picture">Test</button>
          <button type="button" class="btn ghost icon sm" data-act="more" data-id="${esc(link.id)}" aria-expanded="${open ? 'true' : 'false'}" title="Where it may shine, and how it is set up" aria-label="Settings of this laser">${icon(open ? 'up' : 'down', 'sm')}</button>` : ''}
        </div>
        ${open ? this._settings(pr, link) : ''}
      </div>`;
  }

  _settings(pr, link) {
    const { real } = this.d, s = real.setOf(link.id), g = real.guardOf(pr, s);
    const range = (k, label, min, max, step, text, title, value = s[k]) => `<label class="prop" title="${esc(title)}"><span class="name">${label}</span><span class="ctl"><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-set="${k}" aria-label="${label}" /><span class="val" data-val="${k}">${text(value)}</span></span></label>`;
    const number = (k, label, min, max, step, unit, title) => `<label class="prop" title="${esc(title)}"><span class="name">${label}</span><span class="ctl"><input type="number" min="${min}" max="${max}" step="${step}" value="${s[k]}" data-set="${k}" style="width:76px" /><span class="muted small">${unit}</span></span></label>`;
    const flip = (k, label, title) => `<label class="prop" title="${esc(title)}"><span class="name">${label}</span><span class="ctl"><input type="checkbox" class="switch" data-set="${k}" ${s[k] ? 'checked' : ''} /></span></label>`;
    const h = s.hang, here = real.offBy(pr), num = (k, v, lo, hi, step, label) => `<input type="number" min="${lo}" max="${hi}" step="${step}" value="${v}" data-hang="${k}" style="width:70px" aria-label="${label}" />`;
    return `
      <div class="rl-set">
        ${h ? `<div class="prop" title="Measure it where people will stand. The line no light goes below is worked out from this."><span class="name">The real one hangs</span><span class="ctl rl-hang">${num('height', h.height.toFixed(1), 0, 100, 0.1, 'How high it hangs, in metres')}<span class="muted small">m up and looks</span>${num('pitch', Math.round(pitchOf(h)), -90, 90, 1, 'How many degrees it looks down')}<span class="muted small">degrees down</span></span></div>` : ''}
        ${here ? `<p class="warn-text small rl-note">In this show it hangs ${real.hangText(pr)}: its picture lands somewhere else than in the room, though never below the line. <button type="button" class="ad-link" data-act="hang">${real.connected().filter((p) => real.offBy(p)).length > 1 ? 'Hang them all like the real ones' : 'Hang it like the real one'}</button> · <button type="button" class="ad-link" data-act="rehang">The real one hangs like this now</button></p>` : ''}
        <div class="prop"><span class="name">It may shine</span><span class="ctl"><div class="seg" role="group" aria-label="Where it may shine">${WHERE.map((w) => `<button type="button" data-where="${w.key}" aria-pressed="${w.key === s.where}" title="${esc(w.hint)}">${esc(w.label)}</button>`).join('')}</div></span></div>
        ${s.where === 'all' ? '<p class="warn-text small rl-note">Only where nobody can get into the light.</p>' : `
        ${range('low', 'Lowest light', ...LEVELS[s.where], 1, (v) => (v === 0 ? 'level' : `${v}° up`), 'No light goes lower than this. 0 is level with the laser.', Math.round(g.low))}
        ${s.where === 'crowd' ? range('part', 'Light below it', 0, 0.3, 0.01, pct, 'How much of the light may go below that line') : ''}
        <p class="muted small rl-note" data-role="cut"></p>`}
        ${s.where === 'crowd' ? '<p class="warn-text small rl-note">For light among people somebody has to measure it where they stand: at most 2.5 mW per cm² for a beam that stands still. The usual laser is far above that, even dimmed.</p>' : ''}
        ${range('level', 'Brightness', 0, 1, 0.01, pct, 'The most light this laser ever gives')}
        ${flip('flipX', 'Left and right swapped', 'The test picture is mirrored on the wall')}
        ${flip('flipY', 'Upside down', 'The test picture stands on its head on the wall, although the laser in the room is turned like the real one')}
        ${more('real-laser', number('kpps', 'Speed', 5, 100, 1, 'thousand points a second', 'What the data sheet calls 20K, 30K, 40K. Too fast, and corners get round.')
    + number('angle', 'Widest angle', 10, 120, 1, 'degrees, edge to edge', 'How far its mirrors throw the beam, from the data sheet. Right when the test picture is 76 cm wide for every metre to the wall.')
    + range('delay', 'Light waits for the mirrors', 0, 400, 10, (v) => `${v} µs`, 'Turn until the ends of the lines in the test picture are clean: no tails, nothing missing')
    + range('red', 'Red', 0, 1, 0.01, pct, 'Less of it, until white looks white') + range('green', 'Green', 0, 1, 0.01, pct, 'Less of it, until white looks white') + range('blue', 'Blue', 0, 1, 0.01, pct, 'Less of it, until white looks white'), 'From its data sheet')}
      </div>`;
  }

  /** The parts that change all the time, without drawing the window anew. */
  _sync(places) {
    const { real } = this.d;
    places.forEach((pr, i) => {
      const link = real.links[i], st = link && real.states.get(link.id), say = this.root.querySelector(`[data-say="${i}"]`), dot = this.root.querySelector(`[data-dot="${i}"]`);
      if (!say) return;
      const state = link ? st?.state || 'looking' : 'none';
      dot.dataset.state = state === 'on' && !st.lit ? 'dark' : state;
      const text = !link ? '' : st?.note || (real.offBy(pr) ? `${SAY[state]}. Hangs differently in this show` : SAY[state]);
      if (say.textContent !== text) say.textContent = text;
      say.title = text;
      this.root.querySelector(`[data-act="test"][data-id="${i}"]`)?.setAttribute('aria-pressed', String(real.testing === pr));
    });
    const on = real.connected(), b = this.root.querySelector('[data-act="switch"]');
    b.disabled = !on.length;
    b.classList.toggle('on', real.armed);
    b.innerHTML = `${icon('power', 'sm')}${real.armed ? 'Lasers off (Esc)' : 'Lasers on'}`;
    this.root.querySelector('[data-role="state"]').textContent = !on.length ? 'Choose a real laser above.' : real.armed ? 'The real lasers are on.' : 'The real lasers are off.';
    // a show for more lasers than there are: most of it would be missing
    const fit = this.root.querySelector('[data-role="fit"]'), n = on.length, want = n && n !== places.length && this.d.canFit(n) ? `${n}|${places.length}` : '';
    if (fit && fit.dataset.n !== want) {
      fit.dataset.n = want;
      fit.innerHTML = want ? `<p class="tip">${icon('help', 'sm')}<span>This show is made for ${places.length} lasers, and ${n === 1 ? 'one is' : `${n} are`} connected. A show is written for the lasers it has: made for ${n}, nothing of it gets lost. <button type="button" class="ad-link" data-act="fit">Make it for ${n}</button></span></p>` : '';
    }
    const cut = this.root.querySelector('[data-role="cut"]');
    const pr = cut && on.find((p) => real.linkOf(p).id === this.openId);
    if (pr) {
      const s = real.setOf(this.openId), off = Math.round(100 * (1 - keptBy(real.guardOf(pr, s), pr.laserOut))), h = s.hang?.height ?? 0, lost = s.where === 'above' ? 'cut off' : 'dimmed';
      const sig = `${off}|${h.toFixed(1)}|${lost}|${this.d.canLift()}`;
      if (cut.dataset.sig !== sig) {
        cut.dataset.sig = sig;
        cut.innerHTML = `${off < 3 ? 'All of its picture is above the line.' : `${off}% of its picture lies below the line and is ${lost}, here and in the room.${this.d.canLift() ? ' <button type="button" class="ad-link" data-act="lift">Hang the lasers above people</button>' : ''}`}`;
      }
    }
  }

  // ------------------------------------------------------------------- events
  _ask() { const v = this.address.trim(); if (v) this.d.real.ask(v); }

  _click(e) {
    const t = e.target.closest('button'), { real } = this.d;
    if (!t) return;
    const act = t.dataset.act;
    if (t.dataset.where) { real.change(this.openId, { where: t.dataset.where }); this.render(); } else if (act === 'close') this.close();
    else if (act === 'switch') this.d.onSwitch(!real.armed);
    else if (act === 'more') { this.openId = this.openId === t.dataset.id ? null : t.dataset.id; this.render(); } else if (act === 'test') { const pr = real.places()[+t.dataset.id]; real.testing = real.testing === pr ? null : pr; if (real.testing && !real.armed) this.d.onSwitch(true); this._sync(real.places()); } else if (act === 'ask') this._ask();
    else if (act === 'fit') this.d.onFit(real.connected().length);
    else if (act === 'lift') this.d.onLift();
    else if (act === 'hang' || act === 'rehang') { if (act === 'hang') this.d.onHang(real.connected().filter((p) => real.offBy(p))); else real.rehang(real.connected().find((p) => real.linkOf(p).id === this.openId)); this.render(true); }
    else if (act === 'guide') this.d.onGuide();
  }

  _change(e, done) {
    const t = e.target, { real } = this.d;
    if (t.dataset.link != null) {
      const pr = real.places()[+t.dataset.link], d = [...real.devices, ...real.links].find((x) => x?.id === t.value) || null;
      real.connect(pr, d);
      this.openId = d ? d.id : null;
      this.render(true);
      return;
    }
    const k = t.dataset.set;
    if (t.dataset.hang && done) { // as it is for real: so the laser in the room hangs like that too
      const v = parseFloat(t.value), pr = real.connected().find((p) => real.linkOf(p).id === this.openId), was = real.setOf(this.openId).hang;
      if (Number.isFinite(v)) { real.change(this.openId, { hang: hangWith(was, { [t.dataset.hang]: Math.min(+t.max, Math.max(+t.min, v)) }) }); this.d.onHang([pr]); }
      this.render(true);
      return;
    }
    if (!k) return;
    const v = t.type === 'checkbox' ? t.checked : parseFloat(t.value);
    if (typeof v === 'number' && !Number.isFinite(v)) { t.value = real.setOf(this.openId)[k]; return; }
    real.change(this.openId, { [k]: v });
    const out = this.root.querySelector(`[data-val="${k}"]`), now = real.setOf(this.openId)[k];
    if (out) out.textContent = k === 'low' ? (now === 0 ? 'level' : `${now}° up`) : k === 'delay' ? `${now} µs` : pct(now);
    if (done && t.type === 'number') t.value = now;
  }
}
