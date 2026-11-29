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

export async function parseUploadedScriptFile(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();

  // Handle plain text formats directly in the browser (works offline & on GitHub Pages)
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

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64Data = btoa(binary);

  const response = await fetch('/api/parse-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      base64Data,
    }),
  });

  const data = await safeParseJson(response);
  if (!data) {
    throw new Error(
      'PDF and DOCX extraction requires the OFFBOOK server. On static hosting like GitHub Pages, please import a .txt file or paste your script directly.'
    );
  }
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Failed to read script file.'
    );
  }
  return String(data.text ?? '');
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
      'Server-side Gemini analysis is unavailable on static hosting (such as GitHub Pages). Click "Parse Locally" to structure and rehearse your script right in the browser.'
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
