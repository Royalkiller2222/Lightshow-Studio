// Floating UI: anchored popovers (output settings, help), context menus, toast
// notifications (save/load results, optionally with a button) and ask(), a small
// question in the middle of the window. One popover is open at a time; it closes
// on Esc, on a click outside, or when its anchor is clicked again.

import { esc } from './dom.js';
import { icon } from './icons.js';

let openPopover = null;

export class Popover {
  /**
   * @param {HTMLElement} anchor  element the popover hangs under
   * @param {HTMLElement} content element shown inside the popover
   * @param {{ align?: 'start'|'end', onOpen?: Function, onClose?: Function, label?: string }} opts
   */
  constructor(anchor, content, { align = 'end', onOpen = null, onClose = null, label = '' } = {}) {
    this.anchor = anchor;
    this.align = align;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.root = document.createElement('div');
    this.root.className = 'popover';
    this.root.setAttribute('role', 'dialog');
    if (label) this.root.setAttribute('aria-label', label);
    this.root.hidden = true;
    this.root.appendChild(content);
    document.body.appendChild(this.root);

    anchor.addEventListener('click', () => this.toggle());
    this._outside = (e) => {
      if (this.root.contains(e.target) || this.anchor.contains(e.target)) return;
      this.close();
    };
    this._key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); this.anchor.focus(); } };
  }

  get isOpen() { return !this.root.hidden; }

  toggle() { this.isOpen ? this.close() : this.open(); }

  open() {
    if (openPopover && openPopover !== this) openPopover.close();
    openPopover = this;
    this.onOpen?.();
    this.root.hidden = false;
    this.anchor.setAttribute('aria-expanded', 'true');
    this.place();
    window.addEventListener('pointerdown', this._outside, true);
    window.addEventListener('keydown', this._key, true);
    window.addEventListener('resize', this._placeBound = () => this.place());
    const first = this.root.querySelector('input, select, button');
    first?.focus({ preventScroll: true });
  }

  close() {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.anchor.setAttribute('aria-expanded', 'false');
    window.removeEventListener('pointerdown', this._outside, true);
    window.removeEventListener('keydown', this._key, true);
    window.removeEventListener('resize', this._placeBound);
    if (openPopover === this) openPopover = null;
    this.onClose?.();
  }

  place() {
    const r = this.anchor.getBoundingClientRect();
    const w = this.root.offsetWidth;
    let left = this.align === 'end' ? r.right - w : r.left;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    this.root.style.left = `${left}px`;
    this.root.style.top = `${r.bottom + 6}px`;
    this.root.style.maxHeight = `${window.innerHeight - r.bottom - 14}px`; // (a small window: it scrolls)
  }
}

// ---- context menu ----
let closeMenu = null;

/** True while a context menu is open (shortcuts stand down). */
export const isMenuOpen = () => closeMenu !== null;

/**
 * A menu at the mouse. items: '-' (a line) or { label, run, icon?, keys?
 * (shown on the right), off? (greyed out), danger? }.
 */
export function menu(x, y, items) {
  closeMenu?.();
  const box = document.createElement('div');
  box.className = 'ctx';
  box.setAttribute('role', 'menu');
  box.innerHTML = items.map((it, i) => (it === '-' ? '<div class="ctx-line" role="separator"></div>'
    : `<button type="button" role="menuitem" data-i="${i}"${it.off ? ' disabled' : ''} class="${it.danger ? 'danger' : ''}"><span class="ic">${it.icon ? icon(it.icon, 'sm') : ''}</span><span class="lb">${esc(it.label)}</span>${it.keys ? `<span class="ks">${esc(it.keys)}</span>` : ''}</button>`)).join('');
  document.body.appendChild(box);
  box.style.left = `${Math.max(6, Math.min(x, window.innerWidth - box.offsetWidth - 6))}px`;
  box.style.top = `${y + box.offsetHeight > window.innerHeight - 6 ? Math.max(6, y - box.offsetHeight) : y}px`;
  const before = document.activeElement;
  const close = () => {
    if (closeMenu !== close) return;
    closeMenu = null;
    box.remove();
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', key, true);
    for (const ev of ['blur', 'resize']) window.removeEventListener(ev, close);
    if (before?.isConnected) before.focus?.({ preventScroll: true });
  };
  const outside = (e) => { if (!box.contains(e.target)) close(); };
  const key = (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') close();
    else if (e.key === 'ArrowDown') all[(i + 1) % all.length]?.focus();
    else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length]?.focus();
    else if (e.key !== 'Enter' && e.key !== ' ') { e.stopPropagation(); return; }
    else return; // the button's own click
    e.preventDefault();
    e.stopPropagation();
  };
  closeMenu = close;
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { close(); items[+b.dataset.i].run(); } });
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', key, true);
  for (const ev of ['blur', 'resize']) window.addEventListener(ev, close);
}

