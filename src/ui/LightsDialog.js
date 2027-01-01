// "Real lights": how the lights in the room get through to real ones (a USB adapter, or
// the network), and what every real one has to be set to. Lasers have a window of their
// own (LaserDialog.js): they get pictures, these get DMX.

import { icon, fixtureIcon } from './icons.js';
import { esc } from './dom.js';
import { switches } from '../dmx/RealLights.js';

const KIND = { pro: 'an adapter of the Pro kind', open: 'an adapter of the Open kind' };
const FLASH = 2000; // ms

export class LightsDialog {
  /**
   * deps: real (RealLights), shell, patch, labelOf(fixture), output: { get(), set(change) },
   *       showIt(fixture | null): light it up, onChannels(fixture), onGuide()
   */
  constructor(deps) {
    this.d = deps;
    this._sig = '';
    this.help = null; // the part about what to do when it isn't found: opened or closed by hand
    this.back = document.createElement('div');
    this.back.className = 'cmdk-back';
    this.back.hidden = true;
    this.root = document.createElement('div');
    this.root.className = 'ad rl rd';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Real lights');
    this.root.hidden = true;
    document.body.append(this.back, this.root);
    this.back.addEventListener('pointerdown', () => this.close());
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    this.root.addEventListener('click', (e) => this._click(e));
    this.root.addEventListener('change', (e) => this._change(e.target));
    this.root.addEventListener('click', (e) => { if (e.target.closest('summary') && e.target.closest('.rl-help')) this.help = !e.target.closest('details').open; }, true);
    const again = () => { if (this.isOpen) this.render(); };
    deps.real.usb?.onChange(again);
    deps.shell.onChange(again);
    deps.patch.onChange(again);
  }

  get isOpen() { return !this.root.hidden; }

  open() {
    this.back.hidden = false;
    this.root.hidden = false;
    this.help = null;
    this.d.real.usb?.look(true);
    this.render(true);
    this.root.querySelector('.ad-body select, .ad-body button')?.focus();
  }

  close() {
    this.back.hidden = true;
    this.root.hidden = true;
    this.d.real.usb?.look(false);
    this._flash(null);
  }

  /** The lights that listen to DMX (a laser gets pictures, a podium nothing). */
  _lights() { return this.d.patch.entries.filter((e) => e.fixture && !e.fixture.laser && e.channelCount); }

  render(force = false) {
    const { real, shell } = this.d, { usb } = real, o = this.d.output.get(), lights = this._lights();
    const sig = JSON.stringify([shell.pro, usb?.list, usb?.link, usb?.universe, o.artnetIp, o.sacn, real.sparks, lights.map((e) => [e.label, e.universe, e.startAddress, e.profileName])]);
    if (force || sig !== this._sig) {
      this._sig = sig;
      const held = this.root.contains(document.activeElement) ? document.activeElement : null, again = held && ['out', 'act', 'usb'].map((k) => held.dataset[k] != null && `[data-${k}="${held.dataset[k]}"]${held.dataset.i ? `[data-i="${held.dataset.i}"]` : ''}`).find(Boolean);
      const at = this.root.querySelector('.ad-body')?.scrollTop || 0;
      this.root.innerHTML = this._html(lights, o);
      this.root.querySelector('.ad-body').scrollTop = at;
      if (again) this.root.querySelector(again)?.focus({ preventScroll: true });
    }
    // how the adapter is, without drawing everything anew
    const state = usb?.state || 'none', dot = this.root.querySelector('[data-role="usb-dot"]'), say = this.root.querySelector('[data-role="usb-say"]');
    if (!dot) return;
    dot.dataset.state = state === 'on' ? 'ready' : state;
    const text = state === 'none' ? '' : state === 'on' ? `Works${usb.now.kind ? `: ${KIND[usb.now.kind]}` : ''}` : usb.trouble;
    if (say.textContent !== text) say.textContent = text;
  }

