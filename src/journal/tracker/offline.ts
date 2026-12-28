/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// What the tracker keeps in this browser so a reload, a Back, or a lost connection loses nothing:
// the reply being typed on each item, and the wording for a list or thread shown from a kept copy.

import type { Session } from "../types";
import { utf8Length } from "../types";

/** The longest reply draft that is kept; a longer one stays in the box but is not saved. */
export const MAX_ITEM_DRAFT_BYTES = 64 * 1024;
/** How many items can have a kept draft; the one least recently typed in goes first. */
export const MAX_ITEM_DRAFTS = 50;

interface StoredDraft {
    text: string;
    at: number;
}

function draftPrefix(session: Session): string {
    return `matron:item-draft:v1:${encodeURIComponent(session.serverUrl)}:${session.userId}:`;
}

function parseDraft(raw: string | null): StoredDraft | undefined {
    if (raw === null) return undefined;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) return undefined;
        const { text, at } = parsed as Partial<StoredDraft>;
        return typeof text === "string" && typeof at === "number" ? { text, at } : undefined;
    } catch {
        return undefined;
    }
}

/** The reply last typed on an item and not sent, or "" (none, or storage is unavailable). */
export function readItemDraft(session: Session | undefined, itemId: string): string {
    if (!session) return "";
    try {
        return parseDraft(localStorage.getItem(draftPrefix(session) + itemId))?.text ?? "";
    } catch {
        return "";
    }
}

/**
 * Keeps the reply being typed on an item; an empty one (sent, or cleared) is forgotten. Best
 * effort: with storage full or unavailable the text simply lives in the box as it always did.
 */
export function saveItemDraft(session: Session | undefined, itemId: string, text: string, now = Date.now()): void {
    if (!session) return;
    const prefix = draftPrefix(session);
    try {
        if (text.trim() === "" || utf8Length(text) > MAX_ITEM_DRAFT_BYTES) {
            localStorage.removeItem(prefix + itemId);
            return;
        }
        localStorage.setItem(prefix + itemId, JSON.stringify({ text, at: now } satisfies StoredDraft));
        const kept: { key: string; at: number }[] = [];
        for (let index = 0; index < localStorage.length; index += 1) {
            const key = localStorage.key(index);
            if (key?.startsWith(prefix)) kept.push({ key, at: parseDraft(localStorage.getItem(key))?.at ?? 0 });
        }
        if (kept.length <= MAX_ITEM_DRAFTS) return;
        kept.sort((a, b) => a.at - b.at);
        for (const { key } of kept.slice(0, kept.length - MAX_ITEM_DRAFTS)) localStorage.removeItem(key);
    } catch {
        // Storage full or unavailable.
    }
}

/** How long ago something was loaded, for "Showing what was loaded <this> ago". */
export function loadedAgo(loadedAt: number, now = Date.now()): string {
    const minutes = Math.floor(Math.max(0, now - loadedAt) / 60_000);
    if (minutes < 1) return "less than a minute";
    if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
    const days = Math.floor(hours / 24);
    return days === 1 ? "1 day" : `${days} days`;
}
