// The show file, from the page's side: open, save, start anew, and never lose
// work. The main process does the reading and writing (show-files.js, through
// window.showBridge); in a plain browser (the dev preview) saving downloads a
// file and opening uses a file picker.
//
// A show is a document: it has a name and, once saved, a file. Opening another
// one (or starting anew) first offers to save the one on screen, then replaces
// it, song and undo history included — Ctrl+S can't write one show over another.

import { toast, ask, closeOffers } from '../ui/overlays.js';

const COPY_AFTER = 2500; // ms after the first edit until the safety copy is written (with everything up to then)

/** Say what is going on when it takes a while: a slow disk mustn't look like a dead button. */
async function patiently(job, message) {
  let done = null;
  const timer = setTimeout(() => { done = toast(message, { ms: 300000 }); }, 350);
  try { return await job; } finally { clearTimeout(timer); done?.(); }
}

export class ShowFiles {
  /**
   * deps: project ({ name, path, song: { name, length } | null }), history,
   *       apply(data) — put a show on screen; throws when it isn't one,
   *       toFile(snapshot) — an undo snapshot as the text of a show file,
   *       loadSong({ name, data | buffer }) — a show's song: true when it plays, null when another one came first,
   *       builtInSong(name) — the demo's: { name, buffer }, or null,
   *       clearSong(), pickSong() — ask the user where this show's song is,
   *       onReplaced() — another show is on screen now (names, camera…)
   */
  constructor(deps) {
    this.d = deps;
    this.bridge = window.showBridge ?? null;
    this._timer = 0;
    this._turn = 0;      // counts the shows put on screen
    this._saving = null; // a save that is running
    this._pick = 0;      // counts the shows asked for: the last one wins
    this._opening = null; // the recent show being read
    this._coming = 0;    // shows and their songs on the way here
    deps.history.onChange(() => this._changed());
    this.bridge?.onSettle(() => document.activeElement?.blur?.()); // (what is still being typed counts, also for whoever closes the window)
    this.bridge?.onSaveNow(async () => {
      let ok = false;
      try { ok = await this.save(); } catch (e) { console.warn('Saving failed:', e); }
      this.bridge.savedNow(ok);
    });

    if (!this.bridge) {
      const f = this._picker = document.createElement('input');
      f.type = 'file';
      f.accept = '.json,application/json';
      f.hidden = true;
      document.body.appendChild(f);
      f.addEventListener('change', async () => {
        const file = f.files[0];
        f.value = '';
        if (file) this._show({ path: null, name: file.name.replace(/\.json$/i, ''), text: await file.text() });
      });
    }
  }

  get dirty() { return this.d.history.dirty; }
  /** Is another show, or its song, being read right now? */
  get arriving() { return this._coming > 0; }

  // ------------------------------------------------------------------ save
  /** Save to the show's file (asks where the first time, or with `as`). True when it's on disk. */
  async save(how = {}) {
    const waited = !!this._saving;
    while (this._saving) await this._saving; // one after the other
    if (waited && !how.as && !this.dirty) return true;
    const job = this._save(how);
    this._saving = job.catch(() => {}).then(() => { this._saving = null; });
    return job;
  }

