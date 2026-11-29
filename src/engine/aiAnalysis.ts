import { CharacterConfig, ScriptLine, ScriptMode } from '../types/offbook';

export interface AIAnalysisResponse {
  suggestedTitle?: string;
  characters: CharacterConfig[];
  scenes: string[];
  lines: ScriptLine[];
}

async function safeParseJson(response: Response): Promise<Record<string, unknown> | null> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Checks whether the optional Express Gemini backend is reachable.
 * Returns false cleanly on static hosting like GitHub Pages.
 */
export async function checkAiServerAvailable(): Promise<boolean> {
  try {
    const res = await fetch('/api/health', { method: 'GET' });
    if (!res.ok) return false;
    const data = await safeParseJson(res);
    return Boolean(data?.ok && data?.aiAvailable);
  } catch {
    return false;
  }
}

/**
 * 100% Client-Side Script File Importer supporting TXT, Fountain, Markdown, PDF, and DOCX
 * completely in the browser with zero backend required (works on GitHub Pages & offline).
 */
export async function parseUploadedScriptFile(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();

  // Plain text files
  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.fountain') ||
    lowerName.endsWith('.md') ||
    file.type === 'text/plain'
  ) {
    const text = (await file.text()).replace(/\r\n/g, '\n').trim();
    if (!text) {
      throw new Error('The selected text file is empty.');
    }
    return text;
  }

  // DOCX files parsed 100% locally in browser via mammoth
  if (lowerName.endsWith('.docx')) {
    const arrayBuffer = await file.arrayBuffer();
    const mammothMod = (await import('mammoth/mammoth.browser.js')) as unknown as {
      default?: { extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> };
      extractRawText?: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
    };
    const extractor = mammothMod.extractRawText ?? mammothMod.default?.extractRawText;
    if (!extractor) {
      throw new Error('Could not load local DOCX parser in this browser.');
    }
    const result = await extractor({ arrayBuffer });
    const text = (result.value || '').replace(/\r\n/g, '\n').trim();
    if (!text) {
      throw new Error('No readable text found inside this DOCX file.');
    }
    return text;
  }

  // PDF files parsed 100% locally in browser via unpdf
  if (lowerName.endsWith('.pdf')) {
    const arrayBuffer = await file.arrayBuffer();
    const { extractText } = await import('unpdf');
    const result = await extractText(new Uint8Array(arrayBuffer), { mergePages: true });
    const raw = Array.isArray(result.text)
      ? result.text.join('\n')
      : String(result.text ?? '');
    const text = raw.replace(/\r\n/g, '\n').trim();
    if (!text) {
      throw new Error(
        'No selectable text found in this PDF. Scanned image PDFs should be pasted as text.'
      );
    }
    return text;
  }

  throw new Error(
    'Unsupported file format. Please import a .txt, .pdf, .docx, or .fountain script.'
  );
}

export async function analyzeScriptWithGemini(params: {
  rawText: string;
  mode: ScriptMode;
  sceneContext?: string;
  characterBackground?: string;
}): Promise<AIAnalysisResponse> {
  const response = await fetch('/api/analyze-script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await safeParseJson(response);
  if (!data) {
    throw new Error(
      'Server-side Gemini analysis is unavailable on static hosting. Click "Analyse Locally" to parse beats, cues, and memory anchors directly in your browser.'
    );
  }
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'Gemini script analysis is unavailable.'
    );
  }

  const rawLines = Array.isArray(data.lines) ? data.lines : [];
  const rawChars = Array.isArray(data.characters) ? data.characters : [];

  const lines: ScriptLine[] = rawLines
    .filter((l: Record<string, unknown>) => typeof l?.text === 'string' && l.text.trim().length > 0)
    .map((l: Record<string, unknown>, idx: number) => ({
      id: `ai_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      index: idx,
      type: l.type === 'stage_direction' ? 'stage_direction' : 'dialogue',
      character:
        l.type === 'stage_direction'
          ? 'STAGE'
          : String(l.character || 'SPEAKER').trim().toUpperCase(),
      text: String(l.text).trim(),
      sceneTitle: String(l.sceneTitle || 'Scene 1').trim(),
      beatTitle: String(l.beatTitle || 'Beat 1').trim(),
      objective: typeof l.objective === 'string' ? l.objective.trim() : undefined,
      memoryCue: typeof l.memoryCue === 'string' ? l.memoryCue.trim() : undefined,
      isImportantCue: Boolean(l.isImportantCue),
    }));

  const charNames = new Set<string>();
  const characters: CharacterConfig[] = [];

  for (const c of rawChars) {
    const name = String(c?.name || '').trim().toUpperCase();
    if (name && name !== 'STAGE' && !charNames.has(name)) {
      charNames.add(name);
      characters.push({
        name,
        rate: 1,
        pitch: 1,
        objective: typeof c?.objective === 'string' ? c.objective.trim() : undefined,
      });
    }
  }

  // Ensure every speaking character in lines is present in characters array
  for (const line of lines) {
    if (line.type === 'dialogue' && !charNames.has(line.character)) {
      charNames.add(line.character);
      characters.push({ name: line.character, rate: 1, pitch: 1 });
    }
  }

  return {
    suggestedTitle: typeof data.suggestedTitle === 'string' ? data.suggestedTitle.trim() : undefined,
    characters,
    scenes: Array.isArray(data.scenes) ? data.scenes.map(String) : ['Scene 1'],
    lines,
  };
}
