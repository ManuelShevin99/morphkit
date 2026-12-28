// Hides private details in every kind of file the Privacy cleaner takes, and proves they are found and gone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { inspect, clean } = require('../src/privacy');
const { Engine } = require('../src/engine');
const { kindOf } = require('../src/kinds');
const { dateInName } = require('../src/details');
const { FFMPEG, ff, describe, exif, withNotes, box, full, u16, u32 } = require('./samples');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'morph-privacy-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const f = (name) => path.join(dir, name);
const SECRETS = /Jane|secret|SN123|iPhone|Colombo|06\.9271/;
const XMP = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description photoshop:City="Colombo" xmp:CreateDate="2026-12-20T15:30:12"><dc:creator><rdf:Seq><rdf:li>Jane &amp; Co</rdf:li></rdf:Seq></dc:creator></rdf:Description></x:xmpmeta>';

const still = ['-f', 'lavfi', '-i', 'testsrc2=s=400x300', '-frames:v', '1'];
ff(...still, '-q:v', '2', '-flags', '+bitexact', f('plain.jpg')); ff(...still, f('plain.png')); ff(...still, '-c:v', 'libwebp', f('plain.webp')); ff(...still, '-c:v', 'libaom-av1', '-cpu-used', '8', f('plain.avif'));
ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('plain.mp4'));

// The picture and sound exactly as they come out of the file, before any turning.
const media = (file) => execFileSync(FFMPEG, ['-v', 'error', '-nostdin', '-noautorotate', '-i', file, '-map', '0:v', '-map', '0:a?', '-f', 'md5', '-'], { windowsHide: true }).toString();
let n = 0;
async function check(file, { finds, date = 'remove' }) {
  const kind = await kindOf(file), found = await inspect(file, kind), out = f(`out-${++n}${path.extname(file)}`);
  assert.deepEqual(found.map((d) => d.id), finds);
  assert.deepEqual(await clean(file, kind, out, { date }), []);
  assert.equal(await kindOf(out), kind);
  assert.equal(media(out), media(file), 'the picture and sound are untouched');
  assert.doesNotMatch(fs.readFileSync(out, 'latin1'), SECRETS);
  assert.deepEqual((await inspect(out, kind)).map((d) => d.id), date === 'keep' ? ['when'] : []);
  return { found: Object.fromEntries(found.map((d) => [d.id, d.value])), out };
}
const chunk = (type, body) => { const b = Buffer.concat([u32(body.length), Buffer.from(type), body, u32(0)]); b.writeUInt32BE(zlib.crc32(b.subarray(4, -4)), b.length - 4); return b; };
const PHONE = ['place', 'when', 'device', 'serial', 'person'];