  _html(lights, o) {
    const { real } = this.d, { usb } = real, pro = this.d.shell.pro;
    const list = usb ? (usb.link && !usb.list.some((a) => a.id === usb.link.id) ? [usb.link, ...usb.list] : usb.list) : [];
    const far = usb?.link && lights.some((e) => e.universe !== usb.universe), sparks = lights.some((e) => e.fixture.stock?.has('Trigger'));
    return `
      <div class="ad-head">${icon('moving-head')}<span class="ad-title">Real lights</span>
        <button type="button" class="btn ghost icon sm" data-act="close" title="Close (Esc)" aria-label="Close">${icon('x', 'sm')}</button></div>
      <div class="ad-body">
        ${usb ? `<section class="st-sec">
          <h3>With a USB-DMX adapter</h3>
          <div class="rd-usb"><span class="rl-dot" data-role="usb-dot"></span>
            <select data-usb="link" aria-label="USB-DMX adapter"><option value="">${list.length ? 'None' : 'None plugged in'}</option>${list.map((a) => `<option value="${esc(a.id)}"${a.id === usb.link?.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
            <span class="rl-say small" data-role="usb-say"></span></div>
          ${pro || usb.universe !== 1 ? `<label class="prop"><span class="name">It gets universe</span><span class="ctl"><input type="number" min="1" max="63999" value="${usb.universe}" data-usb="universe" style="width:80px" /></span></label>` : ''}
          <details class="rl-help"${this.help ?? !list.length ? ' open' : ''}><summary>${icon('chev-right', 'sm')}Yours isn't in the list?</summary>
            <div><p class="ad-p small muted">Plug it in, and give Windows a minute the first time. Adapters that show up as a serial port work: <b>Enttec DMX USB Pro</b> and <b>Open DMX USB</b>, those of <b>DMXking</b>, and most cables with an FTDI or CH340 chip. One that only runs with the program it came with doesn't.</p></div></details>
        </section>` : ''}
        <section class="st-sec">
          <h3>Over the network</h3>
          <label class="prop"><span class="name">Send Art-Net to</span><span class="ctl"><input type="text" data-out="ip" value="${esc(o.artnetIp)}" spellcheck="false" aria-label="Address of the Art-Net node" /></span></label>
          <p class="ad-p small muted">The address of your Art-Net box, or of this whole network, like 192.168.1.255. 127.0.0.1 is this PC: nothing leaves it.</p>
          ${pro || o.sacn ? `<label class="prop"><span class="name">sACN (E1.31)</span><span class="ctl"><input type="checkbox" class="switch" data-out="sacn"${o.sacn ? ' checked' : ''} /><span class="muted small">as well, to everybody who listens</span></span></label>` : ''}
        </section>
        <section class="st-sec">
          <h3>The lights of this show</h3>
          ${lights.length ? `<p class="ad-p">Set every real light to its number here: on its display, or with its little switches. “Flash” lights one up, so that you see which it is.</p>
          ${far ? `<p class="warn-text small rl-note">The USB adapter plays universe ${usb.universe} only. Lights in another one need the network${pro ? '' : ', or an address in that universe (Pro)'}.</p>` : ''}
          <table class="rd-tab"><tbody>${lights.map((e, i) => this._row(e, i)).join('')}</tbody></table>` : '<p class="ad-p muted">There is none that listens to DMX. Put moving heads, PARs, bars or spark machines into the room in Build. Lasers have a window of their own.</p>'}
          ${sparks ? `<label class="st-line rd-sparks"><input type="checkbox" class="switch" data-out="sparks"${real.sparks ? ' checked' : ''} /><span><b>Real spark machines may fire</b><br /><span class="muted small">Off each time the app starts. In spite of their name, cold sparks can set things on fire: keep people and everything that burns as far away as the manual says, and somebody next to the emergency stop.</span></span></label>` : ''}
        </section>
      </div>
      <div class="ad-foot"><button type="button" class="ad-link" data-act="guide">How to connect real lights</button><span class="grow"></span><button type="button" class="btn primary" data-act="close">Done</button></div>`;
  }

  _row(e, i) {
    const fx = e.fixture, sw = switches(e.startAddress).join(' ');
    return `<tr><td class="rd-n" title="Universe ${esc(e.universe)}, address ${esc(e.startAddress)}">${e.universe > 1 ? `<span class="muted">${esc(e.universe)}.</span>` : ''}${esc(e.startAddress)}</td>
      <td><span class="nm">${fixtureIcon(fx.typeKey, 'sm')}${esc(e.label)}</span><span class="muted small">${fx.own ? esc(fx.own.name) : `the app's own ${e.channelCount} channel${e.channelCount === 1 ? '' : 's'}`}${sw ? ` · switch${sw.length > 1 ? 'es' : ''} ${sw} on` : ''}</span></td>
      <td class="act"><button type="button" class="btn sm" data-act="channels" data-i="${i}" title="What each channel of the real one does, from its manual">Channels…</button>${fx.stock?.has('Trigger') ? '' : `<button type="button" class="btn sm" data-act="flash" data-i="${i}" title="White and bright for two seconds">Flash</button>`}</td></tr>`;
  }

  _flash(fx) {
    clearTimeout(this._end);
    this.d.showIt(fx);
    if (fx) this._end = setTimeout(() => this.d.showIt(null), FLASH);
  }

  _click(e) {
    const t = e.target.closest('[data-act]'), act = t?.dataset.act, it = t?.dataset.i && this._lights()[+t.dataset.i]?.fixture;
    if (act === 'close') this.close();
    else if (act === 'guide') this.d.onGuide();
    else if (act === 'flash' && it) this._flash(it);
    else if (act === 'channels' && it) { this.close(); this.d.onChannels(it); }
  }

  _change(t) {
    const { real, output } = this.d, { usb } = real;
    if (t.dataset.usb === 'link') usb.use([...usb.list, usb.link].find((a) => a && a.id === t.value) || null);
    else if (t.dataset.usb === 'universe') { const n = Math.round(Number(t.value)); if (n >= 1 && n <= 63999) usb.setUniverse(n); else t.value = usb.universe; } else if (t.dataset.out === 'ip') output.set({ artnetIp: t.value.trim() || '127.0.0.1' });
    else if (t.dataset.out === 'sacn') output.set({ sacn: t.checked });
    else if (t.dataset.out === 'sparks') real.sparks = t.checked;
    this.render();
  }
}
