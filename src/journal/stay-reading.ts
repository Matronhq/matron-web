/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Sending while scrolled up keeps the reader's place: the timeline does not jump to the bottom,
 * and the jump button becomes a pill that says the message went and counts the replies since.
 * A send from the bottom follows the tail, as it always has.
 */

/** The replies there already were when the send happened; later ones are the new ones. */
export type ReplyBaseline = ReadonlySet<string | number>;

export function replyBaseline(replyKeys: readonly (string | number)[]): ReplyBaseline {
    return new Set(replyKeys);
}

/** How many replies have landed since the baseline was taken. */
export function newReplyCount(replyKeys: readonly (string | number)[], baseline: ReplyBaseline): number {
    let count = 0;
    for (const key of replyKeys) if (!baseline.has(key)) count += 1;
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

/** What a screen reader hears when the pill appears and when the count changes. */
export function stayPillAnnouncement(count: number): string {
    return count > 0 ? `Sent. ${replies(count)}.` : "Sent.";
}