test('JPG: phone notes, and the way up is kept', async () => {
  fs.writeFileSync(f('phone.jpg'), withNotes(fs.readFileSync(f('plain.jpg'))));
  const { found, out } = await check(f('phone.jpg'), { finds: PHONE });
  assert.deepEqual(found, { place: '-6.92500, 79.86000', when: '20 Dec 2026, 15:30', device: 'Apple iPhone 17 Pro', serial: 'SN12345678', person: 'Jane Tester' });
  ff('-i', out, f('upright.png'));
  assert.match(describe(f('upright.png')), /300x400/, 'still turned upright when opened');
  await check(f('phone.jpg'), { finds: PHONE, date: 'keep' });
});
test('JPG: a video or cropped-off data after the end', async () => {
  const plain = fs.readFileSync(f('plain.jpg'));
  fs.writeFileSync(f('motion.jpg'), Buffer.concat([plain, fs.readFileSync(f('plain.mp4'))]));
  const { out } = await check(f('motion.jpg'), { finds: ['extra'] });
  assert.ok(fs.statSync(out).size <= plain.length);
  fs.writeFileSync(f('tail.jpg'), Buffer.concat([plain, Buffer.from('secret leftovers')]));
  await check(f('tail.jpg'), { finds: ['extra'] });
  fs.writeFileSync(f('padded.jpg'), Buffer.concat([plain, Buffer.alloc(500)]));
  await check(f('padded.jpg'), { finds: [] });
});
test('JPG: editing notes and comments', async () => {
  const b = fs.readFileSync(f('plain.jpg')), part = (mark, body) => Buffer.concat([Buffer.from([0xff, mark]), u16(body.length + 2), body]);
  fs.writeFileSync(f('edited.jpg'), Buffer.concat([b.subarray(0, 2), part(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${XMP}`)), part(0xfe, Buffer.from('secret comment')), b.subarray(2)]));
  const { found } = await check(f('edited.jpg'), { finds: ['place', 'when', 'person', 'words'] });
  assert.equal(found.person, 'Jane & Co');
  await check(f('edited.jpg'), { finds: ['place', 'when', 'person', 'words'], date: 'keep' });
});
test('PNG: AI prompts, notes and leftovers', async () => {
  const b = fs.readFileSync(f('plain.png'));
  fs.writeFileSync(f('ai.png'), Buffer.concat([b.subarray(0, 33), chunk('tEXt', Buffer.from('parameters\0a secret castle, steps: 20')), chunk('zTXt', Buffer.concat([Buffer.from('Author\0\0'), zlib.deflateSync(Buffer.from('Jane Tester'))])),
    chunk('eXIf', exif()), chunk('iTXt', Buffer.from(`XML:com.adobe.xmp\0\0\0\0\0${XMP}`)), b.subarray(33), Buffer.from('secret, cropped away')]));
  const { found } = await check(f('ai.png'), { finds: [...PHONE, 'prompt', 'extra'] });
  assert.equal(found.prompt, 'a secret castle, steps: 20');
  await check(f('ai.png'), { finds: [...PHONE, 'prompt', 'extra'], date: 'keep' });
});
test('WEBP', async () => {
  const b = fs.readFileSync(f('plain.webp')), little = (v) => { const x = Buffer.alloc(4); x.writeUInt32LE(v); return x; };
  const part = (type, body) => Buffer.concat([Buffer.from(type), little(body.length), body, Buffer.alloc(body.length & 1)]);
  const inside = Buffer.concat([Buffer.from('WEBP'), part('VP8X', Buffer.from([0x0c, 0, 0, 0, 0x8f, 1, 0, 0x2b, 1, 0])), b.subarray(12), part('EXIF', exif()), part('XMP ', Buffer.from(XMP))]);
  fs.writeFileSync(f('phone.webp'), Buffer.concat([Buffer.from('RIFF'), little(inside.length), inside]));
  await check(f('phone.webp'), { finds: PHONE });
  await check(f('phone.webp'), { finds: PHONE, date: 'keep' });
});
test('AVIF and HEIC: notes kept as items beside the picture', async () => {
  // Adds an Exif item to a real AVIF. Everything after the list moves, so the picture's own place is corrected.
  const b = fs.readFileSync(f('plain.avif')), find = (type) => { const at = b.indexOf(type) - 4; return { at, end: at + b.readUInt32BE(at) }; };
  const ftyp = b.subarray(0, b.readUInt32BE(0)), meta = find('meta'), data = find('mdat'), mdat = b.subarray(data.at + 8, data.end), notes = Buffer.concat([u32(0), exif()]);
  const keep = ['hdlr', 'pitm', 'iprp'].map((t) => { const x = find(t); return b.subarray(x.at, x.end); });
  const build = (start) => full('meta', 0, ...keep, full('iinf', 0, u16(2), full('infe', 2, u16(1), u16(0), 'av01', '\0'), full('infe', 2, u16(2), u16(0), 'Exif', '\0')),
    full('iloc', 0, Buffer.from([0x44, 0]), u16(2), u16(1), u16(0), u16(1), u32(start), u32(mdat.length), u16(2), u16(0), u16(1), u32(start + mdat.length), u32(notes.length)));
  assert.ok(meta.at > 0);
  fs.writeFileSync(f('phone.avif'), Buffer.concat([ftyp, build(ftyp.length + build(0).length + 8), box('mdat', mdat, notes), box('mpvd', 'secret video')]));
  await check(f('phone.avif'), { finds: [...PHONE, 'extra'] });
  await check(f('phone.avif'), { finds: [...PHONE, 'extra'], date: 'keep' });
});
test('MP4 and MOV: place, date and name', async () => {
  const notes = ['-c', 'copy', '-metadata', 'title=secret', '-metadata', 'artist=Jane Tester', '-metadata', 'creation_time=2026-12-20T10:00:00Z'];
  ff('-i', f('plain.mp4'), ...notes, '-metadata', 'location=+06.9271+079.8612/', f('phone.mp4'));
  const { found } = await check(f('phone.mp4'), { finds: ['place', 'when', 'person', 'app', 'words'] });
  assert.match(found.place, /^6\.927\d+, 79\.861/); assert.equal(found.when, '20 Dec 2026, 10:00 UTC');
  await check(f('phone.mp4'), { finds: ['place', 'when', 'person', 'app', 'words'], date: 'keep' });
  const apple = (key, value) => ['-metadata', `com.apple.quicktime.${key}=${value}`];
  ff('-i', f('plain.mp4'), '-c', 'copy', '-movflags', 'use_metadata_tags', ...apple('location.ISO6709', '-06.9271+079.8612+010/'), ...apple('model', 'iPhone 17 Pro'), ...apple('creationdate', '2026-12-20T15:30:12+0530'), f('phone.mov'));
  assert.equal((await check(f('phone.mov'), { finds: ['place', 'when', 'device', 'app'] })).found.place, '-6.92710, 79.86120');
  // The date was only in the notes. It moves to the movie's own clock.
  const { out } = await check(f('phone.mov'), { finds: ['place', 'when', 'device', 'app'], date: 'keep' });
  assert.equal((await inspect(out, 'mp4'))[0].value, '20 Dec 2026, 10:00 UTC');
});
test('MP4: a route recorded as its own track', async () => {
  fs.writeFileSync(f('gps.srt'), '1\n00:00:00,000 --> 00:00:01,000\nsecret GPS (79.8612, 6.9271)\n');
  ff('-i', f('plain.mp4'), '-i', f('gps.srt'), '-map', '0', '-map', '1', '-c', 'copy', '-c:s', 'mov_text', f('drone.mp4'));
  const { found, out } = await check(f('drone.mp4'), { finds: ['place', 'app'] });
  assert.match(found.place, /route/);
  assert.doesNotMatch(fs.readFileSync(out, 'latin1'), /GPS/);
  const b = fs.readFileSync(f('drone.mp4'));
  b.write('meta', b.indexOf('sbtl'), 'latin1'); b.write('gpmd', b.indexOf('tx3g'), 'latin1');
  fs.writeFileSync(f('action.mp4'), b);
  await check(f('action.mp4'), { finds: ['place', 'app'] });
  fs.writeFileSync(f('talk.srt'), '1\n00:00:00,000 --> 00:00:01,000\nHello there\n');
  ff('-i', f('plain.mp4'), '-i', f('talk.srt'), '-map', '0', '-map', '1', '-c', 'copy', '-c:s', 'mov_text', f('talk.mp4'));
  assert.match(fs.readFileSync((await check(f('talk.mp4'), { finds: ['app'] })).out, 'latin1'), /Hello there/, 'real subtitles stay');
});
// Hides something in the box that holds the picture and sound, where no track points to it.
function hide(name, text, to) {
  const b = fs.readFileSync(f(name)), list = [];
  for (let at = 0; at + 8 <= b.length;) { const size = b.readUInt32BE(at) || b.length - at; list.push(b.subarray(at, at + size)); at += size; }
  const n = list.findLastIndex((x) => x.toString('latin1', 4, 8) === 'mdat');
  list[n] = Buffer.concat([u32(list[n].length + text.length), list[n].subarray(4), Buffer.from(text)]);
  fs.writeFileSync(f(to), Buffer.concat(list));
}
test('MP4: a position hidden where no track uses it', async () => {
  hide('plain.mp4', 'freeGPS secret 6.9271', 'dashcam.mp4');
  assert.match((await check(f('dashcam.mp4'), { finds: ['place', 'app'] })).found.place, /hidden beside/);
  hide('plain.mp4', 'secret leftovers', 'leftover.mp4');
  assert.match((await check(f('leftover.mp4'), { finds: ['app', 'extra'] })).found.extra, /isn’t part of/);
  hide('plain.avif', 'secret leftovers', 'leftover.avif');
  await check(f('leftover.avif'), { finds: ['extra'] });
});
test('every way of storing picture and sound comes through untouched', async () => {
  const video = ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2'], sound = ['-f', 'lavfi', '-i', 'sine=d=2:r=48000', '-ac', '2'], h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '10'];
  const ways = {
    's16.mov': ['-c:a', 'pcm_s16le'], 's24.mov': ['-c:a', 'pcm_s24le'], 's24be.mov': ['-c:a', 'pcm_s24be'], 's32.mov': ['-c:a', 'pcm_s32le'], 'f32.mov': ['-c:a', 'pcm_f32le'], 'f64.mov': ['-c:a', 'pcm_f64le'], 'u8.mov': ['-c:a', 'pcm_u8'], 'ulaw.mov': ['-c:a', 'pcm_mulaw'], 'ima.mov': ['-c:a', 'adpcm_ima_qt'],
    'alac.mov': ['-c:a', 'alac'], 'mp3.mp4': ['-c:a', 'libmp3lame'], 'opus.mp4': ['-c:a', 'libopus'], 'flac.mp4': ['-c:a', 'flac'], 'ac3.mp4': ['-c:a', 'ac3'], 'front.mp4': ['-c:a', 'aac', '-movflags', '+faststart'],
    'pieces.mp4': ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov'], 'pieces2.mp4': ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov+default_base_moof'], 'pieces3.mp4': ['-c:a', 'aac', '-movflags', 'frag_keyframe+separate_moof+omit_tfhd_offset'], 'pieces4.mp4': ['-c:a', 'aac', '-movflags', 'frag_keyframe'], 'cmaf.mp4': ['-c:a', 'pcm_s16le', '-movflags', 'cmaf+frag_keyframe'],
  };
  for (const [name, how] of Object.entries(ways)) {
    ff(...video, ...sound, ...h264, ...how, f(name));
    hide(name, 'secret leftovers', `hidden ${name}`);
    for (const file of [name, `hidden ${name}`]) {
      const out = f(`way-${path.basename(file)}`), found = await inspect(f(file), 'mp4');
      assert.equal(found.some((d) => d.id === 'extra'), file !== name, `${file}: ${JSON.stringify(found)}`);
      assert.deepEqual(await clean(f(file), 'mp4', out, { date: 'remove' }), [], file);
      assert.equal(media(out), media(f(name)), file);
      assert.doesNotMatch(fs.readFileSync(out, 'latin1'), SECRETS, file);
    }
  }
  // Older cameras write "1" as the size of each sound sample, whatever it really is.
  const b = fs.readFileSync(f('s16.mov')); let at = -1, changed = 0;
  while ((at = b.indexOf('stsz', at + 1)) > 0) if (b.readUInt32BE(at + 8) === 4) { b.writeUInt32BE(1, at + 8); changed++; }
  assert.equal(changed, 1);
  fs.writeFileSync(f('ones.mov'), b);
  assert.deepEqual(await clean(f('ones.mov'), 'mp4', f('ones-out.mov'), { date: 'remove' }), []);
  assert.equal(media(f('ones-out.mov')), media(f('s16.mov')));
});
test('HDR photos: people are told that the extra brightness goes', async () => {
  const plain = fs.readFileSync(f('plain.jpg')), xmp = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" hdrgm:Version="1.0"/>');
  fs.writeFileSync(f('hdr.jpg'), Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), u16(xmp.length + 2), xmp, plain.subarray(2), plain]));
  const { found } = await check(f('hdr.jpg'), { finds: ['extra', 'hdr', 'other'] });
  assert.match(found.hdr, /less bright/);
});
test('damaged files are refused, never half cleaned', async () => {
  const sources = ['phone.jpg', 'ai.png', 'phone.webp', 'phone.avif', 'phone.mp4', 'drone.mp4'];
  let seed = 7; const random = (max) => { seed = (seed * 48271) % 2147483647; return seed % max; };
  for (const name of sources) {
    const whole = fs.readFileSync(f(name)), kind = await kindOf(f(name));
    for (let i = 0; i < 60; i++) {
      const b = Buffer.from(i % 3 ? whole : whole.subarray(0, 12 + random(whole.length)));
      for (let k = 0; k < 8; k++) b[12 + random(Math.min(b.length - 12, 3000))] = random(256);
      const bad = f(`bad${path.extname(name)}`);
      fs.writeFileSync(bad, b);
      try { assert.ok(Array.isArray(await clean(bad, kind, f('bad-out'), { date: 'remove' }))); } catch (e) { assert.ok(e.message === 'corrupt' || e instanceof RangeError || /out of (range|bounds)/i.test(e.message), e.stack); }
    }
  }
});
test('a serial number that isn’t text', async () => {
  const b = withNotes(fs.readFileSync(f('plain.jpg'))), at = b.indexOf('SN12345678');
  Buffer.from('1013611249216333', 'hex').copy(b, at); b.fill(0, at + 8, at + 10);
  fs.writeFileSync(f('casio.jpg'), b);
  assert.equal((await check(f('casio.jpg'), { finds: PHONE })).found.serial, 'Written in the camera’s own code');
});
test('dates in file names', () => {
  assert.equal(dateInName('IMG_20261220_153012.jpg'), '20 Dec 2026'); assert.equal(dateInName('Screenshot 2026-12-20 at 9.png'), '20 Dec 2026');
  assert.equal(dateInName('invoice 120261220999.jpg'), ''); assert.equal(dateInName('holiday.jpg'), '');
});
test('in the app: a report first, then a copy under a new name', async () => {
  fs.copyFileSync(f('phone.jpg'), f('IMG_20261220_153012.jpg'));
  const engine = new Engine({ ffmpeg: FFMPEG }), out = f('saved');
  const state = (want) => new Promise((ok, no) => engine.on('item', (i) => { if (i.state === want) ok(i); else if (i.state === 'failed') no(new Error(i.error)); }));
  const ready = state('ready');
  engine.add('clean-privacy', [f('IMG_20261220_153012.jpg')]);
  const item = await ready;
  assert.deepEqual(item.media.found.map((d) => d.id), [...PHONE, 'name']);
  assert.ok(fs.existsSync(engine.lookOf(item.id)));
  const done = state('done');
  engine.start('clean-privacy', { date: 'remove', name: 'new' }, out);
  await done;
  assert.match(fs.readdirSync(out).filter((x) => !x.startsWith('.')).join(), /^Photo [0-9a-f]{8}\.jpg$/);
  assert.ok(fs.readFileSync(f('IMG_20261220_153012.jpg')).equals(fs.readFileSync(f('phone.jpg'))), 'the original is untouched');
  engine.shutdown();
});
