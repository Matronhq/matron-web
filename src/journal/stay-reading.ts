/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import type { JournalEvent, PendingMessage } from "./types";
import { copiedVoiceNoteWords } from "./voice-note-fold";

/**
 * Sending while scrolled up keeps the reader's place: the timeline does not jump to the bottom,
 * and the jump button becomes a pill that says the message went and counts the replies since.
 * A send from the bottom follows the tail, as it always has.
 */

/** Where the timeline's tail was when the send happened: replies after it are the new ones. */
export interface SendPoint {
    afterSeq: number;
    /** Which send this is, so a second send is announced again. */
    tick: number;
}

export function sendPoint(events: readonly JournalEvent[], tick: number): SendPoint {
    let afterSeq = -Infinity;
    for (const event of events) afterSeq = Math.max(afterSeq, event.seq);
    return { afterSeq, tick };
}

/** A send that has just failed: a pending message newly in error since the last look. */
export function newlyFailed(before: readonly PendingMessage[], after: readonly PendingMessage[]): boolean {
    const failed = new Set(before.filter((m) => m.attachState === "error").map((m) => m.localId));
    return after.some((m) => m.attachState === "error" && !failed.has(m.localId));
}

/** The bridge's copy of a voice note's words is not a reply, whether or not its note is loaded. */
function isVoiceNoteCopy(event: JournalEvent): boolean {
    const body = event.payload.body ?? event.payload.text;
    return typeof body === "string" && copiedVoiceNoteWords(body) !== undefined;
}

/** Replies that landed after the send: newer than its tail, so older history never counts. */
export function repliesSince(events: readonly JournalEvent[], point: SendPoint): number {
    let count = 0;
    for (const event of events) {
        if (
            event.seq > point.afterSeq &&
            event.type === "text" &&
            !event.sender.startsWith("user:") &&
            !isVoiceNoteCopy(event)
        ) {
            count += 1;
        }
    }
    return count;
}

function replies(count: number): string {
    return `${count} new ${count === 1 ? "reply" : "replies"}`;
}

/** The pill's words: "Sent ✓ · 1 new reply · Jump to latest ↓". */
export function stayPillLabel(count: number): string {
    return `Sent ✓${count > 0 ? ` · ${replies(count)}` : ""} · Jump to latest ↓`;
}

/** The live line: said once per send. The text alternates so a second send is read out too. */
export function sentAnnouncement(point: SendPoint | null): string {
    if (!point) return "";
    return point.tick % 2 === 0 ? "Sent." : "Sent.\u00a0";
}

/** The pill's accessible name. */
export function stayPillName(count: number): string {
    return count > 0 ? `Jump to latest, ${replies(count)}` : "Jump to latest";
}
