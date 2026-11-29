import { ScriptProject } from '../types/offbook';
import { splitScriptLinesIntoShortThoughts } from '../engine/scriptParser';

function futureIsoDate(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/**
 * Three original, theatrical demonstration scripts so actors can immediately test
 * Dialogue + AI Rehearsal Partner, Monologue thought-building, Random Cue, and Campaign progression.
 */
export function createDemoScripts(): ScriptProject[] {
  const now = Date.now();

  const ferryDialogue: ScriptProject = {
    id: 'demo_last_ferry',
    title: 'The Last Ferry to Oban',
    author: 'Original Rehearsal Side',
    mode: 'dialogue',
    sceneContext:
      'A rain-swept stone pier in western Scotland, ten minutes before the final ferry departs. Clara has just found Marcus waiting with a single canvas bag.',
    characterBackground:
      'Clara left the harbor town three years ago without warning. Marcus kept the boatyard open in her absence and has never forgiven the silence.',
    deadline: futureIsoDate(10),
    playerCharacters: ['CLARA'],
    characters: [
      {
        name: 'CLARA',
        rate: 1.0,
        pitch: 1.0,
        objective: 'Convince Marcus to stay long enough to hear why she vanished.',
      },
      {
        name: 'MARCUS',
        rate: 0.96,
        pitch: 0.9,
        objective: 'Board the ferry without letting Clara rewrite the past.',
      },
    ],
    rawText: `SCENE 1 - OBAN PIER, NIGHT

(A distant foghorn echoes across dark water. Rain taps steadily on canvas.)

MARCUS: You missed the seven o'clock by three years, Clara.
CLARA: I drove straight from Glasgow the second your sister called.
MARCUS: She shouldn't have called. The yard is sold, the keys are with the solicitor, and my ticket is already stamped.
CLARA: You don't even want to ask why I brought the ledger back?
MARCUS: Keep it. I spent two winters staring at those numbers and they never once explained an empty harbour.
CLARA: I didn't leave because of the debt, Marcus. I left because your father asked me to.
MARCUS: Careful. He isn't here to defend himself.
CLARA: Look at the back page before the ramp goes up. His signature is right beside mine.
MARCUS: Why would he pay you to walk away from the only thing he loved?
CLARA: Because he knew you would never leave this pier as long as I was standing on it.
MARCUS: That's a convenient story to tell ten minutes before boarding.
CLARA: Then miss the boat and prove me wrong.`,
    aiAnalyzed: true,
    createdAt: now - 300000,
    updatedAt: now - 300000,
    lines: [
      {
        id: 'ferry_0',
        index: 0,
        type: 'stage_direction',
        character: 'STAGE',
        text: '(A distant foghorn echoes across dark water. Rain taps steadily on canvas.)',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
      },
      {
        id: 'ferry_1',
        index: 1,
        type: 'dialogue',
        character: 'MARCUS',
        text: "You missed the seven o'clock by three years, Clara.",
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
        objective: 'Keep her at arm’s length with dry sarcasm.',
        isImportantCue: true,
      },
      {
        id: 'ferry_2',
        index: 2,
        type: 'dialogue',
        character: 'CLARA',
        text: 'I drove straight from Glasgow the second your sister called.',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
        objective: 'Prove urgency and sincerity.',
        memoryCue: 'Answer "missed the seven o’clock" with "drove straight from Glasgow".',
      },
      {
        id: 'ferry_3',
        index: 3,
        type: 'dialogue',
        character: 'MARCUS',
        text: "She shouldn't have called. The yard is sold, the keys are with the solicitor, and my ticket is already stamped.",
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
        objective: 'Close every door to negotiation.',
        isImportantCue: true,
      },
      {
        id: 'ferry_4',
        index: 4,
        type: 'dialogue',
        character: 'CLARA',
        text: "You don't even want to ask why I brought the ledger back?",
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
        objective: 'Hook his curiosity with the physical proof.',
        memoryCue: 'Counter his "ticket is stamped" with the "ledger".',
      },
      {
        id: 'ferry_5',
        index: 5,
        type: 'dialogue',
        character: 'MARCUS',
        text: 'Keep it. I spent two winters staring at those numbers and they never once explained an empty harbour.',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
        objective: 'Reject the ledger and expose the wound.',
        isImportantCue: true,
      },
      {
        id: 'ferry_6',
        index: 6,
        type: 'dialogue',
        character: 'CLARA',
        text: "I didn't leave because of the debt, Marcus. I left because your father asked me to.",
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 1: The Confrontation',
        objective: 'Drop the truth that stops him in his tracks.',
        memoryCue: 'Link "numbers" -> "debt", pivot sharply to "your father".',
      },
      {
        id: 'ferry_7',
        index: 7,
        type: 'dialogue',
        character: 'MARCUS',
        text: "Careful. He isn't here to defend himself.",
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 2: The Truth in the Ledger',
        objective: 'Warn her not to cross a sacred line.',
        isImportantCue: true,
      },
      {
        id: 'ferry_8',
        index: 8,
        type: 'dialogue',
        character: 'CLARA',
        text: 'Look at the back page before the ramp goes up. His signature is right beside mine.',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 2: The Truth in the Ledger',
        objective: 'Force him to look at undeniable evidence.',
        memoryCue: 'Against "defend himself", offer his own "signature" on the back page.',
      },
      {
        id: 'ferry_9',
        index: 9,
        type: 'dialogue',
        character: 'MARCUS',
        text: 'Why would he pay you to walk away from the only thing he loved?',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 2: The Truth in the Ledger',
        objective: 'Demand an explanation that makes sense of his father.',
        isImportantCue: true,
      },
      {
        id: 'ferry_10',
        index: 10,
        type: 'dialogue',
        character: 'CLARA',
        text: 'Because he knew you would never leave this pier as long as I was standing on it.',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 2: The Truth in the Ledger',
        objective: 'Reveal the painful sacrifice behind her departure.',
        memoryCue: 'Echo "walk away" with "never leave this pier".',
      },
      {
        id: 'ferry_11',
        index: 11,
        type: 'dialogue',
        character: 'MARCUS',
        text: "That's a convenient story to tell ten minutes before boarding.",
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 2: The Truth in the Ledger',
        objective: 'Shield himself with skepticism one final time.',
        isImportantCue: true,
      },
      {
        id: 'ferry_12',
        index: 12,
        type: 'dialogue',
        character: 'CLARA',
        text: 'Then miss the boat and prove me wrong.',
        sceneTitle: 'Scene 1 — Oban Pier, Night',
        beatTitle: 'Beat 2: The Truth in the Ledger',
        objective: 'Dare him to choose the truth over escape.',
        memoryCue: 'Final challenge answering "before boarding" -> "miss the boat".',
      },
    ],
  };

  const clockmakerMonologue: ScriptProject = {
    id: 'demo_clockmaker',
    title: "The Clockmaker's Apology",
    author: 'Original Audition Monologue',
    mode: 'monologue',
    sceneContext:
      'An ageing horologist speaks to an unseen younger apprentice while packing brass tools into a leather roll on the final evening of the workshop.',
    characterBackground:
      'Elias spent forty years measuring every second with mathematical perfection, only to realize he measured away his closest relationships.',
    deadline: futureIsoDate(7),
    playerCharacters: ['ELIAS'],
    characters: [
      {
        name: 'ELIAS',
        rate: 0.95,
        pitch: 0.95,
        objective: 'Pass on one hard-won lesson before closing the workshop forever.',
      },
    ],
    rawText: `ELIAS:
People think a watchmaker loves time, when the truth is we only love the illusion of holding it still.
For forty years I sat under this green lamp convincing myself that a clean escapement could solve any disorder.
If a spring snapped, you tempered another; if a gear slipped, you filed the brass until it obeyed.
I tried to mend my own house the exact same way, with tweezers and silence and measured intervals.
When your mother asked why I never looked up from the bench, I told her precision was a kind of devotion.
I actually believed that counting the hours accurately was the same as living inside them.
Take the bench, take the loupe, and keep the steady hands I taught you.
Just promise me you will let a clock run slow whenever someone you love walks through the door.`,
    aiAnalyzed: true,
    createdAt: now - 200000,
    updatedAt: now - 200000,
    lines: [
      {
        id: 'clock_1',
        index: 0,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'People think a watchmaker loves time, when the truth is we only love the illusion of holding it still.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 1: The Illusion of Control',
        objective: 'Disarm the romantic myth of his craft.',
        memoryCue: 'Opening thesis: "loves time" vs "holding it still".',
      },
      {
        id: 'clock_2',
        index: 1,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'For forty years I sat under this green lamp convincing myself that a clean escapement could solve any disorder.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 1: The Illusion of Control',
        objective: 'Confess forty years of self-deception.',
        memoryCue: 'Picture the green lamp and the clean escapement.',
      },
      {
        id: 'clock_3',
        index: 2,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'If a spring snapped, you tempered another; if a gear slipped, you filed the brass until it obeyed.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 1: The Illusion of Control',
        objective: 'Show the rigid satisfaction of mechanical obedience.',
        memoryCue: 'Two mechanical pairs: spring/tempered, gear/filed brass.',
      },
      {
        id: 'clock_4',
        index: 3,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'I tried to mend my own house the exact same way, with tweezers and silence and measured intervals.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 1: The Illusion of Control',
        objective: 'Bridge from clocks to the damage done at home.',
        memoryCue: 'Rule of three: tweezers, silence, measured intervals.',
      },
      {
        id: 'clock_5',
        index: 4,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'When your mother asked why I never looked up from the bench, I told her precision was a kind of devotion.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 2: The Inheritance',
        objective: 'Admit the excuse he used to hide behind his work.',
        memoryCue: 'Key turn: bringing "your mother" into the room.',
      },
      {
        id: 'clock_6',
        index: 5,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'I actually believed that counting the hours accurately was the same as living inside them.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 2: The Inheritance',
        objective: 'Expose the quiet tragedy of his mistake.',
        memoryCue: 'Contrast "counting the hours" vs "living inside them".',
      },
      {
        id: 'clock_7',
        index: 6,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'Take the bench, take the loupe, and keep the steady hands I taught you.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 2: The Inheritance',
        objective: 'Hand over his legacy cleanly.',
        memoryCue: 'Three gifts: bench, loupe, steady hands.',
      },
      {
        id: 'clock_8',
        index: 7,
        type: 'dialogue',
        character: 'ELIAS',
        text: 'Just promise me you will let a clock run slow whenever someone you love walks through the door.',
        sceneTitle: 'Act II — The Workshop',
        beatTitle: 'Beat 2: The Inheritance',
        objective: 'Leave the apprentice with one final plea.',
        memoryCue: 'Closing image: letting the clock run slow at the doorway.',
      },
    ],
  };

  const room408Dialogue: ScriptProject = {
    id: 'demo_room_408',
    title: 'Room 408',
    author: 'Original Three-Hander Noir',
    mode: 'dialogue',
    sceneContext:
      'A quiet hotel corridor after midnight. Detective Vera questions both the night concierge Julian and guest Nora about a missing keycard.',
    characterBackground:
      'Vera notices micro-contradictions. Both Julian and Nora are hiding something smaller than the crime itself.',
    deadline: futureIsoDate(14),
    playerCharacters: ['VERA'],
    characters: [
      {
        name: 'VERA',
        rate: 1.0,
        pitch: 1.0,
        objective: 'Expose the timeline contradiction between Julian and Nora.',
      },
      {
        name: 'JULIAN',
        rate: 1.05,
        pitch: 0.92,
        objective: 'Protect his job without lying under oath.',
      },
      {
        name: 'NORA',
        rate: 0.96,
        pitch: 1.12,
        objective: 'Keep her midnight visitor out of the police report.',
      },
    ],
    rawText: `INT. GRAND HOTEL CORRIDOR - NIGHT

JULIAN: The master key never leaves the brass hook behind reception, Inspector.
VERA: Then someone taught brass how to take the elevator to the fourth floor.
NORA: I already told your sergeant I was asleep by eleven.
VERA: Which makes it remarkable that room service logged fresh coffee at quarter past midnight.
JULIAN: That could have been an automated morning tray scheduled early.
VERA: Two cups, Julian. Nobody schedules a second cup by accident.
NORA: Fine. My brother stopped by for ten minutes, and he did not touch Room 408.
VERA: Good. Now give me his real name and we can all get some sleep.`,
    aiAnalyzed: true,
    createdAt: now - 100000,
    updatedAt: now - 100000,
    lines: [
      {
        id: 'r408_1',
        index: 0,
        type: 'dialogue',
        character: 'JULIAN',
        text: 'The master key never leaves the brass hook behind reception, Inspector.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 1: The Alibis',
        objective: 'Deflect blame cleanly.',
        isImportantCue: true,
      },
      {
        id: 'r408_2',
        index: 1,
        type: 'dialogue',
        character: 'VERA',
        text: 'Then someone taught brass how to take the elevator to the fourth floor.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 1: The Alibis',
        objective: 'Signal that she does not buy the official story.',
        memoryCue: 'Echo Julian’s "brass" -> "taught brass how to take the elevator".',
      },
      {
        id: 'r408_3',
        index: 2,
        type: 'dialogue',
        character: 'NORA',
        text: 'I already told your sergeant I was asleep by eleven.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 1: The Alibis',
        objective: 'Shut down questioning with irritation.',
        isImportantCue: true,
      },
      {
        id: 'r408_4',
        index: 3,
        type: 'dialogue',
        character: 'VERA',
        text: 'Which makes it remarkable that room service logged fresh coffee at quarter past midnight.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 1: The Alibis',
        objective: 'Undercut her timeline with a crisp fact.',
        memoryCue: 'Counter "asleep by eleven" with "fresh coffee at quarter past midnight".',
      },
      {
        id: 'r408_5',
        index: 4,
        type: 'dialogue',
        character: 'JULIAN',
        text: 'That could have been an automated morning tray scheduled early.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 2: The Crack',
        objective: 'Offer Nora an escape hatch.',
        isImportantCue: true,
      },
      {
        id: 'r408_6',
        index: 5,
        type: 'dialogue',
        character: 'VERA',
        text: 'Two cups, Julian. Nobody schedules a second cup by accident.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 2: The Crack',
        objective: 'Close Julian’s loophole softly and decisively.',
        memoryCue: 'Short punch: "Two cups, Julian."',
      },
      {
        id: 'r408_7',
        index: 6,
        type: 'dialogue',
        character: 'NORA',
        text: 'Fine. My brother stopped by for ten minutes, and he did not touch Room 408.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 2: The Crack',
        objective: 'Concede the minimum truth to protect the bigger secret.',
        isImportantCue: true,
      },
      {
        id: 'r408_8',
        index: 7,
        type: 'dialogue',
        character: 'VERA',
        text: 'Good. Now give me his real name and we can all get some sleep.',
        sceneTitle: 'Int. Grand Hotel Corridor — Night',
        beatTitle: 'Beat 2: The Crack',
        objective: 'Apply gentle, inevitable pressure.',
        memoryCue: 'Close the scene calmly: "real name" -> "get some sleep".',
      },
    ],
  };

  return [ferryDialogue, clockmakerMonologue, room408Dialogue].map((project) => {
    const playerSet = new Set(project.playerCharacters.map((c) => c.toUpperCase()));
    const chunked = project.lines.flatMap((line) => {
      if (line.type === 'dialogue' && playerSet.has(line.character.toUpperCase())) {
        return splitScriptLinesIntoShortThoughts([line], 'short');
      }
      return [line];
    });
    return {
      ...project,
      lines: chunked.map((l, idx) => ({ ...l, index: idx })),
    };
  });
}
