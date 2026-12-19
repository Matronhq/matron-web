/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    newReplyCount,
    replyBaseline,
    stayPillAnnouncement,
    stayPillLabel,
    stayPillName,
} from "../../../src/journal/stay-reading";

describe("stay where you are reading after sending", () => {
    it("counts only the replies after the send", () => {
        const baseline = replyBaseline([1, 3, 5]);
        expect(newReplyCount([1, 3, 5], baseline)).toBe(0);
        expect(newReplyCount([1, 3, 5, 8], baseline)).toBe(1);
        expect(newReplyCount([1, 3, 5, 8, 9], baseline)).toBe(2);
        expect(newReplyCount([], replyBaseline([]))).toBe(0);
    });

    it("words the pill, its name and its announcement", () => {
        expect(stayPillLabel(0)).toBe("Sent ✓ · Jump to latest ↓");
        expect(stayPillLabel(1)).toBe("Sent ✓ · 1 new reply · Jump to latest ↓");
        expect(stayPillLabel(2)).toBe("Sent ✓ · 2 new replies · Jump to latest ↓");
        expect(stayPillName(0)).toBe("Jump to latest");
        expect(stayPillName(3)).toBe("Jump to latest, 3 new replies");
        expect(stayPillAnnouncement(0)).toBe("Sent.");
        expect(stayPillAnnouncement(1)).toBe("Sent. 1 new reply.");
        expect(stayPillAnnouncement(3)).toBe("Sent. 3 new replies.");
    });
});
