/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import type { JournalEvent } from "./types";

/** What the bridge writes before a voice note's words when it copies them into the chat. */
export const VOICE_NOTE_COPY_PREFIX = "[Voice note transcription]:";

/** How long after a voice note its copy may arrive and still be paired with it. */
export const VOICE_NOTE_MAX_COPY_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * A voice note: audio the user recorded in the composer and sent, which the bridge transcribes for
 * the agent. An audio file of the user's own that was picked as a file (`as_file`) is not one.
 */
export function isVoiceNote(event: JournalEvent): boolean {
    if (event.type !== "file" || !event.sender.startsWith("user:")) return false;
    const contentType = event.payload.content_type;
    if (typeof contentType !== "string" || !contentType.toLowerCase().startsWith("audio/")) return false;
    return event.payload.as_file !== true;
}

/** The words a voice note carries itself: the journal keeps them on the event once the audio has
 *  been deleted. */
export function voiceNotePayloadTranscript(event: JournalEvent): string | undefined {
    const words = event.payload.transcript;
    if (typeof words !== "string") return undefined;
    const trimmed = words.trim();
    return trimmed || undefined;
}

/**
 * The words in a bridge copy, one entry per voice note in the order they were sent, or `undefined`
 * when `body` is not a copy. A copy made at the end of a busy agent turn holds every voice note
 * queued during it, one `[Voice note transcription]:` paragraph each. A paragraph with no words
 * makes the whole body not a copy.
 */
export function copiedVoiceNoteWords(body: string): string[] | undefined {
    if (!body.startsWith(VOICE_NOTE_COPY_PREFIX)) return undefined;
    const parts = body.slice(VOICE_NOTE_COPY_PREFIX.length).split(`\n\n${VOICE_NOTE_COPY_PREFIX}`);
    const words: string[] = [];
    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) return undefined;
        words.push(trimmed);
    }
    return words;
}

export interface VoiceNoteFold {
    /** The copied words per voice-note seq. */
    words: ReadonlyMap<number, string>;
    /** Seqs of the bridge copies folded into a voice note, which the timeline leaves out. */
    hiddenCopies: ReadonlySet<number>;
}

export const EMPTY_VOICE_NOTE_FOLD: VoiceNoteFold = { words: new Map(), hiddenCopies: new Set() };

/**
 * Pairs each of the bridge's "[Voice note transcription]: …" copies with the voice notes it
 * repeats, so the words show in the note's own bubble and the copy is not drawn on its own.
 *
 * The copy names no note, so the pairing goes by order. The bridge posts a copy once the words
 * reach the agent: straight after the note or, while the agent is busy, at the end of its turn with
 * one paragraph per note queued during it. A note whose words never arrive (an empty recording, a
 * failed transcription) gets no copy at all. So each copy takes the most recent waiting notes at
 * most a day older than it, as many as it has paragraphs, matched in order. Taking the most recent
 * ones rather than the oldest keeps a note that never got a copy from stealing the next note's
 * words. A copy that cannot pair every paragraph stays a message of its own.
 *
 * Only the rendering changes: the copy stays in the journal, and agents read it as before.
 * `events` must be in timeline order, oldest first.
 */
export function foldVoiceNotes(events: readonly JournalEvent[]): VoiceNoteFold {
    const words = new Map<number, string>();
    const hiddenCopies = new Set<number>();
    // Voice notes not yet paired with a copy, oldest first.
    let waiting: JournalEvent[] = [];
    for (const event of events) {
        if (isVoiceNote(event)) {
            waiting.push(event);
            continue;
        }
        if (event.type !== "text" || event.sender.startsWith("user:")) continue;
        const body = event.payload.body;
        if (typeof body !== "string") continue;
        const copied = copiedVoiceNoteWords(body);
        if (!copied) continue;
        const recent = waiting.filter((note) => event.ts - note.ts <= VOICE_NOTE_MAX_COPY_DELAY_MS);
        if (recent.length < copied.length) continue;
        const notes = recent.slice(recent.length - copied.length);
        notes.forEach((note, index) => words.set(note.seq, copied[index]));
        waiting = waiting.filter((note) => !notes.includes(note));
        hiddenCopies.add(event.seq);
    }
    if (hiddenCopies.size === 0) return EMPTY_VOICE_NOTE_FOLD;
    return { words, hiddenCopies };
}