  async _save({ as = false }) {
    document.activeElement?.blur?.(); // a value still being typed belongs in the file
    const { project, history } = this.d, turn = this._turn, name = project.name;
    const snap = history.present; // edits made while the dialog is open aren't in this file
    const text = this.d.toFile(snap);
    if (!this.bridge) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `${project.name.replace(/[\\/:*?"<>|]+/g, '-') || 'show'}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      history.markSaved(snap);
      return true;
    }
    const path = as ? null : project.path, job = this.bridge.save({ path, name, text, song: project.song?.name });
    const r = await (path ? patiently(job, 'Saving…') : job); // (without a path it asks where: that takes as long as it takes)
    if (r.cancelled) return false;
    const here = turn === this._turn; // (else another show is on screen by now, and this one's name and file are none of its business)
    if (r.error) {
      toast(here ? `The show wasn't saved: ${r.error}. It's still open here.` : `"${name}" wasn't saved: ${r.error}.`, { kind: 'error', ms: 9000, action: here ? { label: 'Save as…', run: () => this.save({ as: true }) } : null });
      return false;
    }
    if (here) {
      project.path = r.path;
      project.name = r.name;
      history.markSaved(snap);
      this.d.onRenamed?.();
    }
    toast(`Saved "${r.name}"`, { kind: 'ok' });
    return true;
  }

  /**
   * Before the show on screen goes: offer to save it. False = stay. Whoever then
   * takes a while to get the next one asks again if something was changed since.
   */
  async mayLeave() {
    while (this._saving) await this._saving; // (one that is running: what counts is how it ends)
    document.activeElement?.blur?.();
    if (!this.dirty) return true;
    const a = await ask({
      title: `Save the changes to "${this.d.project.name}"?`,
      text: "If you don't, everything since the last save is lost.",
      buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'no', label: "Don't save" }, { id: 'yes', label: 'Save', primary: true }],
    });
    if (a === 'yes') return this.save();
    return a === 'no';
  }

  // ------------------------------------------------------------------ open
  /** Ask for a show file and open it. */
  open() { return this._next(() => (this.bridge ? this.bridge.open() : (this._picker.click(), { cancelled: true }))); }

  /** Open one of the recent shows. (Clicked again while it is being read: once is enough.) */
  async openPath(path) {
    if (this._opening === path) return false;
    this._opening = path;
    try { return await this._next(() => patiently(this.bridge.openPath(path), 'Opening the show…')); } finally { if (this._opening === path) this._opening = null; }
  }

  /** A show file was dropped on the window. */
  openDropped(file) {
    return this._next(async () => (this.bridge ? patiently(this.bridge.openDropped(file), 'Opening the show…') : { path: null, name: file.name.replace(/\.json$/i, ''), text: await file.text() }));
  }

  /** Another show in place of this one. read(): what it is; may take long, and people work on meanwhile. */
  async _next(read) {
    const pick = ++this._pick;
    if (!(await this.mayLeave())) return false;
    const { history } = this.d, was = history.present;
    this._coming++;
    try {
      const r = await read();
      if (pick !== this._pick) return false; // another one was asked for since
      if (!r.cancelled && !r.error && history.present !== was && !(await this.mayLeave())) return false;
      return await this._show(r);
    } finally { this._coming--; }
  }

  async _show(r) {
    if (r.cancelled) return false;
    if (r.error) { toast(`Couldn't open the show: ${r.error}.`, { kind: 'error', ms: 6000 }); return false; }
    let data;
    try { data = JSON.parse(r.text); } catch { toast(`Couldn't open "${r.name}": the file is damaged or isn't a show.`, { kind: 'error', ms: 6000 }); return false; }
    if (!this.replace(data, { name: r.name, path: r.path })) return false;
    this.bridge?.opened({ path: r.path, song: this.d.project.song?.name });
    await this._findSong(data, r);
    return true;
  }

  /** Put another show on screen as a fresh document. False (and nothing changed) when it isn't a show. */
  replace(data, { name, path = null }) {
    const { project, history } = this.d;
    const was = { ...project }, text = this.d.toFile(history.present);
    // All of it or nothing: with one show's clips under another one's file name,
    // the next Ctrl+S would write the one over the other.
    try {
      this.d.apply(data);
      Object.assign(project, { name, path, song: data.audioName ? { name: String(data.audioName), length: Number(data.audioLength) || 0 } : null });
      history.reset();
    } catch (e) {
      console.warn('Show failed to open:', e);
      Object.assign(project, was);
      this.d.apply(JSON.parse(text)); // back to what was there
      toast(`Couldn't open "${name}": ${e.message}.`, { kind: 'error', ms: 6000 });
      return false;
    }
    this._turn++;
    this._pick++;  // (one that was still being read comes too late)
    closeOffers(); // ("find the song…" of the show before)
    this.d.clearSong();
    this.d.onReplaced?.();
    return true;
  }

  /** The song an opened show was made for: load it, or say it's missing and help find it. */
  async _findSong(data, r) {
    const { project } = this.d, turn = this._turn, want = project.song;
    const n = (k) => (Array.isArray(data[k]) ? data[k].length : 0);
    const what = `${n('fixtures')} fixture${n('fixtures') === 1 ? '' : 's'}, ${n('cues')} clip${n('cues') === 1 ? '' : 's'}`;
    if (!want) { toast(`Opened "${r.name}": ${what}.`, { kind: 'ok' }); return; }
    const song = await this.d.builtInSong?.(want.name) || (this.bridge ? await this.bridge.readSong({ name: want.name, duration: want.length, show: r.path }) : { missing: true });
    if (turn !== this._turn || project.song !== want) return; // another show, or another song, came in meanwhile
    const there = song.data || song.buffer, plays = there ? await this.d.loadSong(song) : false;
    if (turn !== this._turn || plays === null) return; // …or while it was being read
    if (plays) { toast(`Opened "${r.name}": ${what}, with "${song.name}".`, { kind: 'ok' }); return; }
    toast(`Opened "${r.name}": ${what}. Its song, "${want.name}", ${there ? "can't be read" : "isn't where it was"}.`, { ms: 20000, action: { label: 'Find the song…', run: () => this.d.pickSong() } });
  }

  // ----------------------------------------------------------- safety copy
  _changed() {
    if (!this.bridge) return;
    const { project, history } = this.d;
    this.bridge.setState({ dirty: history.dirty, name: project.name });
    if (!history.dirty) { clearTimeout(this._timer); this._timer = 0; this.bridge.dropCopy(); return; }
    // (not pushed back by further edits: someone working non-stop is covered too)
    this._timer ||= setTimeout(async () => {
      this._timer = 0;
      const r = await this.bridge.keepCopy({ name: project.name, path: project.path, text: this.d.toFile(history.present) });
      if (r?.error) this._noCopy(r.error);
    }, COPY_AFTER);
  }

  _noCopy(why) {
    if (this._warned) return;
    this._warned = true;
    toast(`No safety copy of your changes could be kept: ${why}. Save your show now and then.`, { kind: 'error', ms: 12000 });
  }

  /** Unsaved work from a run that ended badly: { name, at, … } or null. */
  async lost() {
    const c = this.bridge ? await this.bridge.findLost() : null;
    return c && !c.error ? c : null;
  }

  /** Bring that work back. It counts as unsaved, so closing asks about it again. */
  async restore(copy) {
    let data;
    try { data = JSON.parse(copy.text); } catch { this.bridge.dropLost(); return false; }
    if (!this.replace(data, { name: copy.name, path: copy.path })) return false;
    this.d.history.markSaved(null);
    const r = await this.bridge.keepCopy({ name: copy.name, path: copy.path, text: copy.text });
    if (r?.error) this._noCopy(r.error); else this.bridge.dropLost(); // (safe again before the old copy goes)
    await this._findSong(data, { name: copy.name, path: copy.path });
    return true;
  }

  forgetLost() { return this.bridge?.dropLost(); }
}