// ---- toasts ----
let toastBox = null;

const offers = new Set(); // the open ones with a button

/** Close every message that offers to do something: it was about the show before. */
export function closeOffers() { for (const close of [...offers]) close(); }

/**
 * Brief notification at the bottom of the window. kind: 'info' | 'ok' | 'error'.
 * action: { label, run } adds a button. Hovering it keeps it on screen.
 * Returns a function that closes it early (for "working…" messages).
 */
export function toast(message, { kind = 'info', ms = 3200, action = null } = {}) {
  if (!toastBox) {
    toastBox = document.createElement('div');
    toastBox.className = 'toasts';
    toastBox.setAttribute('role', 'status');
    toastBox.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastBox);
  }
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="btn sm">${esc(action.label)}</button>` : ''}`;
  toastBox.appendChild(t);
  let closed = false, timer = 0;
  const close = () => {
    if (closed) return;
    closed = true;
    offers.delete(close);
    t.classList.add('out');
    setTimeout(() => t.remove(), 250);
  };
  const arm = (left) => { timer = setTimeout(close, left); };
  arm(ms);
  if (action) offers.add(close);
  t.addEventListener('pointerenter', () => clearTimeout(timer));
  t.addEventListener('pointerleave', () => arm(1500));
  t.querySelector('button')?.addEventListener('click', () => { close(); action.run(); });
  return close;
}

// ---- questions
let asking = null;

/** True while a question is open (shortcuts stand down). */
export const isAsking = () => asking !== null;

/**
 * A question with a few answers. buttons: [{ id, label, primary?, danger? }],
 * left to right. Resolves with the chosen id, or null (Esc, click outside;
 * firm: only Esc, for one that matters too much to be clicked away by accident).
 */
export function ask({ title, text, buttons, firm = false }) {
  asking?.(null);
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'cmdk-back ask-back';
    const box = document.createElement('div');
    box.className = 'ad ask';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', title);
    box.innerHTML = `<div class="ad-body"><h2>${esc(title)}</h2><p class="ad-p">${esc(text)}</p></div>
      <div class="ad-foot"><span class="grow"></span>${buttons.map((b) => `<button type="button" class="btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}" data-id="${esc(b.id)}">${esc(b.label)}</button>`).join('')}</div>`;
    const before = document.activeElement;
    const done = (id) => {
      if (asking !== done) return;
      asking = null;
      window.removeEventListener('keydown', key, true);
      back.remove(); box.remove();
      if (before?.isConnected) before.focus?.({ preventScroll: true });
      resolve(id);
    };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (e.key === 'Tab') { // stay inside the question
        const all = [...box.querySelectorAll('button')], i = all.indexOf(document.activeElement);
        e.preventDefault(); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      }
      e.stopPropagation(); // nothing behind it reacts
    };
    asking = done;
    if (!firm) back.addEventListener('pointerdown', () => done(null));
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) done(b.dataset.id); });
    document.body.append(back, box);
    window.addEventListener('keydown', key, true);
    (box.querySelector('.primary') || box.querySelector('button')).focus();
  });
}
