// Uses the editor like a person: mouse, keyboard, files. Parts: edit, tools, save, parity, all.
import { fork } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clip, done, ff, fixtures, FX, ok, pixels, probe, project, rms, sleep, sound, TMP } from './lib.ts';
import { open } from './browser.ts';
import { BLENDS, GRAPHICS, MOTIONS, TRANSITIONS } from '../shared/compose.ts';
import { ANIMS, LOOPS, TEXT_ANIMS } from '../shared/text.ts';
import { LOOKS } from '../shared/color.ts';

const near = (a: number, b: number, e = 0.02) => Math.abs(a - b) <= e;
const starts = (s: any) => [...s.project.clips].sort((a: any, b: any) => a.start - b.start).map((c: any) => [+c.start.toFixed(2), +(c.out - c.in).toFixed(2)]);

/** The picture in the editor and the same frame of the exported video. */
async function compare(U: any, tag: string, f: string, t: number, name: string) {
  const { pg } = U; await U.seek(t); const png = await pg.evaluate(async () => { const P = (window as any).__player, w = (ms: number) => new Promise((r) => setTimeout(r, ms)); await w(150); for (let n = 0; n < 60 && (P.dirty || P.waiting); n++) await w(30); await w(60); const b = await P.still(), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let k = 0; k < a.length; k += 8192) s += String.fromCharCode(...a.subarray(k, k + 8192)); return btoa(s); });
        const a = join(TMP, tag + '-p.png'), b = join(TMP, tag + '-e.png'); writeFileSync(a, Buffer.from(png, 'base64')); await ff(['-i', f, '-vf', `select=eq(n\\,${Math.round(t * 30)}),scale=in_color_matrix=bt709:flags=accurate_rnd+full_chroma_int`, '-frames:v', '1', '-pix_fmt', 'rgb24', b]);
        // compare blurred by a few pixels: half-resolution colour in H.264 and the light copy both soften single pixels
        const raw = async (f: string) => (await ff(['-i', f, '-vf', 'scale=240:135:flags=area,format=rgb24', '-f', 'rawvideo', '-'])).stdout as unknown as Buffer, [x, y] = [await raw(a), await raw(b)]; let sum = 0, bad = 0; for (let q = 0; q < x.length; q++) { const d = Math.abs(x[q] - y[q]); sum += d; if (d > 40) bad++; } const mean = sum / x.length, part = bad / x.length; ok(x.length === y.length && mean < 4 && part < 0.02, `${name} at ${t} s looks the same`, `mean ${mean.toFixed(2)}, differing ${(part * 100).toFixed(1)} %`); if (process.env.SHOW) console.log(name, t, mean.toFixed(2), (part * 100).toFixed(2) + ' %');
}

