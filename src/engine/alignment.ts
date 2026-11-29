import { AccuracyMode, AlignedToken, AlignmentResult } from '../types/offbook';

const FILLER_WORDS = new Set([
  'um',
  'uh',
  'er',
  'erm',
  'ah',
  'hmm',
  'mm',
]);

const FUNCTION_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'and',
  'or',
  'but',
  'that',
  'this',
  'it',
  'is',
  'be',
  'for',
  'with',
  'as',
  'by',
]);

const CONTRACTION_EXPANSIONS: Record<string, string[]> = {
  "don't": ['do', 'not'],
  "doesn't": ['does', 'not'],
  "didn't": ['did', 'not'],
  "can't": ['cannot'],
  "cannot": ['can', 'not'],
  "won't": ['will', 'not'],
  "wouldn't": ['would', 'not'],
  "couldn't": ['could', 'not'],
  "shouldn't": ['should', 'not'],
  "isn't": ['is', 'not'],
  "aren't": ['are', 'not'],
  "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'],
  "haven't": ['have', 'not'],
  "hasn't": ['has', 'not'],
  "hadn't": ['had', 'not'],
  "i'm": ['i', 'am'],
  "i've": ['i', 'have'],
  "i'll": ['i', 'will'],
  "i'd": ['i', 'would'],
  "you're": ['you', 'are'],
  "you've": ['you', 'have'],
  "you'll": ['you', 'will'],
  "you'd": ['you', 'would'],
  "we're": ['we', 'are'],
  "we've": ['we', 'have'],
  "we'll": ['we', 'will'],
  "they're": ['they', 'are'],
  "they've": ['they', 'have'],
  "they'll": ['they', 'will'],
  "he's": ['he', 'is'],
  "she's": ['she', 'is'],
  "it's": ['it', 'is'],
  "that's": ['that', 'is'],
  "there's": ['there', 'is'],
  "what's": ['what', 'is'],
  "who's": ['who', 'is'],
  "let's": ['let', 'us'],
};

const HOMOPHONE_GROUPS: string[][] = [
  ['to', 'too', 'two'],
  ['there', 'their', 'theyre'],
  ['your', 'youre'],
  ['its', 'it'],
  ['hear', 'here'],
  ['know', 'no'],
  ['knew', 'new'],
  ['write', 'right', 'rite'],
  ['sea', 'see'],
  ['peace', 'piece'],
  ['wait', 'weight'],
  ['weather', 'whether'],
  ['hour', 'our'],
  ['whole', 'hole'],
  ['soul', 'sole'],
  ['night', 'knight'],
  ['son', 'sun'],
  ['one', 'won'],
  ['for', 'four'],
  ['by', 'buy', 'bye'],
  ['bare', 'bear'],
  ['break', 'brake'],
  ['dear', 'deer'],
  ['fair', 'fare'],
  ['grate', 'great'],
  ['heel', 'heal'],
  ['maid', 'made'],
  ['mail', 'male'],
  ['meat', 'meet'],
  ['pair', 'pear', 'pare'],
  ['plain', 'plane'],
  ['rain', 'reign', 'rein'],
  ['read', 'red'],
  ['road', 'rode'],
  ['scene', 'seen'],
  ['sail', 'sale'],
  ['stare', 'stair'],
  ['steal', 'steel'],
  ['tail', 'tale'],
  ['threw', 'through'],
  ['vain', 'vein', 'vane'],
  ['waist', 'waste'],
  ['weak', 'week'],
  ['wear', 'where'],
  ['wood', 'would'],
  ['aloud', 'allowed'],
  ['passed', 'past'],
  ['principal', 'principle'],
  ['stationary', 'stationery'],
  ['bough', 'bow'],
  ['flower', 'flour'],
  ['eye', 'i'],
  ['oh', 'o'],
];

const HOMOPHONE_MAP = new Map<string, Set<string>>();
for (const group of HOMOPHONE_GROUPS) {
  const s = new Set(group);
  for (const word of group) {
    HOMOPHONE_MAP.set(word, s);
  }
}

export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9']/g, '')
    .replace(/^'+|'+$/g, '');
}

