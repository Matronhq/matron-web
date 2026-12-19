/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React from "react";

import { stayPillAnnouncement, stayPillLabel, stayPillName } from "./stay-reading";

/**
 * The timeline's jump-to-bottom button. After a send from a scrolled-up place (`sentReplies`
 * set) it is a pill that says so, counting the replies since, with a polite live line.
 */
export function JumpToBottom({
    onClick,
    sentReplies,
}: {
    onClick: () => void;
    sentReplies?: number;
}): React.ReactElement {
    if (sentReplies === undefined) {
        return (
            <button type="button" className="mj_JumpToBottom" aria-label="Jump to bottom" onClick={onClick}>
                ↓
            </button>
        );
    }
    return (
        <>
            <span className="mj_ScreenReaderOnly" role="status" aria-live="polite">
                {stayPillAnnouncement(sentReplies)}
            </span>
            <button
                type="button"
                className="mj_JumpToBottom mj_JumpToBottom_pill"
                aria-label={stayPillName(sentReplies)}
                onClick={onClick}
            >
                {stayPillLabel(sentReplies)}
            </button>
        </>
    );
}