const parts: Record<string, () => Promise<void>> = {
  async edit() {
    const E = await open('edit'), U = await E.page(), { pg } = U;
    // import with the file dialog, a broken file beside good ones
    await U.pick(['count30.mp4', 'red.mp4', 'blue.png', 'tone.mp3', 'junk.mp4'], () => U.text('.panel .btn', 'Import'));
    await U.until(async () => (await U.get()).library.length === 4, 'four files imported'); await U.until(() => pg.$('.up.bad'), 'broken file is reported');
    for (const n of ['count30.mp4', 'red.mp4', 'blue.png']) { await U.btn('Add ' + n); await U.seek(1e9); }
    let s = await U.get(); ok(JSON.stringify(starts(s)) === '[[0,6],[6,4],[10,4]]', 'clips are added one after the other', starts(s)); ok(s.project.width === 640 || s.project.width === 1920, 'shape', s.project.width);
    const [a, b, c] = s.project.clips.map((x: any) => x.id), k = (id: string) => `[data-key="clips:${id}"]`; const pps = await U.pps();
    // trim the end of the first clip by a second and a half: the rest moves up
    let r = await U.box(k(a)); await U.dragBy(r.x + r.width - 3, r.y + 40, -1.5 * pps, 0); s = await U.get(); ok(near(starts(s)[0][1], 4.5, 0.1) && near(starts(s)[1][0], starts(s)[0][1]), 'trim end', starts(s));
    // trim the start of the second
    r = await U.box(k(b)); await U.dragBy(r.x + 3, r.y + 40, 1 * pps, 0); s = await U.get(); ok(near(s.project.clips.find((x: any) => x.id === b).in, 1, 0.1), 'trim start', starts(s));
    await U.key('z', 'Meta'); await U.key('z', 'Meta'); s = await U.get(); ok(JSON.stringify(starts(s)) === '[[0,6],[6,4],[10,4]]', 'undo twice', starts(s));
    await U.key('z', 'Meta', 'Shift'); s = await U.get(); ok(near(starts(s)[0][1], 4.5, 0.1), 'redo'); await U.key('z', 'Meta');
    // reorder: picture to the front
    r = await U.box(k(c)); await U.dragBy(r.x + 40, r.y + 30, -(r.x + 40 - 140), 0); s = await U.get(); ok(s.project.clips.find((x: any) => x.id === c).start === 0 && starts(s).at(-1)![0] === 10, 'reorder', starts(s)); await U.key('z', 'Meta');
    // split with the keyboard, delete the left half
    await pg.click('.ruler', { offset: { x: 130 + 2 * pps, y: 12 } }); ok(near(await U.time(), 2, 0.04), 'click on the ruler', await U.time()); await U.key('Escape'); await U.key('s'); s = await U.get(); ok(s.project.clips.length === 4 && near(starts(s)[0][1], 2, 0.04) && near(starts(s)[1][0], 2, 0.04), 'split', starts(s));
    await pg.click(k(a), { offset: { x: 60, y: 30 } }); await U.key('Backspace'); s = await U.get(); ok(s.project.clips.length === 3 && starts(s)[0][0] === 0 && near(starts(s)[0][1], 4, 0.05), 'delete closes the gap', starts(s)); await U.key('z', 'Meta');
    await pg.click(k(a), { offset: { x: 60, y: 30 } }); await U.key('Backspace', 'Shift'); s = await U.get(); ok(near(starts(s)[0][0], 2, 0.05), 'delete leaves a gap', starts(s)); await U.key('z', 'Meta'); await U.key('z', 'Meta');
    // lift a clip above the main track, and put it back
    r = await U.box(k(c)); const vr = await U.box('[data-key^="clips:"]'); await U.dragBy(r.x + 30, r.y + 30, -5 * pps, -60); s = await U.get(); ok(s.project.overlays?.length === 1 && s.project.clips.length === 2, 'lift to an overlay', [starts(s), vr.y]);
    r = await U.box(`[data-key="overlays:${c}"]`); await U.dragBy(r.x + 30, r.y + 20, 0, 60); s = await U.get(); ok(!s.project.overlays?.length && s.project.clips.length === 3, 'back to the main track', starts(s));
    // fade and volume by dragging on the clip
    r = await U.box(k(a)); await pg.mouse.move(r.x + 60, r.y + 20); let h = await U.box(k(a) + ' .fh.l'); await U.dragBy(h.x + h.width / 2, h.y + h.height / 2, pps, 0); s = await U.get(); ok(near(s.project.clips.find((x: any) => x.id === a).fadeIn, 1, 0.15), 'fade handle', s.project.clips[0].fadeIn);
    h = await U.box(k(a) + ' .vol'); await U.dragBy(h.x + h.width / 2, h.y + h.height / 2, 0, 8); s = await U.get(); const v = s.project.clips.find((x: any) => x.id === a).volume; ok(v > 0.1 && v < 0.8, 'volume line', v);
    await U.text('.tabs button', 'Sound'); await U.value('Volume', '150'); s = await U.get(); ok(s.project.clips.find((x: any) => x.id === a).volume === 1.5, 'volume number');
    // music
    await U.seek(1); await U.btn('Add tone.mp3'); s = await U.get(); ok(s.project.audio.length === 1 && s.project.audio[0].start === 1, 'music at the playhead', s.project.audio); r = await U.box('[data-key^="audio:"]'); await U.dragBy(r.x + 60, r.y + 20, 2 * pps, 0); s = await U.get(); ok(near(s.project.audio[0].start, 3, 0.1), 'move music', s.project.audio[0].start);
    // titles: add, type, drag on the picture
    await U.key('Escape'); await U.seek(1); await U.key('t'); s = await U.get(); const t = s.project.titles[0]; ok(t && t.start === 1, 'T adds a title'); const scr = await U.box('.screen');
    await pg.mouse.click(scr.x + scr.width / 2, scr.y + scr.height / 2, { count: 2 }); await U.until(() => pg.$('.tedit'), 'text editor on the picture'); await pg.keyboard.type('Hello there'); await U.key('Escape'); s = await U.get(); ok(s.project.titles[0].text === 'Hello there', 'type on the picture', s.project.titles[0].text);
    await U.dragBy(scr.x + scr.width / 2, scr.y + scr.height / 2, scr.width * 0.2, scr.height * 0.25); s = await U.get(); ok(near(s.project.titles[0].x, 0.7, 0.03) && near(s.project.titles[0].y, 0.75, 0.04), 'drag the title', [s.project.titles[0].x, s.project.titles[0].y]);
    r = await U.box('.xform i.c:nth-of-type(3)'); await U.dragBy(r.x + r.width / 2, r.y + r.height / 2, 60, 20); s = await U.get(); ok(s.project.titles[0].size > t.size * 1.1, 'resize the title', s.project.titles[0].size);
    // copy, paste, duplicate, nudge, step, jump, marker
    await U.seek(8); await U.key('c', 'Meta'); await U.key('v', 'Meta'); s = await U.get(); ok(s.project.titles.length === 2 && s.project.titles[1].start === 8, 'copy and paste'); await U.key('.'); s = await U.get(); ok(near(s.project.titles[1].start, 8 + 1 / s.project.fps, 1e-3), 'nudge'); await U.key('d', 'Meta'); s = await U.get(); ok(s.project.titles.length === 3, 'duplicate');
    await U.seek(2); await U.key('ArrowRight'); ok(near(await U.time(), 2 + 1 / s.project.fps, 1e-3), 'one frame'); await U.key('Home'); ok((await U.time()) === 0, 'Home'); await U.key('ArrowDown'); ok((await U.time()) > 0, 'next edit'); await U.key('m'); s = await U.get(); ok(s.project.markers?.length === 1, 'marker');
    // playback with sound, then pause
    await U.seek(3); await U.key(' '); await sleep(1500); const st = await pg.evaluate(() => ({ t: (window as any).__player.time, l: (window as any).__player.levels[0], p: (window as any).__player.playing })); await U.key(' '); ok(st.p && st.t > 4 && st.t < 4.8 && st.l > 0.02, 'plays with sound', st);
    // drop files: on the timeline and anywhere else
    const n0 = (await U.get()).library.length, dropFile = (sel: string, name: string, f: string) => pg.evaluate(async (sel, name, b64) => { const e = document.querySelector(sel)!, r = e.getBoundingClientRect(), d = new DataTransfer(), by = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); d.items.add(new File([by], name)); for (const t of ['dragenter', 'dragover', 'drop']) e.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d, clientX: r.left + r.width - 60, clientY: r.top + r.height / 2 })); }, sel, name, readFileSync(join(FX, f)).toString('base64'));
    await dropFile('.panel', 'dropped.jpg', 'photo.jpg'); await U.until(async () => (await U.get()).library.length === n0 + 1, 'drop adds to the library'); const n1 = (await U.get()).project.clips.length;
    await dropFile('.track.clips', 'second.mp4', 'bars.mp4'); await U.until(async () => (await U.get()).project.clips.length === n1 + 1, 'drop on the timeline adds a clip');
    // drag a card from the library to the timeline
    const card = await U.box('[data-media]'), lane = await U.box('.track.overlays, .track.clips'), n2 = (await U.get()).project; await pg.mouse.move(card.x + 40, card.y + 40); await pg.mouse.down(); await pg.mouse.move(card.x + 80, card.y + 60, { steps: 3 }); await pg.mouse.move(lane.x + 300, lane.y + 30, { steps: 8 }); await sleep(80); await pg.mouse.move(lane.x + 310, lane.y + 32, { steps: 3 }); await sleep(80); await pg.mouse.up(); await U.until(async () => { const p = (await U.get()).project; return p.clips.length + (p.overlays?.length || 0) === n2.clips.length + (n2.overlays?.length || 0) + 1; }, 'drag a card onto the timeline');
    await U.key('a', 'Meta'); await U.key('Backspace'); s = await U.get(); ok(!s.project.clips.length && !s.project.titles.length && !s.project.audio.length, 'select all and delete'); await U.key('z', 'Meta'); s = await U.get(); ok(s.project.clips.length === n2.clips.length + 1 || s.project.overlays?.length, 'and undo'); await U.saved(); const srv = (await E.api.call('GET', '/api/projects/' + s.project.id)).j; ok(srv.clips.length === s.project.clips.length && srv.titles.length === s.project.titles.length, 'the server has it all');
    ok(!E.problems.length, 'no errors in the page', E.problems); await E.close();
  },

  async tools() {
    await ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=8', '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*300*t)*(lt(mod(t,4),2))':s=48000:d=8", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'talk.mp4']);
    const E = await open('tools'), U = await E.page(), { pg } = U, first = async () => (await U.get()).project.clips[0];
    await U.pick(['talk.mp4', 'count30.mp4', 'tone.wav'], () => U.text('.panel .btn', 'Import')); await U.until(async () => (await U.get()).library.filter((m: any) => m.info.peaks).length === 3, 'sound waves', 15000);
    await U.btn('Add talk.mp4'); let s = await U.get(); const k = `[data-key="clips:${s.project.clips[0].id}"]`;
    // captions from a script land where somebody speaks
    await U.text('.rail button', 'Captions'); await pg.click('[aria-label=Script]'); await pg.keyboard.type('One two three four. Five six seven eight.'); await U.btn('Create captions'); await U.until(async () => (await U.get()).project.captions?.length === 2, 'captions'); s = await U.get(); ok(near(s.project.captions[0].start, 0, 0.15) && near(s.project.captions[1].start, 4, 0.25) && s.project.captions[1].end < 6.3, 'captions follow the voice', s.project.captions);
    // silence
    await pg.click(k, { offset: { x: 60, y: 30 }, button: 'right' }); await U.menu('Remove silent parts…'); await U.until(async () => !(await pg.$('dialog [aria-label="Remove them"]:disabled')), 'silence found'); await U.btn('Remove them'); s = await U.get(); const len = s.project.clips.reduce((q: number, c: any) => q + c.out - c.in, 0); ok(s.project.clips.length === 2 && len > 3.9 && len < 4.6, 'silent parts are cut', [s.project.clips.length, len]); await U.key('z', 'Meta'); ok((await U.get()).project.clips.length === 1, 'silence undo');
    // speed keeps the content, freeze adds a still, reverse makes a new file
    await pg.click(k, { offset: { x: 60, y: 30 } }); await U.text('.tabs button', 'Speed'); await U.text('.inspector .btns button', '2×'); let c = await first(); ok(c.speed === 2, 'speed'); ok(near(+(await pg.$eval(k, (e) => (e as HTMLElement).dataset.end!)), 4, 0.05), 'twice as fast is half as long'); await U.key('z', 'Meta');
    await U.seek(3); await U.key('F', 'Shift'); await U.until(async () => (await U.get()).project.clips.length === 3, 'freeze frame'); s = await U.get(); ok(JSON.stringify(starts(s)) === '[[0,3],[3,2],[5,5]]', 'freeze in the middle', starts(s)); await U.key('z', 'Meta');
    await pg.click(k, { offset: { x: 60, y: 30 }, button: 'right' }); await U.menu('Play backwards'); const id0 = (await first()).mediaId; await U.until(async () => (await first()).mediaId !== id0, 'reversed', 15000); c = await first(); ok(near(c.out - c.in, 8, 0.1), 'reverse keeps the length', c.out - c.in); await U.key('z', 'Meta');
    await pg.click(k, { offset: { x: 60, y: 30 }, button: 'right' }); await U.menu('Detach sound'); s = await U.get(); ok(s.project.audio.length === 1 && s.project.clips[0].muted, 'detach sound'); await U.key('z', 'Meta');
    // looks, transitions, elements, emoji, sounds
    await pg.click(k, { offset: { x: 60, y: 30 } }); await U.text('.rail button', 'Looks'); await U.text('.panel .tile', 'Teal & orange'); ok((await first()).color?.look === 'teal', 'look', (await first()).color);
    await U.seek(4); await U.key('s'); await U.text('.rail button', 'Transitions'); await U.text('.panel .tile', 'Dissolve'); await sleep(300); s = await U.get(); ok(s.project.clips.some((x: any) => x.transition?.type === 'dissolve'), 'transition'); await U.value('Length', '1'); s = await U.get(); ok(s.project.clips.some((x: any) => x.transition?.duration === 1), 'transition length'); await U.key('k');
    await U.text('.rail button', 'Elements'); await U.text('.panel .tile', 'Blur area'); await U.btn('Add 🔥'); s = await U.get(); ok(s.project.graphics.length === 1 && s.project.titles.length === 1, 'elements'); await U.text('.rail button', 'Sound'); await U.btn('Add Whoosh'); await U.until(async () => (await U.get()).project.audio.length === 1, 'sound effect', 10000);
    // keyframes: two scale values, moving between them
    await U.key('Escape'); await pg.click(k, { offset: { x: 60, y: 30 } }); await U.text('.tabs button', 'Picture'); await U.seek(0); await U.btn('Add keyframe for Scale'); await U.seek(2); await U.value('Scale', '200'); c = await first(); ok(c.keyframes?.scale?.length === 2 && c.keyframes.scale[1].v === 2, 'keyframes', c.keyframes); await U.seek(1); ok((await pg.$eval('.inspector [aria-label="Scale value"]', (e) => (e as HTMLInputElement).value)).startsWith('150'), 'value between keyframes');
    // project shape, locked track, muted track, zoom keys
    await U.key('Escape'); await U.text('.inspector .shapes button', '9:16'); s = await U.get(); ok(s.project.height > s.project.width, 'upright'); await U.btn('Lock Main'); const before = JSON.stringify((await U.get()).project.clips); let r = await U.box(k); await U.dragBy(r.x + 40, r.y + 30, 120, 0); ok(JSON.stringify((await U.get()).project.clips) === before, 'a locked track stays'); await U.btn('Unlock Main'); const z = await U.pps(); await U.key('+'); ok((await U.pps()) > z, 'zoom');
    // voice-over with a (fake) microphone
    // (headless Chrome never answers for its own test microphone, so a tone stands in for it)
    await pg.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { const a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream; }; });
    await U.seek(1); await U.btn('Record voice-over'); await U.until(async () => !(await pg.$('dialog .btn.primary:disabled')), 'microphone'); await U.text('dialog .btn', 'Record'); await sleep(1600); await U.text('dialog .btn', 'Stop'); await U.until(async () => (await U.get()).project.audio.length === 2, 'voice-over is placed', 15000); s = await U.get(); const vo = s.project.audio.at(-1); ok(near(vo.start, 1, 0.04) && vo.out > 1, 'voice-over', vo);
    // choose a part of a file first
    await U.text('.rail button', 'Media'); const card = (await U.get()).library.find((m: any) => m.name === 'count30.mp4').id; const n = s.project.clips.length; await pg.click(`[data-media="${card}"]`, { count: 2 }); await U.until(() => pg.$('.srcbar'), 'source window'); r = await U.box('.srcbar'); await pg.mouse.click(r.x + r.width / 3, r.y + r.height / 2); await U.btn('Start here', 'dialog'); await pg.mouse.click(r.x + (r.width * 2) / 3, r.y + r.height / 2); await U.btn('End here', 'dialog'); await U.btn('Add at the end', 'dialog'); s = await U.get(); const l = s.project.clips.find((q: any) => q.mediaId === card); ok(s.project.clips.length === n + 1 && near(l.in, 2, 0.15) && near(l.out, 4, 0.15), 'part of a file', l);
    ok(!E.problems.length, 'no errors in the page', E.problems); await E.close();
  },

  async save() {
    const E = await open('save'), U = await E.page(), { pg } = U; const m = (await E.api.upload('bars.mp4')).j, p = (await E.api.call('POST', '/api/projects', project({ name: 'Shared', clips: [clip('a', m.id, 0, 0, 4), clip('b', m.id, 4, 4, 8)] }))).j;
    await pg.goto(E.srv.url + '/?project=' + p.id); await U.until(async () => (await U.get()).project.id === p.id, 'project opens');
    // reload at once after a change, before anything was sent
    await pg.evaluate(() => (window as any).__offcut.edit('x', (q: any) => ({ ...q, name: 'Changed at the last moment' }))); await pg.reload(); await U.until(async () => (await U.get()).project.name === 'Changed at the last moment', 'nothing is lost by a reload'); await U.saved(); ok((await E.api.call('GET', '/api/projects/' + p.id)).j.name === 'Changed at the last moment', 'and it reaches the server');
    // somebody else saves in between
    const cur = (await E.api.call('GET', '/api/projects/' + p.id)).j; await E.api.call('PUT', '/api/projects/' + p.id, { ...cur, name: 'Theirs' }); await pg.click('.title input', { count: 3 }); await pg.keyboard.type('Mine'); await U.until(() => pg.$('dialog[aria-label*="changed somewhere else"]'), 'conflict is shown'); ok((await E.api.call('GET', '/api/projects/' + p.id)).j.name === 'Theirs', 'nothing was overwritten'); await U.btn('Save mine as a copy'); await U.until(async () => (await U.get()).project.id !== p.id, 'copy'); await U.saved(); const all = (await E.api.call('GET', '/api/projects')).j.projects.map((x: any) => x.name); ok(all.includes('Theirs') && all.some((x: string) => x.startsWith('Mine')), 'both versions exist', all);
    // the server goes away and comes back while somebody works
    const port = E.srv.port; await E.srv.stop('SIGKILL'); await pg.click('.title input', { count: 3 }); await pg.keyboard.type('Offline work'); await U.until(async () => (await U.get()).save === 'offline', 'offline is shown'); const { startServer } = await import('./lib.ts'), again = await startServer(join(TMP, 'ui-save'), port); await U.saved(); const id = (await U.get()).project.id; ok((await E.api.call('GET', '/api/projects/' + id)).j.name === 'Offline work', 'saved after the server is back'); E.problems.length = 0;
    // export and download
    await U.key('Escape'); await pg.mouse.click(600, 890); await U.key('e', 'Meta'); await U.btn('Export video'); await U.until(() => pg.$('.exports .done a[download]'), 'export finishes', 40000); await pg.click('.exports .done a[download]'); const f = await U.until(() => readdirSync(E.dl).find((x) => x.endsWith('.mp4')), 'download'); const i = await probe(join(E.dl, f), ['-show_streams']); ok(i.streams[0].codec_name === 'h264' && i.streams[0].width === 640 && +i.streams[0].nb_frames === 240 && i.streams[1].codec_name === 'aac', 'downloaded video', [f, i.streams[0]?.nb_frames]); await U.btn('Close', 'dialog');
    // earlier versions, project list, new project, back
    await U.btn('Projects'); await U.until(async () => (await pg.$$('.plist > div')).length === 2, 'project list'); await U.text('.shapes.new button', 'NewUpright'); let s = await U.get(); ok(s.project.height === 1920 && !s.project.id && !s.project.clips.length, 'new project'); await pg.goto(`${E.srv.url}/?project=${id}`); await U.until(async () => (await U.get()).project.id === id, 'open by link'); await pg.goto(`${E.srv.url}/?project=nothing`); await U.until(() => pg.$('.toasts .error'), 'unknown project is explained'); await pg.goto(E.srv.url + '/'); await sleep(500); s = await U.get(); ok(s.project.id === id, 'opens the last project again', s.project.id);
    ok(!E.problems.length, 'no errors in the page', E.problems); await again.stop(); await E.close().catch(() => {});
  },

  /** The same project in the preview and in the exported video: picture and sound. */
  async parity() {
    const E = await open('parity'), { call, upload, exportNow, file } = E.api, M: any = {}; await Promise.all(['bars.mp4', 'portrait.mp4', 'hdr.mov', 'photo.jpg', 'tone.mp3', 'anam.mp4', 'red.mp4', 'talk2.mp4'].map(async (f) => { M[f] = (await upload(f)).j; if (!M[f].id) console.log(f, M[f]); }));
    const c = (id: string, f: string, a: number, i: number, o: number, x: any = {}) => clip(id, M[f].id, a, i, o, x), W = 960, H = 540;
    const cases: [string, any, number[]][] = [
      ['plain, fades, look, transition', { clips: [c('a', 'bars.mp4', 0, 1, 3, { fadeIn: 1 }), c('b', 'portrait.mp4', 2, 0, 2, { background: 'blur', transition: { type: 'dissolve', duration: 1 } }), c('d', 'photo.jpg', 4, 0, 2, { color: { look: 'teal', contrast: 0.3, saturation: 0.4 }, motion: 'in', transition: { type: 'slide-left', duration: 0.6 } }), c('e', 'hdr.mov', 6, 0, 1.5, { fit: 'fill', fadeOut: 1 })] }, [0.5, 1.5, 2.1, 3, 4, 5, 6.5, 7]],
      ['effects', { clips: [c('a', 'bars.mp4', 0, 0, 2, { color: { blur: 0.5 } }), c('b', 'bars.mp4', 2, 2, 4, { color: { sharpen: 0.8, vignette: 0.7 } }), c('d', 'anam.mp4', 4, 0, 1, { crop: { l: 0.1, t: 0.2, r: 0, b: 0 }, rotation: 12, scale: 0.8 })], overlays: [c('o', 'red.mp4', 0, 0, 3, { track: 1, scale: 0.4, x: 0.7, y: 0.3, radius: 0.3, borderWidth: 0.01, shadow: 0.6 }), c('q', 'bars.mp4', 3, 0, 2, { track: 1, scale: 0.5, x: 0.3, y: 0.7, chroma: { color: '#00ff00', similarity: 0.3, smooth: 0.1, spill: 0.5 }, shape: 'circle' })], graphics: [{ id: 'g1', kind: 'blur', x: 0.3, y: 0.3, w: 0.3, h: 0.3, start: 2, end: 4 }, { id: 'g2', kind: 'pixelate', x: 0.7, y: 0.7, w: 0.2, h: 0.3, start: 2, end: 4 }, { id: 'g3', kind: 'arrow', x: 0.5, y: 0.5, w: 0.3, h: 0.1, strokeWidth: 0.016, color: '#ffffff', start: 1, end: 5 }] }, [0.5, 1.5, 2.5, 3.5, 4.5]],
      ['text', { clips: [c('a', 'red.mp4', 0, 0, 4)], titles: [{ id: 't', text: 'Hello Wörld 🌊', start: 0, end: 4, x: 0.5, y: 0.3, size: 0.16, color: '#ffffff', font: 'Anton', weight: 400, shadow: 0.6, strokeWidth: 0.05, strokeColor: '#000000' }, { id: 'u', text: 'two lines\nof text', start: 1, end: 3, x: 0.5, y: 0.65, size: 0.09, color: '#ffd23f', background: '#101010', backgroundOpacity: 0.8, animIn: { type: 'rise', duration: 0.5 }, animOut: { type: 'fade', duration: 0.5 } }], captions: [{ id: 'k', start: 0.5, end: 3.5, text: 'the words light up now' }], captionStyle: { mode: 'highlight', font: 'Poppins', weight: 700 } }, [0.5, 1.2, 2, 2.8, 3.8]],
      ['sound', { clips: [c('a', 'bars.mp4', 0, 0, 3, { volume: 1.5, fadeIn: 0.5, speed: 1.5 }), c('b', 'portrait.mp4', 2, 0, 2, { volume: 0.5, fadeOut: 1, transition: { type: 'dissolve', duration: 0.5 } })], audio: [{ ...c('m', 'tone.mp3', 1, 0, 3, { volume: 0.4, fadeOut: 1, duck: 0.6, pan: -0.5 }) }] }, [1]],
    ];
    const U = await E.page(), { pg } = U;
    await U.until(async () => (await call('GET', '/api/library')).j.media.every((m: any) => (m.type !== 'video' || m.info.proxy) && (!m.hasAudio || m.info.peaks)), 'light copies', 40000);
    const jobs = await Promise.all(cases.map(async ([n, o], i) => { const p = await call('POST', '/api/projects', project({ width: W, height: H, ...o })); if (p.s !== 201) { ok(false, n, p.j); return null; } const x = await exportNow(p.j.id, { quality: 'high' }); ok(x.status === 'done', n + ' exports', x); return { p: p.j, f: await file(x.id, `parity${i}.mp4`) }; }));
    for (const [i, [name, , times]] of cases.entries()) {
      const j = jobs[i]; if (!j) continue; await pg.goto(E.srv.url + '/?project=' + j.p.id); await U.until(async () => (await U.get()).project.id === j.p.id, 'opens'); await pg.evaluate(() => document.fonts.ready); await sleep(600);
      if (name !== 'sound') for (const t of times) {
        await compare(U, `par-${i}-${t}`, j.f, t, name);
      } else {
        const pcm = await pg.evaluate(async () => { const P = (window as any).__player, keep: number[] = [], G = P.gotBlock; return new Promise<number[]>((res) => { P.gotBlock = (m: any) => { if (m.run === P.run) for (let q = 0; q < m.L.length; q++) keep.push((m.L[q] + m.R[q]) / 2); G.call(P, m); if (keep.length >= 48000 * 3.6) { P.gotBlock = G; P.pause(); res(keep.filter((_, q) => q % 1 === 0).map((v) => Math.round(v * 1e4) / 1e4)); } }; P.seek(0); P.play(); }); });
        const e = await sound(j.f, true), a = Float32Array.from(pcm); for (let t = 0; t < 3.5; t += 0.25) { const u = rms(a, t, t + 0.25), v = rms(e, t, t + 0.25); ok(Math.abs(u - v) < 0.012 + v * 0.06, `sound at ${t} s`, [u, v]); if (process.env.SHOW) console.log('sound', t, u.toFixed(4), v.toFixed(4)); }
      }
    }
    void pixels; ok(!E.problems.length, 'no errors in the page', E.problems); await E.close();
  },
  /** Every transition, look, animation, blend and shape once. */
  async all() {
    const E = await open('all'), { call, upload, exportNow, file } = E.api, A = (await upload('bars.mp4')).j.id, B = (await upload('photo.jpg')).j.id, base = (o: any) => project({ width: 640, height: 360, fps: 30, ...o });
    const seq = (l: string[], f: (k: string, i: number) => any) => l.map((k, i) => clip('c' + i, i % 2 ? B : A, i, i % 2 ? 0 : (i % 6), i % 2 ? 1 : (i % 6) + 1, { fit: 'fill', ...f(k, i) }));
    const tr = TRANSITIONS.map((x) => x[0]), looks = Object.keys(LOOKS), an = [...new Set([...ANIMS, ...TEXT_ANIMS].map((x) => x[0]))].filter((x) => x !== 'none'), bl = BLENDS.map((x) => x[0]), mo = MOTIONS.map((x) => x[0]), lo = LOOPS.map((x) => x[0]), gr = GRAPHICS.map((x) => x[0]);
    const cases: [string, any, string[], number][] = [
      ['transition', { clips: seq(['', ...tr], (k) => (k ? { transition: { type: k, duration: 0.6 } } : {})) }, ['', ...tr], 0.1],
      ['look', { clips: seq(looks, (k) => ({ color: { look: k } })) }, looks, 0.5],
      ['text animation', { clips: seq(an, () => ({})), titles: an.map((k, i) => ({ id: 't' + i, text: 'Some words here', start: i, end: i + 1, x: 0.5, y: 0.5, size: 0.14, color: '#ffffff', strokeWidth: 0.06, animIn: { type: k, duration: 0.6 } })) }, an, 0.3],
      ['blend and camera', { clips: seq(bl, (_k, i) => ({ motion: mo[i % mo.length] })), overlays: bl.map((k, i) => clip('o' + i, i % 2 ? A : B, i, 0, 1, { track: 1, scale: 0.6, blend: k, opacity: 0.9, animIn: { type: an[i % an.length], duration: 0.4 } })) }, bl, 0.5],
      ['shape and loop', { clips: seq(gr, () => ({})), graphics: gr.map((k, i) => ({ id: 'g' + i, kind: k, start: i, end: i + 1, x: 0.45, y: 0.5, w: 0.4, h: 0.4, color: '#ffd23f', rotation: 10 })), titles: gr.map((_k, i) => ({ id: 'l' + i, text: 'loop 🔥', start: i, end: i + 1, x: 0.5, y: 0.85, size: 0.12, color: '#ffffff', loop: lo[i % lo.length] })) }, gr, 0.6],
    ];
    const U = await E.page(); await U.until(async () => (await call('GET', '/api/library')).j.media.every((m: any) => m.type !== 'video' || m.info.proxy), 'light copies', 30000);
    const jobs = await Promise.all(cases.map(async ([n, o], i) => { const p = await call('POST', '/api/projects', base(o)); if (p.s !== 201) { ok(false, n, p.j); return null; } const x = await exportNow(p.j.id, { quality: 'high' }); ok(x.status === 'done', n + ' exports', x); return { p: p.j, f: await file(x.id, `all${i}.mp4`) }; }));
    for (const [i, [name, , list, off]] of cases.entries()) { const j = jobs[i]; if (!j) continue; await U.pg.goto(E.srv.url + '/?project=' + j.p.id); await U.until(async () => (await U.get()).project.id === j.p.id, 'opens'); await U.pg.evaluate(() => document.fonts.ready); await sleep(500); for (const [n, k] of list.entries()) await compare(U, `all-${i}-${n}`, j.f, n + off, `${name} ${k}`); }
    ok(!E.problems.length, 'no errors in the page', E.problems); await E.close();
  },
};
const want = process.argv[2];
if (want) { const t = setTimeout(() => { console.log(want, 'took too long'); process.exit(1); }, 75000); try { await parts[want](); } catch (e) { ok(false, want, (e as Error).stack); } clearTimeout(t); done(want); }
else { await fixtures(); const r = await Promise.all(Object.keys(parts).map((p) => new Promise<number>((res) => fork(import.meta.filename, [p]).on('exit', (c) => res(c ?? 1))))); process.exit(r.some(Boolean) ? 1 : 0); }
