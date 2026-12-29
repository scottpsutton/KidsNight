// Turns a sentence into the sound symbols the Kokoro voice reads. Follows kokoro-js 1.2.1 (Apache-2.0).
import { phonemize } from './lib/phonemizer.mjs';

const PUNCTUATION = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g;

function tidy(text) {
  return text
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor').replace(/\bMr\./g, 'Mister').replace(/\bMrs\./g, 'Missus').replace(/\bJr\.?(?=\W|$)/g, 'Junior')
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .trim();
}

export async function toSounds(text, british) {
  const clean = tidy(text), parts = [];
  let at = 0;
  for (const m of clean.matchAll(PUNCTUATION)) {
    if (m.index > at) parts.push(phonemize(clean.slice(at, m.index), british ? 'en' : 'en-us').then(p => p.join(' ')));
    parts.push(m[0]);
    at = m.index + m[0].length;
  }
  if (at < clean.length) parts.push(phonemize(clean.slice(at), british ? 'en' : 'en-us').then(p => p.join(' ')));
  const sounds = (await Promise.all(parts)).join('')
    .replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
  return (british ? sounds : sounds.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di')).trim();
}

// vocab: the model's list of symbols. style: one voice's file, 256 numbers for each length.
export function modelInput(sounds, vocab, style) {
  const ids = [...sounds].map(c => vocab[c]).filter(i => i !== undefined).slice(0, 508);
  const at = ids.length * 256;
  return { ids: [0, ...ids, 0], style: style.slice(at, at + 256) };
}
