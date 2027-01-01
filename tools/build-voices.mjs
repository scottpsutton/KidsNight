// Records every written line in the game, in the voice of whoever says it, into voice/clips/.
// Run it after changing any story text, townsfolk line or VOICES entry in index.html:
//   npm i --no-save playwright onnxruntime-node && node tools/build-voices.mjs
// Only new lines are recorded, and recordings nobody uses any more are removed. Needs ffmpeg.
// It is free: the voice is Kokoro-82M (Apache-2.0), downloaded from huggingface.co into MODEL_DIR.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { toSounds, modelInput } from '../voice/speech.js';

const require = createRequire(process.env.MODULES_FROM || import.meta.url);
const { chromium } = require('playwright');
const ort = require('onnxruntime-node');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const clipDir = join(root, 'voice/clips');
const modelDir = process.env.MODEL_DIR || join(tmpdir(), 'kokoro');
const MODEL = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/';

async function modelFile(path) {
  const file = join(modelDir, path);
  if (!existsSync(file)) {
    const res = await fetch(MODEL + path);
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(file);
}

// 1. Ask the game itself for its lines
const server = createServer((req, res) => {
  const file = join(root, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!existsSync(file) || file.endsWith('/')) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html' : 'application/octet-stream' }).end(readFileSync(file));
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.route(url => url.hostname !== 'localhost', r => r.abort());
const byFile = new Map();   // every family's game: they differ only in the lines that say names
for (const family of ['home', 'jimmy']) {
  await page.goto(`http://localhost:${server.address().port}/index.html?family=${family}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.writtenVoiceLines);
  (await page.evaluate(() => window.writtenVoiceLines())).forEach(l => byFile.set(l.file, l));
}
const lines = [...byFile.values()];
await browser.close();
server.close();

// 2. Record the new ones
mkdirSync(clipDir, { recursive: true });
const todo = lines.filter(l => !existsSync(join(clipDir, `${l.file}.mp3`)));
console.log(`${lines.length} lines, ${todo.length} to record`);
if (todo.length) {
  const session = await ort.InferenceSession.create(new Uint8Array(await modelFile('onnx/model.onnx')));
  const vocab = JSON.parse(await modelFile('tokenizer.json')).model.vocab;
  const styles = {};
  let seconds = 0;
  for (const [i, l] of todo.entries()) {
    const raw = styles[l.voice] ||= new Float32Array(new Uint8Array(await modelFile(`voices/${l.voice}.bin`)).buffer);
    const input = modelInput(await toSounds(l.text, l.voice[0] === 'b'), vocab, raw);
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(input.ids, BigInt), [1, input.ids.length]),
      style: new ort.Tensor('float32', input.style, [1, 256]),
      speed: new ort.Tensor('float32', Float32Array.of(l.speed), [1])
    });
    const audio = Object.values(out)[0].data;
    seconds += audio.length / 24000;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', '24000', '-ac', '1', '-i', '-', '-b:a', '48k', join(clipDir, `${l.file}.mp3`)],
      { input: Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength) });
    if (i % 50 === 49) console.log(`${i + 1} recorded, ${Math.round(seconds)} s of speech`);
  }
}

// 3. Remove the unused ones and list the rest
const used = new Set(lines.map(l => `${l.file}.mp3`));
readdirSync(clipDir).filter(f => f.endsWith('.mp3') && !used.has(f)).forEach(f => unlinkSync(join(clipDir, f)));
writeFileSync(join(root, 'voice/clips.json'), JSON.stringify(lines.map(l => l.file).sort(), null, 0) + '\n');