function stripApostrophe(w: string): string {
  return w.replace(/'/g, '');
}

export function tokenizeDisplay(text: string): { display: string; norm: string }[] {
  const rawTokens = text
    .replace(/[—–]/g, ' — ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const result: { display: string; norm: string }[] = [];
  for (const tok of rawTokens) {
    const norm = normalizeWord(tok);
    if (norm.length > 0) {
      result.push({ display: tok, norm });
    }
  }
  return result;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function areWordsNearMatch(expected: string, spoken: string, mode: AccuracyMode): boolean {
  if (expected === spoken) return true;
  if (stripApostrophe(expected) === stripApostrophe(spoken)) return true;
  if (mode === 'word_perfect') return false;

  // Homophone match (ASR frequently confuses homophones like "here/hear", "there/their")
  const hGroup = HOMOPHONE_MAP.get(stripApostrophe(expected));
  if (hGroup && hGroup.has(stripApostrophe(spoken))) {
    return true;
  }

  // Minor ASR phonetic edit distance for Actor / Relaxed
  const a = stripApostrophe(expected);
  const b = stripApostrophe(spoken);
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);

  if (mode === 'actor') {
    if (maxLen >= 5 && dist <= 1) return true;
    if (maxLen >= 8 && dist <= 2) return true;
  } else if (mode === 'relaxed') {
    if (maxLen >= 4 && dist <= 1) return true;
    if (maxLen >= 7 && dist <= 2) return true;
  }

  return false;
}

/**
 * Collapses or expands spoken contractions when comparing against expected tokens
 * so "I am" matches "I'm" cleanly in Actor/Relaxed modes.
 */
function normalizeSpokenForContractions(
  expectedNorms: string[],
  spokenTokens: { display: string; norm: string }[],
  mode: AccuracyMode
): { display: string; norm: string }[] {
  if (mode === 'word_perfect') return spokenTokens;

  const expectedSet = new Set(expectedNorms);
  const out: { display: string; norm: string }[] = [];

  for (let i = 0; i < spokenTokens.length; i++) {
    const curr = spokenTokens[i];
    const next = spokenTokens[i + 1];

    // Check if spoken pair ("do", "not") matches an expected contraction ("don't")
    if (next) {
      let merged = false;
      for (const [contraction, parts] of Object.entries(CONTRACTION_EXPANSIONS)) {
        if (
          parts.length === 2 &&
          parts[0] === curr.norm &&
          parts[1] === next.norm &&
          expectedSet.has(contraction)
        ) {
          out.push({ display: `${curr.display} ${next.display}`, norm: contraction });
          i++;
          merged = true;
          break;
        }
      }
      if (merged) continue;
    }

    // Check if spoken contraction ("don't") should expand because expected has ("do", "not")
    const expansion = CONTRACTION_EXPANSIONS[curr.norm];
    if (expansion && !expectedSet.has(curr.norm) && expansion.every((p) => expectedSet.has(p))) {
      for (const part of expansion) {
        out.push({ display: part, norm: part });
      }
      continue;
    }

    out.push(curr);
  }
  return out;
}

/**
 * Strips hesitation fillers ("um", "uh") and detects immediate word restarts ("the the ferry" or "I went I went back")
 * so actors aren't unfairly penalized in Actor/Relaxed mode while still surfacing restart info.
 */
function cleanHesitationsAndRestarts(
  spokenTokens: { display: string; norm: string }[],
  expectedNorms: string[],
  mode: AccuracyMode
): {
  cleaned: { display: string; norm: string }[];
  restartsDetected: number;
} {
  if (mode === 'word_perfect') {
    return { cleaned: spokenTokens, restartsDetected: 0 };
  }

  let restartsDetected = 0;
  const noFillers: { display: string; norm: string }[] = [];
  for (const tok of spokenTokens) {
    if (FILLER_WORDS.has(tok.norm) && !expectedNorms.includes(tok.norm)) {
      restartsDetected++;
      continue;
    }
    noFillers.push(tok);
  }

  // Detect immediate single-word or 2-word self-corrections not present as repeats in expected
  const cleaned: { display: string; norm: string }[] = [];
  for (let i = 0; i < noFillers.length; i++) {
    const curr = noFillers[i];
    const next = noFillers[i + 1];

    // Check 1-word stutter ("I I told")
    if (next && curr.norm === next.norm) {
      // Only treat as restart if expected does NOT actually contain consecutive duplicate
      let expectedHasRepeat = false;
      for (let k = 0; k < expectedNorms.length - 1; k++) {
        if (expectedNorms[k] === curr.norm && expectedNorms[k + 1] === curr.norm) {
          expectedHasRepeat = true;
          break;
        }
      }
      if (!expectedHasRepeat) {
        restartsDetected++;
        continue; // skip the stuttered copy
      }
    }

    // Check 2-word restart ("you never you never said")
    if (
      i + 3 < noFillers.length &&
      noFillers[i].norm === noFillers[i + 2].norm &&
      noFillers[i + 1].norm === noFillers[i + 3].norm
    ) {
      restartsDetected++;
      i += 1; // skip the first 2-word false start
      continue;
    }

    cleaned.push(curr);
  }

  return { cleaned, restartsDetected };
}

/**
 * Word-level Needleman-Wunsch sequence alignment with order-error detection,
 * hesitation/restart awareness, and configurable accuracy strictness.
 */
export function alignTranscript(
  expectedText: string,
  spokenText: string,
  mode: AccuracyMode
): AlignmentResult {
  const expected = tokenizeDisplay(expectedText);
  const rawSpoken = tokenizeDisplay(spokenText);

  if (expected.length === 0) {
    return {
      accuracy: 100,
      passed: true,
      tokens: [],
      expectedWordCount: 0,
      matchedCount: 0,
      missedWords: [],
      incorrectWords: [],
      extraCount: 0,
      orderErrors: 0,
      restartsDetected: 0,
      feedbackSummary: 'Line complete.',
    };
  }

  if (rawSpoken.length === 0) {
    return {
      accuracy: 0,
      passed: false,
      tokens: expected.map((e) => ({
        expected: e.display,
        normalizedExpected: e.norm,
        status: 'missing',
      })),
      expectedWordCount: expected.length,
      matchedCount: 0,
      missedWords: expected.map((e) => e.norm),
      incorrectWords: [],
      extraCount: 0,
      orderErrors: 0,
      restartsDetected: 0,
      feedbackSummary: 'No speech was captured. Try speaking clearly into your microphone.',
    };
  }

  const expectedNorms = expected.map((e) => e.norm);
  const normalizedSpoken = normalizeSpokenForContractions(expectedNorms, rawSpoken, mode);
  const { cleaned: spoken, restartsDetected } = cleanHesitationsAndRestarts(
    normalizedSpoken,
    expectedNorms,
    mode
  );

  const m = expected.length;
  const n = spoken.length;

  // DP tables
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const dir: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  // dir: 1 = diag (match/sub), 2 = up (missing), 3 = left (extra)

  const MATCH_SCORE = 3;
  const NEAR_SCORE = 2;
  const SUB_PENALTY = -2;
  const GAP_PENALTY = -2;

  for (let i = 1; i <= m; i++) {
    dp[i][0] = i * GAP_PENALTY;
    dir[i][0] = 2;
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = j * GAP_PENALTY;
    dir[0][j] = 3;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const e = expected[i - 1].norm;
      const s = spoken[j - 1].norm;
      let diagScore: number;
      if (e === s || stripApostrophe(e) === stripApostrophe(s)) {
        diagScore = dp[i - 1][j - 1] + MATCH_SCORE;
      } else if (areWordsNearMatch(e, s, mode)) {
        diagScore = dp[i - 1][j - 1] + NEAR_SCORE;
      } else {
        diagScore = dp[i - 1][j - 1] + SUB_PENALTY;
      }
      const upScore = dp[i - 1][j] + GAP_PENALTY;
      const leftScore = dp[i][j - 1] + GAP_PENALTY;

      if (diagScore >= upScore && diagScore >= leftScore) {
        dp[i][j] = diagScore;
        dir[i][j] = 1;
      } else if (upScore >= leftScore) {
        dp[i][j] = upScore;
        dir[i][j] = 2;
      } else {
        dp[i][j] = leftScore;
        dir[i][j] = 3;
      }
    }
  }

  // Backtrack
  const tokens: AlignedToken[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dir[i][j] === 1) {
      const e = expected[i - 1];
      const s = spoken[j - 1];
      const exact = e.norm === s.norm || stripApostrophe(e.norm) === stripApostrophe(s.norm);
      const near = !exact && areWordsNearMatch(e.norm, s.norm, mode);
      tokens.push({
        expected: e.display,
        spoken: s.display,
        normalizedExpected: e.norm,
        normalizedSpoken: s.norm,
        status: exact ? 'correct' : near ? 'near' : 'incorrect',
      });
      i--;
      j--;
    } else if (i > 0 && (j === 0 || dir[i][j] === 2)) {
      const e = expected[i - 1];
      tokens.push({
        expected: e.display,
        normalizedExpected: e.norm,
        status: 'missing',
      });
      i--;
    } else {
      const s = spoken[j - 1];
      tokens.push({
        spoken: s.display,
        normalizedSpoken: s.norm,
        status: 'extra',
      });
      j--;
    }
  }
  tokens.reverse();

  // Post-pass: Detect out-of-order / transposed words!
  // If a word is marked 'missing' or 'incorrect' and the exact expected word appears nearby as 'extra' or 'incorrect', flag as 'out_of_order'.
  let orderErrors = 0;
  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx];
    if (t.status === 'missing' && t.normalizedExpected) {
      const windowStart = Math.max(0, idx - 4);
      const windowEnd = Math.min(tokens.length - 1, idx + 4);
      for (let k = windowStart; k <= windowEnd; k++) {
        if (
          k !== idx &&
          tokens[k].status === 'extra' &&
          tokens[k].normalizedSpoken === t.normalizedExpected
        ) {
          t.status = 'out_of_order';
          t.spoken = tokens[k].spoken;
          t.normalizedSpoken = tokens[k].normalizedSpoken;
          tokens.splice(k, 1);
          if (k < idx) idx--;
          orderErrors++;
          break;
        }
      }
    } else if (
      t.status === 'incorrect' &&
      idx + 1 < tokens.length &&
      tokens[idx + 1].status === 'incorrect' &&
      t.normalizedExpected === tokens[idx + 1].normalizedSpoken &&
      tokens[idx + 1].normalizedExpected === t.normalizedSpoken
    ) {
      t.status = 'out_of_order';
      tokens[idx + 1].status = 'out_of_order';
      orderErrors += 2;
      idx++;
    }
  }

  // Compute score & pass threshold
  let matchedCount = 0;
  let weightedCorrect = 0;
  let extraCount = 0;
  const missedWords: string[] = [];
  const incorrectWords: string[] = [];

  for (const tok of tokens) {
    if (tok.status === 'correct') {
      matchedCount++;
      weightedCorrect += 1;
    } else if (tok.status === 'near') {
      matchedCount++;
      weightedCorrect += mode === 'relaxed' ? 1 : 0.96;
    } else if (tok.status === 'missing') {
      if (tok.normalizedExpected) missedWords.push(tok.normalizedExpected);
      if (mode === 'relaxed' && tok.normalizedExpected && FUNCTION_WORDS.has(tok.normalizedExpected)) {
        weightedCorrect += 0.35;
      }
    } else if (tok.status === 'incorrect') {
      if (tok.normalizedExpected) incorrectWords.push(tok.normalizedExpected);
      if (mode === 'relaxed' && tok.normalizedExpected && FUNCTION_WORDS.has(tok.normalizedExpected)) {
        weightedCorrect += 0.4;
      }
    } else if (tok.status === 'out_of_order') {
      if (tok.normalizedExpected) incorrectWords.push(tok.normalizedExpected);
      weightedCorrect += mode === 'word_perfect' ? 0 : mode === 'actor' ? 0.35 : 0.6;
    } else if (tok.status === 'extra') {
      extraCount++;
    }
  }

  const extraPenalty =
    mode === 'word_perfect' ? extraCount * 1.0 : mode === 'actor' ? extraCount * 0.35 : extraCount * 0.15;
  const rawScore = Math.max(0, weightedCorrect - extraPenalty) / expected.length;
  const accuracy = Math.max(0, Math.min(100, Math.round(rawScore * 100)));

  let passed = false;
  if (mode === 'word_perfect') {
    passed =
      missedWords.length === 0 &&
      incorrectWords.length === 0 &&
      extraCount === 0 &&
      orderErrors === 0 &&
      restartsDetected === 0;
  } else if (mode === 'actor') {
    const threshold = expected.length <= 5 ? 80 : 88;
    passed = accuracy >= threshold && orderErrors <= 1;
  } else {
    passed = accuracy >= 76;
  }

  // Construct concise human-readable feedback
  let feedbackSummary = '';
  if (passed && accuracy === 100 && restartsDetected === 0) {
    feedbackSummary = 'Word perfect delivery.';
  } else if (passed) {
    const notes: string[] = [];
    if (restartsDetected > 0) notes.push('hesitation tolerated');
    if (missedWords.length > 0 || incorrectWords.length > 0) notes.push('minor slips accepted');
    feedbackSummary =
      notes.length > 0 ? `Accepted (${notes.join(', ')}).` : 'Strong, accurate delivery.';
  } else {
    const parts: string[] = [];
    if (missedWords.length > 0) parts.push(`${missedWords.length} missing`);
    if (incorrectWords.length > 0) parts.push(`${incorrectWords.length} off-word`);
    if (orderErrors > 0) parts.push(`${orderErrors} out of order`);
    if (extraCount > 0) parts.push(`${extraCount} extra`);
    feedbackSummary = `Keep going — ${parts.join(', ')}.`;
  }

  return {
    accuracy,
    passed,
    tokens,
    expectedWordCount: expected.length,
    matchedCount,
    missedWords,
    incorrectWords,
    extraCount,
    orderErrors,
    restartsDetected,
    feedbackSummary,
  };
}
