/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import type { JournalEvent, PendingMessage } from "./types";

/**
 * Sending while scrolled up keeps the reader's place: the timeline does not jump to the bottom,
 * and the jump button becomes a pill that says the message went and counts the replies since.
 * A send from the bottom follows the tail, as it always has.
 */

/** Where the timeline's tail was when the send happened: replies after it are the new ones. */
export interface SendPoint {
    afterSeq: number;
    /** Failed sends already in the conversation, so a new failure can take the pill away. */
    failed: number;
}

export function sendPoint(events: readonly JournalEvent[], pending: readonly PendingMessage[]): SendPoint {
    let afterSeq = -Infinity;
    for (const event of events) afterSeq = Math.max(afterSeq, event.seq);
    return { afterSeq, failed: failedSends(pending) };
}

export function failedSends(pending: readonly PendingMessage[]): number {
    return pending.filter((message) => message.attachState === "error").length;
}

/** Replies that landed after the send: newer than its tail, so older history never counts. */
export function repliesSince(events: readonly JournalEvent[], point: SendPoint): number {
    let count = 0;
    for (const event of events) {
        if (event.seq > point.afterSeq && event.type === "text" && !event.sender.startsWith("user:")) count += 1;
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

/** The pill's accessible name. */
export function stayPillName(count: number): string {
    return count > 0 ? `Jump to latest, ${replies(count)}` : "Jump to latest";
}
