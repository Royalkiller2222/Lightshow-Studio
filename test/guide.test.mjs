// Finding things: the search box, and the user guide behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rank, wordsOf } from '../src/ui/CommandPalette.js';
import { GuideReader } from '../src/ui/GuideReader.js';
import { renderMarkdown } from '../src/ui/markdown.js';

const GUIDE = fileURLToPath(new URL('../guide', import.meta.url));
const read = (f) => fs.readFileSync(path.join(GUIDE, f), 'utf8');
const pages = fs.readdirSync(GUIDE).filter((f) => f.endsWith('.md')).map((file) => {
  const md = read(file), { headings } = renderMarkdown(md);
  return { file, md, headings, title: headings[0].text, text: md.split('\n') };
});

test('the search box understands plain words', () => {
  const commands = [['Edit', 'Redo'], ['Edit', 'Undo', 'back mistake'], ['Lasers on screen', 'Colour: red', 'color change'], ['Lasers on screen', 'Spin: turns round and round', 'move'], ['Lasers on screen', 'Pulse: jumps bigger on the beat', 'move'], ['Add look', 'Pulse sweep', 'lights'], ['Show', 'Save as a video…', 'export movie'], ['View', 'More haze', 'fog smoke']]
    .map(([group, title, words = '']) => ({ group, title, words }));
  const best = (typed) => rank(commands, wordsOf(typed))[0]?.title;
  assert.equal(best('red'), 'Colour: red');
  assert.equal(best('redo'), 'Redo');
  assert.equal(best('Make it spin!'), 'Spin: turns round and round');
  assert.equal(best('make it pulse'), 'Pulse: jumps bigger on the beat');
  assert.equal(best('pulse sweep'), 'Pulse sweep');
  assert.equal(best('how do i make a movie?'), 'Save as a video…');
  assert.equal(best('fog'), 'More haze');
  assert.equal(best('xyzzy'), undefined);
  assert.deepEqual(wordsOf('how do i'), ['how', 'do', 'i']); // (nothing but filler: then that)
});

test('a question finds its answer in the guide', () => {
  const guide = { pages, _load: async () => {}, _hits: GuideReader.prototype._hits };
  const top = (typed) => GuideReader.prototype.find.call(guide, wordsOf(typed).join(' ')).map((h) => `${h.file}#${h.hash}`);
  for (const [typed, hash] of [['how do I make a strobe', 'make-a-strobe'], ['hear one part again', 'hear-one-part-again-and-again'], ['bluetooth', 'fix-lights-that-come-before-the-sound'], ['add more lasers', 'add-more-lasers']]) {
    assert.equal(top(typed)[0], `how-do-i.md#${hash}`, typed);
  }
  assert.ok(top('save video').some((h) => h.startsWith('video.md')));
});

test('a numbered list goes on after a picture', () => {
  const { html } = renderMarkdown('1. a\n2. b\n\n![p](img/p.png)\n\n3. c\n   - d\n4. e\n');
  assert.match(html, /^<ol><li>a<\/li><li>b<\/li><\/ol>/);
  assert.match(html, /<ol start="3"><li>c<ul><li>d<\/li><\/ul><\/li><li>e<\/li><\/ol>/);
});

test('every link, heading and picture in the guide is there, and every picture is used', () => {
  const used = new Set();
  for (const p of pages) {
    for (const [, to] of p.md.replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(to)) continue;
      const [file, hash] = to.split('#'), page = file ? pages.find((x) => x.file === file) : p;
      if (/^img\//.test(to)) { assert.ok(fs.existsSync(path.join(GUIDE, to)), `${p.file}: ${to}`); used.add(path.basename(to)); continue; }
      assert.ok(page, `${p.file}: ${to}`);
      if (hash) assert.ok(page.headings.some((h) => h.id === hash), `${p.file}: ${to}`);
    }
  }
  assert.deepEqual(fs.readdirSync(path.join(GUIDE, 'img')).filter((f) => !used.has(f)), []);
  const listed = [...read('README.md').matchAll(/\]\(([\w-]+\.md)\)/g)].map((m) => m[1]);
  assert.deepEqual(pages.map((p) => p.file).filter((f) => f !== 'README.md' && !listed.includes(f)), []); // (the contents make the page list)
});
