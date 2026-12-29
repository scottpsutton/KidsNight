// Makes speech on this computer, for free, so it is part of the page and goes to the TV when the tab is cast.
import * as ort from './lib/ort.wasm.min.mjs';
import { toSounds, modelInput } from './speech.js';

const MODEL = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/';
const STORE = 'hero-kids-voice-1';   // the browser keeps the 92 MB voice, so it downloads only once
const styles = new Map();

async function stored(path) {
  const url = MODEL + path;
  const store = await caches.open(STORE).catch(() => null);
  const kept = await store?.match(url);
  if (kept) return kept;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  if (store) await store.put(url, res.clone()).catch(() => {});
  return res;
}

const styleOf = voice => {
  if (!styles.has(voice)) {
    const p = stored(`voices/${voice}.bin`).then(r => r.arrayBuffer()).then(b => new Float32Array(b));
    p.catch(() => styles.delete(voice));
    styles.set(voice, p);
  }
  return styles.get(voice);
};

async function start() {
  const threads = self.crossOriginIsolated ? Math.max(1, Math.min(8, Math.ceil(navigator.hardwareConcurrency / 2), navigator.hardwareConcurrency - 1)) : 1;
  ort.env.wasm.numThreads = navigator.hardwareConcurrency <= 4 && threads > 1 ? navigator.hardwareConcurrency : threads;
  ort.env.wasm.wasmPaths = new URL('./lib/', import.meta.url).href;
  const [model, tokenizer] = await Promise.all([
    stored('onnx/model_quantized.onnx').then(r => r.arrayBuffer()),
    stored('tokenizer.json').then(r => r.json())
  ]);
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return { session, vocab: tokenizer.model.vocab };
}
const ready = start();
ready.then(() => postMessage({ type: 'ready', threads: ort.env.wasm.numThreads }), err => postMessage({ type: 'failed', error: err.message }));

let queue = Promise.resolve();
let newest = 0;   // sentences from an older reading are skipped

async function speak({ id, reading, text, voice, speed }) {
  if (reading < newest) return postMessage({ type: 'skipped', id });
  try {
    const { session, vocab } = await ready;
    const input = modelInput(await toSounds(text, voice[0] === 'b'), vocab, await styleOf(voice));
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(input.ids, BigInt), [1, input.ids.length]),
      style: new ort.Tensor('float32', input.style, [1, 256]),
      speed: new ort.Tensor('float32', Float32Array.of(speed), [1])
    });
    const audio = Float32Array.from(Object.values(out)[0].data);
    postMessage({ type: 'audio', id, audio, rate: 24000 }, [audio.buffer]);
  } catch (err) {
    postMessage({ type: 'skipped', id, error: err.message });
  }
}
onmessage = ({ data }) => {
  if (data.reading > newest) newest = data.reading;
  if (data.text) queue = queue.then(() => speak(data));
};
