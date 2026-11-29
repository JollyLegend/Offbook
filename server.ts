import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiAvailable: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // File parsing endpoint supporting TXT, DOCX, and PDF
  app.post('/api/parse-file', async (req, res) => {
    try {
      const { fileName, base64Data } = req.body as {
        fileName?: string;
        base64Data?: string;
      };

      if (!fileName || !base64Data) {
        res.status(400).json({ error: 'Missing fileName or file content.' });
        return;
      }

      const ext = path.extname(fileName).toLowerCase();
      const buffer = Buffer.from(base64Data, 'base64');

      if (buffer.length === 0) {
        res.status(400).json({ error: 'The uploaded file is empty.' });
        return;
      }

      if (ext === '.txt' || ext === '.fountain' || ext === '.md') {
        const text = buffer.toString('utf-8').replace(/\r\n/g, '\n').trim();
        res.json({ text });
        return;
      }

      if (ext === '.docx') {
        const result = await mammoth.extractRawText({ buffer });
        const text = (result.value || '').replace(/\r\n/g, '\n').trim();
        if (!text) {
          res.status(422).json({ error: 'No readable text found inside this DOCX file.' });
          return;
        }
        res.json({ text });
        return;
      }

      if (ext === '.pdf') {
        const result = await extractText(new Uint8Array(buffer), { mergePages: true });
        const raw = Array.isArray(result.text) ? result.text.join('\n') : String(result.text ?? '');
        const text = raw.replace(/\r\n/g, '\n').trim();
        if (!text) {
          res.status(422).json({
            error: 'No selectable text found in this PDF. Scanned image PDFs should be pasted as text.',
          });
          return;
        }
        res.json({ text });
        return;
      }

      res.status(400).json({
        error: `Unsupported file type (${ext || 'unknown'}). Please import a TXT, PDF, or DOCX script.`,
      });
    } catch (err) {
      console.error('File parse error:', err);
      res.status(500).json({
        error: 'Could not extract text from this file. Try saving it as TXT or pasting the script directly.',
      });
    }
  });

  // Server-side Gemini script analysis endpoint
  app.post('/api/analyze-script', async (req, res) => {
    try {
      const { rawText, mode, sceneContext, characterBackground } = req.body as {
        rawText?: string;
        mode?: 'monologue' | 'dialogue';
        sceneContext?: string;
        characterBackground?: string;
      };

      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 5) {
        res.status(400).json({ error: 'Please provide script text to analyse.' });
        return;
      }

      if (rawText.length > 60000) {
        res.status(400).json({ error: 'Script exceeds 60,000 characters. Split it into individual scenes for best rehearsal results.' });
        return;
      }

      let ai: GoogleGenAI;
      try {
        ai = createGeminiClient();
      } catch {
        res.status(503).json({
          code: 'AI_UNAVAILABLE',
          error: 'Gemini AI analysis is currently unavailable because GEMINI_API_KEY is not configured. You can use instant local parsing and edit the script manually.',
        });
        return;
      }

      const systemInstruction = `You are a master dramaturg and acting coach analysing a script for an actor's line-memorisation app called OFFBOOK.

CRITICAL RULE — VERBATIM INTEGRITY:
- NEVER rewrite, paraphrase, summarise, modernise, or silently correct the original dialogue.
- Every dialogue entry's "text" field MUST be copied VERBATIM from the source script, preserving original wording and punctuation.
- If a monologue or long speech contains multiple distinct thoughts/sentences, split it cleanly into manageable dramatic thoughts (typically 1-2 sentences each, 6-30 words) so the actor can memorise thought by thought—without dropping, adding, or changing a single word of the original text.
- Separate stage directions (parentheticals, action lines, scene headings) as type "stage_direction".
- Identify all speaking character names consistently (use uppercase or clean consistent names). For monologues without an explicit character label, use "SPEAKER" (or the character name if mentioned in context).
- Group lines into scenes ("sceneTitle") and meaningful dramatic beats ("beatTitle", e.g., "Beat 1: The Arrival", "Beat 2: Breaking the Silence").
- Provide a concise active character objective ("objective") per character and optionally per beat/line, plus a short, grounded contextual memory association ("memoryCue") that links a line to its emotional trigger or preceding cue.
- Mark pivotal cue lines that trigger major shifts or replies with "isImportantCue": true.`;

      const userPrompt = `Mode: ${mode === 'monologue' ? 'Monologue' : 'Dialogue'}
${sceneContext ? `Scene Context: ${sceneContext}\n` : ''}${characterBackground ? `Character Background: ${characterBackground}\n` : ''}
ORIGINAL SCRIPT (PRESERVE DIALOGUE VERBATIM):
"""
${rawText.trim()}
"""`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedTitle: {
                type: Type.STRING,
                description: 'A clean title for the scene or script if discernible.',
              },
              characters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    objective: {
                      type: Type.STRING,
                      description: 'Active dramatic objective for this character in the scene.',
                    },
                  },
                  required: ['name', 'objective'],
                },
              },
              scenes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: {
                      type: Type.STRING,
                      description: 'Either "dialogue" or "stage_direction".',
                    },
                    character: {
                      type: Type.STRING,
                      description: 'Speaking character name, or "STAGE" for stage directions.',
                    },
                    text: {
                      type: Type.STRING,
                      description: 'Exact verbatim text from the original script.',
                    },
                    sceneTitle: { type: Type.STRING },
                    beatTitle: { type: Type.STRING },
                    objective: {
                      type: Type.STRING,
                      description: 'Brief playable acting verb/objective for this thought.',
                    },
                    memoryCue: {
                      type: Type.STRING,
                      description: 'Brief optional contextual memory anchor or emotional trigger.',
                    },
                    isImportantCue: { type: Type.BOOLEAN },
                  },
                  required: ['type', 'character', 'text', 'sceneTitle', 'beatTitle'],
                },
              },
            },
            required: ['characters', 'scenes', 'lines'],
          },
        },
      });

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        res.status(502).json({
          code: 'EMPTY_RESPONSE',
          error: 'Gemini returned an empty response. You can retry or use local parsing.',
        });
        return;
      }

      const parsed = JSON.parse(rawJson);
      res.json(parsed);
    } catch (err: unknown) {
      console.error('Gemini script analysis error:', err);
      const message = err instanceof Error ? err.message : 'Unknown error';
      const status =
        message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
          ? 403
          : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
            ? 429
            : 502;

      res.status(status).json({
        code: 'AI_ERROR',
        error:
          status === 403
            ? 'Gemini API key was rejected. Check your API key in Settings > Secrets, or continue with local parsing.'
            : status === 429
              ? 'Gemini rate limit reached. Wait a moment to retry, or continue with local parsing.'
              : 'Gemini script analysis failed. You can retry or continue seamlessly with local script parsing.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OFFBOOK server running on http://localhost:${PORT}`);
  });
}

startServer();
