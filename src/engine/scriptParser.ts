import { CharacterConfig, ScriptLine, ScriptMode } from '../types/offbook';

export interface ParsedScriptDraft {
  suggestedTitle?: string;
  characters: CharacterConfig[];
  lines: ScriptLine[];
}

function makeId(prefix: string, idx: number): string {
  return `${prefix}_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Splits a long speech or monologue into manageable dramatic thoughts
 * along sentence boundaries without altering a single word of the original text.
 */
export function splitIntoDramaticThoughts(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  // Split on sentence-ending punctuation while keeping the punctuation attached
  const sentences = cleaned.match(/[^.!?…]+[.!?…]+(?:["”’')]+)?|[^.!?…]+$/g);
  if (!sentences) return [cleaned];

  const thoughts: string[] = [];
  let buffer = '';

  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;

    const sWords = s.split(/\s+/).length;
    const bufWords = buffer ? buffer.split(/\s+/).length : 0;

    // Group very short exclamations with the following sentence if combined <= 22 words
    if (buffer && bufWords < 6 && bufWords + sWords <= 22) {
      buffer = `${buffer} ${s}`;
    } else if (buffer) {
      thoughts.push(buffer);
      buffer = s;
    } else {
      buffer = s;
    }
  }
  if (buffer) thoughts.push(buffer);

  // If any individual sentence is extremely long (> 34 words), split at semicolons/em-dashes/colons
  const refined: string[] = [];
  for (const thought of thoughts) {
    const words = thought.split(/\s+/);
    if (words.length <= 34) {
      refined.push(thought);
      continue;
    }
    const clauses = thought.split(/(?<=[;:—])\s+/);
    if (clauses.length > 1) {
      let acc = '';
      for (const c of clauses) {
        if (acc && (acc.split(/\s+/).length + c.split(/\s+/).length) <= 26) {
          acc = `${acc} ${c}`;
        } else {
          if (acc) refined.push(acc);
          acc = c;
        }
      }
      if (acc) refined.push(acc);
    } else {
      refined.push(thought);
    }
  }

  return refined.filter(Boolean);
}

/**
 * Deterministic local parser for scripts when Gemini AI is unavailable
 * or before AI dramaturgical enrichment.
 */
export function parseScriptLocally(rawText: string, mode: ScriptMode): ParsedScriptDraft {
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
      // Check if paragraph starts with a character header like "HAMLET:" or "ELIAS\n..."
      let body = para;
      const colonHeader = para.match(/^([A-Z][A-Z0-9 .'-]{1,28}):\s*([\s\S]+)$/);
      const lineHeader = para.match(/^([A-Z][A-Z0-9 .'-]{1,28})\n([\s\S]+)$/);

      if (colonHeader && colonHeader[1].split(' ').length <= 4) {
        speaker = addCharacter(colonHeader[1]);
        body = colonHeader[2].trim();
      } else if (lineHeader && lineHeader[1].split(' ').length <= 4 && !/^(SCENE|ACT|INT\.|EXT\.)/.test(lineHeader[1])) {
        speaker = addCharacter(lineHeader[1]);
        body = lineHeader[2].trim();
      } else {
        speaker = addCharacter(speaker);
      }

      // Pure stage direction paragraph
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

      const beatTitle = paragraphs.length > 1 ? `Beat ${pIdx + 1}` : 'Beat 1';
      const thoughts = splitIntoDramaticThoughts(body);
      for (const thought of thoughts) {
        lines.push({
          id: makeId('line', lines.length),
          index: lines.length,
          type: 'dialogue',
          character: speaker,
          text: thought,
          sceneTitle: currentScene,
          beatTitle,
          isImportantCue: false,
        });
      }
    });

    const characters: CharacterConfig[] = (characterOrder.length > 0 ? characterOrder : ['SPEAKER']).map(
      (name) => ({ name, rate: 1, pitch: 1 })
    );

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

    const thoughts = joined.split(/\s+/).length > 36 ? splitIntoDramaticThoughts(joined) : [joined];
    for (const chunk of thoughts) {
      dialogueCounter++;
      if (dialogueCounter > 1 && (dialogueCounter - 1) % 6 === 0) {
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

    // Scene heading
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

    // Standalone stage direction in parens or brackets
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

    // Inline "CHARACTER: dialogue"
    const colonMatch = trimmed.match(/^([A-Za-z][A-Za-z0-9 .'-]{1,28}):\s*(.*)$/);
    if (colonMatch && colonMatch[1].split(/\s+/).length <= 4) {
      flushSpeech();
      activeCharacter = addCharacter(colonMatch[1]);
      const rest = colonMatch[2].trim();
      if (rest) pendingSpeech.push(rest);
      continue;
    }

    // Screenplay ALL CAPS character cue on its own line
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
      // Unattributed action line before any character speaks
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

  // Fallback if no character cues were detected at all
  if (lines.filter((l) => l.type === 'dialogue').length === 0 && normalized.length > 0) {
    return parseScriptLocally(normalized, 'monologue');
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
