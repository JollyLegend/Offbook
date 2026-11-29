import { CharacterConfig, ScriptLine, ScriptMode } from '../types/offbook';

export type ThoughtChunkSize = 'short' | 'medium' | 'full';

export interface ParsedScriptDraft {
  suggestedTitle?: string;
  characters: CharacterConfig[];
  lines: ScriptLine[];
}

function makeId(prefix: string, idx: number): string {
  return `${prefix}_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const CLAUSE_BREAK_CONJUNCTIONS = new Set([
  'and',
  'but',
  'or',
  'so',
  'yet',
  'because',
  'when',
  'while',
  'before',
  'after',
  'until',
  'unless',
  'although',
  'though',
  'where',
  'whenever',
  'which',
  'who',
  'that',
  'if',
  'without',
]);

/**
 * Splits a single sentence further into bite-sized dramatic thoughts (~5-12 words)
 * at natural punctuation (;, :, —, commas) and clause conjunctions,
 * strictly preserving every single word and punctuation mark verbatim.
 */
function splitSentenceIntoShortThoughts(sentence: string, maxWords = 12): string[] {
  const trimmed = sentence.trim();
  if (wordCount(trimmed) <= maxWords) return [trimmed];

  // Step 1: Split on strong internal pause punctuation (; : —)
  const strongParts = trimmed
    .split(/(?<=[;:—–])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const afterCommas: string[] = [];
  for (const part of strongParts) {
    if (wordCount(part) <= maxWords) {
      afterCommas.push(part);
      continue;
    }

    // Step 2: Split on commas when both sides form meaningful phrases (>= 3 words)
    const commaPieces = part
      .split(/(?<=,)\s+/)
      .map((p) => p.trim())
      .filter(Boolean);

    let acc = '';
    for (const piece of commaPieces) {
      if (!acc) {
        acc = piece;
        continue;
      }
      const accWords = wordCount(acc);
      const pieceWords = wordCount(piece);
      if (accWords < 4 || (accWords + pieceWords <= maxWords)) {
        acc = `${acc} ${piece}`;
      } else {
        afterCommas.push(acc);
        acc = piece;
      }
    }
    if (acc) afterCommas.push(acc);
  }

  // Step 3: If any clause is still longer than maxWords, split cleanly before a natural conjunction
  const finalThoughts: string[] = [];
  for (const clause of afterCommas) {
    let remaining = clause;
    while (wordCount(remaining) > maxWords) {
      const words = remaining.split(/\s+/);
      let splitAt = -1;
      const targetMid = Math.min(maxWords, Math.ceil(words.length / 2));

      // Search nearest natural conjunction to targetMid keeping both halves >= 4 words
      let bestDist = Infinity;
      for (let i = 4; i <= words.length - 4; i++) {
        const clean = words[i].toLowerCase().replace(/[^a-z]/g, '');
        if (CLAUSE_BREAK_CONJUNCTIONS.has(clean)) {
          const dist = Math.abs(i - targetMid);
          if (dist < bestDist) {
            bestDist = dist;
            splitAt = i;
          }
        }
      }

      // If no conjunction found and chunk is very long (> maxWords + 4), split cleanly near the middle
      if (splitAt === -1) {
        if (words.length > maxWords + 4) {
          splitAt = Math.ceil(words.length / 2);
        } else {
          break;
        }
      }

      finalThoughts.push(words.slice(0, splitAt).join(' '));
      remaining = words.slice(splitAt).join(' ');
    }
    if (remaining) finalThoughts.push(remaining);
  }

  // Step 4: Avoid awkward 1-2 word trailing fragments by merging back if tiny
  const balanced: string[] = [];
  for (const chunk of finalThoughts) {
    if (balanced.length > 0 && wordCount(chunk) <= 2 && wordCount(balanced[balanced.length - 1]) <= maxWords) {
      balanced[balanced.length - 1] = `${balanced[balanced.length - 1]} ${chunk}`;
    } else {
      balanced.push(chunk);
    }
  }

  return balanced.filter(Boolean);
}

/**
 * Splits a speech or monologue into manageable dramatic thoughts
 * without altering a single word or punctuation mark of the original script.
 */
export function splitIntoDramaticThoughts(
  text: string,
  chunkSize: ThoughtChunkSize = 'short'
): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (chunkSize === 'full') return [cleaned];

  // Split on sentence-ending punctuation while keeping punctuation attached
  const sentences = cleaned.match(/[^.!?…]+[.!?…]+(?:["”’')]+)?|[^.!?…]+$/g);
  if (!sentences) return [cleaned];

  if (chunkSize === 'short') {
    const out: string[] = [];
    for (const raw of sentences) {
      const s = raw.trim();
      if (!s) continue;
      const pieces = splitSentenceIntoShortThoughts(s, 11);
      for (const p of pieces) {
        // Group ultra-short 1-2 word lead-ins with the next sentence only if combined <= 9 words
        if (
          out.length > 0 &&
          wordCount(out[out.length - 1]) <= 2 &&
          wordCount(out[out.length - 1]) + wordCount(p) <= 9
        ) {
          out[out.length - 1] = `${out[out.length - 1]} ${p}`;
        } else {
          out.push(p);
        }
      }
    }
    return out.filter(Boolean);
  }

  // 'medium': standard sentence-level thoughts (up to ~22 words)
  const thoughts: string[] = [];
  let buffer = '';
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;

    const sWords = wordCount(s);
    const bufWords = buffer ? wordCount(buffer) : 0;

    if (buffer && bufWords < 5 && bufWords + sWords <= 20) {
      buffer = `${buffer} ${s}`;
    } else if (buffer) {
      thoughts.push(buffer);
      buffer = s;
    } else {
      buffer = s;
    }
  }
  if (buffer) thoughts.push(buffer);

  const refined: string[] = [];
  for (const thought of thoughts) {
    if (wordCount(thought) <= 24) {
      refined.push(thought);
    } else {
      refined.push(...splitSentenceIntoShortThoughts(thought, 18));
    }
  }

  return refined.filter(Boolean);
}

/**
 * Breaks any existing parsed ScriptLine array into bite-sized dramatic thoughts
 * while preserving speakers, stage directions, scenes, beats, and objectives.
 */
export function splitScriptLinesIntoShortThoughts(
  lines: ScriptLine[],
  chunkSize: ThoughtChunkSize = 'short'
): ScriptLine[] {
  const expanded: ScriptLine[] = [];

  for (const line of lines) {
    if (line.type !== 'dialogue') {
      expanded.push({ ...line, index: expanded.length });
      continue;
    }

    const parts = splitIntoDramaticThoughts(line.text, chunkSize);
    if (parts.length <= 1) {
      expanded.push({ ...line, index: expanded.length });
      continue;
    }

    parts.forEach((part, pIdx) => {
      expanded.push({
        ...line,
        id: pIdx === 0 ? line.id : makeId('thought', expanded.length),
        index: expanded.length,
        text: part,
        memoryCue: pIdx === 0 ? line.memoryCue : undefined,
      });
    });
  }

  return enrichLocalDramaturgy({ characters: [], lines: expanded }).lines;
}

/**
 * Deterministic local parser for scripts — preserves verbatim text,
 * segments into easy dramatic thoughts, and builds beats, cue flags, and memory anchors.
 */
export function parseScriptLocally(
  rawText: string,
  mode: ScriptMode,
  chunkSize: ThoughtChunkSize = 'short'
): ParsedScriptDraft {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const rawLines = normalized.split('\n');

  const lines: ScriptLine[] = [];
  const characterOrder: string[] = [];
  const addCharacter = (name: string) => {
    const clean = name.trim().toUpperCase();
    if (clean && clean !== 'STAGE' && !characterOrder.includes(clean)) {
      characterOrder.push(clean);
    }
    return clean;
  };

  let currentScene = 'Scene 1';
  let currentBeatIdx = 1;
  let dialogueCounter = 0;

  if (mode === 'monologue') {
    let speaker = 'SPEAKER';
    const paragraphs = normalized.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

    paragraphs.forEach((para, pIdx) => {
      let body = para;
      const colonHeader = para.match(/^([A-Z][A-Z0-9 .'-]{1,28}):\s*([\s\S]+)$/);
      const lineHeader = para.match(/^([A-Z][A-Z0-9 .'-]{1,28})\n([\s\S]+)$/);

      if (colonHeader && colonHeader[1].split(' ').length <= 4) {
        speaker = addCharacter(colonHeader[1]);
        body = colonHeader[2].trim();
      } else if (
        lineHeader &&
        lineHeader[1].split(' ').length <= 4 &&
        !/^(SCENE|ACT|INT\.|EXT\.)/.test(lineHeader[1])
      ) {
        speaker = addCharacter(lineHeader[1]);
        body = lineHeader[2].trim();
      } else {
        speaker = addCharacter(speaker);
      }

      if (/^(\([^)]+\)|\[[^\]]+\])$/.test(body)) {
        lines.push({
          id: makeId('line', lines.length),
          index: lines.length,
          type: 'stage_direction',
          character: 'STAGE',
          text: body,
          sceneTitle: currentScene,
          beatTitle: `Beat ${pIdx + 1}`,
        });
        return;
      }

      const thoughts = splitIntoDramaticThoughts(body, chunkSize);
      const thoughtsPerBeat = chunkSize === 'short' ? 5 : 4;
      thoughts.forEach((thought, tIdx) => {
        const beatNum =
          paragraphs.length > 1
            ? pIdx + 1
            : Math.floor(tIdx / thoughtsPerBeat) + 1;
        lines.push({
          id: makeId('line', lines.length),
          index: lines.length,
          type: 'dialogue',
          character: speaker,
          text: thought,
          sceneTitle: currentScene,
          beatTitle: `Beat ${beatNum}`,
          isImportantCue: false,
        });
      });
    });

    const characters: CharacterConfig[] = (
      characterOrder.length > 0 ? characterOrder : ['SPEAKER']
    ).map((name) => ({ name, rate: 1, pitch: 1 }));

    return enrichLocalDramaturgy({ characters, lines });
  }

  // Dialogue parsing: supports "CHARACTER: line", screenplay ALL-CAPS block format, and stage directions
  let activeCharacter: string | null = null;
  let pendingSpeech: string[] = [];

  const flushSpeech = () => {
    if (!activeCharacter || pendingSpeech.length === 0) return;
    const joined = pendingSpeech.join(' ').replace(/\s+/g, ' ').trim();
    pendingSpeech = [];
    if (!joined) return;

    const thoughts = splitIntoDramaticThoughts(joined, chunkSize);
    const beatThreshold = chunkSize === 'short' ? 8 : 6;
    for (const chunk of thoughts) {
      dialogueCounter++;
      if (dialogueCounter > 1 && (dialogueCounter - 1) % beatThreshold === 0) {
        currentBeatIdx++;
      }
      lines.push({
        id: makeId('line', lines.length),
        index: lines.length,
        type: 'dialogue',
        character: activeCharacter,
        text: chunk,
        sceneTitle: currentScene,
        beatTitle: `Beat ${currentBeatIdx}`,
        isImportantCue: false,
      });
    }
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushSpeech();
      continue;
    }

    if (/^(SCENE\b|ACT\b|INT\.|EXT\.|INT\/EXT\.)/i.test(trimmed)) {
      flushSpeech();
      currentScene = trimmed;
      lines.push({
        id: makeId('line', lines.length),
        index: lines.length,
        type: 'stage_direction',
        character: 'STAGE',
        text: trimmed,
        sceneTitle: currentScene,
        beatTitle: `Beat ${currentBeatIdx}`,
      });
      continue;
    }

    if (/^(\([^)]+\)|\[[^\]]+\])$/.test(trimmed)) {
      flushSpeech();
      lines.push({
        id: makeId('line', lines.length),
        index: lines.length,
        type: 'stage_direction',
        character: 'STAGE',
        text: trimmed,
        sceneTitle: currentScene,
        beatTitle: `Beat ${currentBeatIdx}`,
      });
      continue;
    }

    const colonMatch = trimmed.match(/^([A-Za-z][A-Za-z0-9 .'-]{1,28}):\s*(.*)$/);
    if (colonMatch && colonMatch[1].split(/\s+/).length <= 4) {
      flushSpeech();
      activeCharacter = addCharacter(colonMatch[1]);
      const rest = colonMatch[2].trim();
      if (rest) pendingSpeech.push(rest);
      continue;
    }

    if (
      /^[A-Z][A-Z0-9 .'-]{1,26}(\s*\([A-Z.\s']+\))?$/.test(trimmed) &&
      trimmed.split(/\s+/).length <= 4 &&
      !/[.!?]$/.test(trimmed)
    ) {
      flushSpeech();
      const nameOnly = trimmed.replace(/\s*\([^)]+\)$/, '').trim();
      activeCharacter = addCharacter(nameOnly);
      continue;
    }

    if (activeCharacter) {
      pendingSpeech.push(trimmed);
    } else {
      lines.push({
        id: makeId('line', lines.length),
        index: lines.length,
        type: 'stage_direction',
        character: 'STAGE',
        text: trimmed,
        sceneTitle: currentScene,
        beatTitle: `Beat ${currentBeatIdx}`,
      });
    }
  }
  flushSpeech();

  if (lines.filter((l) => l.type === 'dialogue').length === 0 && normalized.length > 0) {
    return parseScriptLocally(normalized, 'monologue', chunkSize);
  }

  const characters: CharacterConfig[] = characterOrder.map((name) => ({
    name,
    rate: 1,
    pitch: 1,
  }));

  return enrichLocalDramaturgy({ characters, lines });
}

const STOP_WORDS = new Set([
  'the', 'and', 'that', 'this', 'with', 'from', 'have', 'your', 'about',
  'just', 'what', 'when', 'where', 'there', 'their', 'they', 'them', 'then',
  'than', 'into', 'only', 'some', 'would', 'could', 'should', 'been', 'were',
  'will', 'here', 'dont', 'cant', 'wont', 'didnt', 'doesnt', 'isnt', 'youre',
]);

function extractKeyWord(text: string): string | null {
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return words[words.length - 1] ?? words[0] ?? null;
}

function enrichLocalDramaturgy(draft: ParsedScriptDraft): ParsedScriptDraft {
  const dialogueIndices = draft.lines
    .map((l, idx) => (l.type === 'dialogue' ? idx : -1))
    .filter((idx) => idx >= 0);

  for (let i = 0; i < dialogueIndices.length; i++) {
    const line = draft.lines[dialogueIndices[i]];
    const prev = i > 0 ? draft.lines[dialogueIndices[i - 1]] : null;

    if (/[?!]$/.test(line.text.trim()) || line.text.trim().length <= 45) {
      line.isImportantCue = true;
    }

    if (prev && !line.memoryCue) {
      const cueHook = extractKeyWord(prev.text);
      const opening = line.text.split(/\s+/).slice(0, 3).join(' ');
      if (cueHook && opening) {
        line.memoryCue = `Cue "${cueHook}" → "${opening}…"`;
      }
    }
  }

  return draft;
}
