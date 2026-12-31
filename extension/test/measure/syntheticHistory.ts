import type { Conversation, Message } from '@stowlet/shared';

/**
 * A made-up chat history for measurements. No real conversation is involved.
 *
 * Words are drawn from a made-up vocabulary with a Zipf distribution (a few words very often,
 * most words rarely), which is how natural text behaves and what decides the size of a search
 * index. The numbers that shape a chat are assumptions, stated here so a result can be judged:
 * 1 to 40 exchanges per chat (most are short), about 40 words per question and 250 per answer.
 */
const VOCABULARY = 120_000;
const SYLLABLES = [
  'ka',
  'lo',
  'mi',
  'ter',
  'san',
  'vu',
  'pre',
  'dor',
  'el',
  'ny',
  'qua',
  'fi',
  'zen',
  'tor',
  'bal',
  'ri',
  'os',
  'um',
  'che',
  'gra',
  'ple',
  'sto',
  'wen',
  'dix',
  'hal',
  'jo',
  'ku',
  'lem',
  'nar',
  'pio',
];

/** Small deterministic generator, so every run measures the same history. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wordAt(rank: number): string {
  let n = rank;
  let word = '';
  do {
    word += SYLLABLES[n % SYLLABLES.length] ?? 'x';
    n = Math.floor(n / SYLLABLES.length);
  } while (n > 0);
  return word;
}

export function createHistory(seed = 1): (index: number) => Conversation {
  const random = mulberry32(seed);
  // Zipf with exponent 1: rank = V^u - 1, u uniform. Rank 0 is the most common word.
  const word = (): string => wordAt(Math.floor(Math.pow(VOCABULARY, random())) - 1);
  const text = (words: number): string => {
    const out: string[] = [];
    for (let i = 0; i < words; i += 1) out.push(word());
    return out.join(' ');
  };
  return (index) => {
    // Most chats are short; a few are long.
    const exchanges = 1 + Math.floor(Math.pow(random(), 3) * 40);
    const messages: Message[] = [];
    for (let i = 0; i < exchanges; i += 1) {
      messages.push({ role: 'user', text: text(20 + Math.floor(random() * 40)), ts: null });
      messages.push({ role: 'assistant', text: text(100 + Math.floor(random() * 300)), ts: null });
    }
    const at = 1_700_000_000_000 + index * 60_000;
    return { id: `chat-${index}`, title: text(5), createdAt: at, updatedAt: at, messages };
  };
}
