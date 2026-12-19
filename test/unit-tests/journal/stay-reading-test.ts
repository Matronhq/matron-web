/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { failedSends, repliesSince, sendPoint, stayPillLabel, stayPillName } from "../../../src/journal/stay-reading";
import type { JournalEvent, PendingMessage } from "../../../src/journal/types";

const text = (seq: number, sender: string): JournalEvent => ({
    seq,
    convo_id: "c1",
    ts: seq,
    sender,
    type: "text",
    payload: { body: "words" },
});

describe("stay where you are reading after sending", () => {
    it("counts only replies newer than the send, never older history or own messages", () => {
        const point = sendPoint([text(10, "agent:a"), text(11, "user:me")], []);
        expect(repliesSince([text(10, "agent:a"), text(11, "user:me")], point)).toBe(0);
        // An older page arrives, then a reply and another own message.
        const later = [text(4, "agent:a"), text(5, "agent:a"), ...[10, 11].map((seq) => text(seq, "agent:a"))];
        expect(repliesSince([...later, text(12, "agent:a"), text(13, "user:me")], point)).toBe(1);
        expect(repliesSince([text(12, "agent:a"), { ...text(14, "agent:a"), type: "tool_call" }], point)).toBe(1);
        expect(repliesSince([text(1, "agent:a")], sendPoint([], []))).toBe(1);
    });

    it("notes the failed sends already there", () => {
        const failed: PendingMessage = { localId: "a", convoId: "c1", body: "", createdAt: 1, attachState: "error" };
        const sending: PendingMessage = { ...failed, localId: "b", attachState: "sending" };
        expect(failedSends([failed, sending])).toBe(1);
        expect(sendPoint([], [failed]).failed).toBe(1);
    });

    it("words the pill and its name", () => {
        expect(stayPillLabel(0)).toBe("Sent ✓ · Jump to latest ↓");
        expect(stayPillLabel(1)).toBe("Sent ✓ · 1 new reply · Jump to latest ↓");
        expect(stayPillLabel(2)).toBe("Sent ✓ · 2 new replies · Jump to latest ↓");
        expect(stayPillName(0)).toBe("Jump to latest");
        expect(stayPillName(3)).toBe("Jump to latest, 3 new replies");
    });
});
