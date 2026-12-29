/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import type React from "react";
import { useSyncExternalStore } from "react";

export const needsComposerMirror = !globalThis.CSS?.supports?.("field-sizing", "content");

/**
 * True while an IME composition is in flight. Enter then commits the candidate, it must not send.
 * keyCode 229 covers browsers that report the composing keydown without `isComposing`.
 */
export function isImeComposing(event: React.KeyboardEvent): boolean {
    return event.nativeEvent.isComposing || event.keyCode === 229;
}

function touchPointerQuery(): MediaQueryList | undefined {
    return window.matchMedia?.("(pointer: coarse) and (not (any-pointer: fine))");
}

function prefersTouchKeyboard(): boolean {
    return touchPointerQuery()?.matches ?? false;
}

function subscribeToTouchPointer(onChange: () => void): () => void {
    const query = touchPointerQuery();
    query?.addEventListener?.("change", onChange);
    return () => query?.removeEventListener?.("change", onChange);
}

/** Hint Return as a newline on an on-screen keyboard, and as send elsewhere. */
export function useComposerEnterKeyHint(): "enter" | "send" {
    return useSyncExternalStore(subscribeToTouchPointer, prefersTouchKeyboard) ? "enter" : "send";
}

/** Enter without Shift sends on desktop. Touch typing needs an explicit keyboard gesture. */
export function isSendKey(event: React.KeyboardEvent): boolean {
    if (event.key !== "Enter" || event.shiftKey || isImeComposing(event)) return false;
    if (!prefersTouchKeyboard() || event.metaKey || event.ctrlKey) return true;
    // Chromium on Android gets `code` from the hardware scan code. Other engines can give
    // on-screen Return the same code, so let plain Return insert a newline there.
    return (event.code === "Enter" || event.code === "NumpadEnter") && /Android.*Chrome\//.test(navigator.userAgent);
}

/** If the preload is still pending, keep the current fallback for this focus session. */
export function holdComposerFont({ currentTarget: field }: React.FocusEvent<HTMLTextAreaElement>): void {
    const fallback =
        document.fonts?.check("13px Inter") === false
            ? getComputedStyle(field).fontFamily.replace(/\bInter,\s*/, "")
            : "";
    field.parentElement!.style.setProperty("--mj-composer-font", fallback);
}
