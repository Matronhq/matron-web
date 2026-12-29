/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import type React from "react";

import { holdComposerFont, isImeComposing, isSendKey } from "../composer-input";

describe("holdComposerFont", () => {
    it("keeps the fallback through a late font arrival and picks up Inter on the next focus", () => {
        const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
        const check = jest.fn().mockReturnValueOnce(false).mockReturnValue(true);
        Object.defineProperty(document, "fonts", { configurable: true, value: { check } });
        const holder = document.createElement("div");
        const field = document.createElement("textarea");
        field.style.fontFamily = "Inter, sans-serif";
        holder.append(field);
        document.body.append(holder);
        const focus = { currentTarget: field } as React.FocusEvent<HTMLTextAreaElement>;
        try {
            holdComposerFont(focus);
            expect(holder.style.getPropertyValue("--mj-composer-font")).toBe("sans-serif");
            holdComposerFont(focus);
            expect(holder.style.getPropertyValue("--mj-composer-font")).toBe("");
        } finally {
            holder.remove();
            if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
            else Reflect.deleteProperty(document, "fonts");
        }
    });
});

describe("send key", () => {
    function key(init: {
        key: string;
        shiftKey?: boolean;
        keyCode?: number;
        isComposing?: boolean;
    }): React.KeyboardEvent {
        return {
            key: init.key,
            shiftKey: init.shiftKey ?? false,
            keyCode: init.keyCode ?? 0,
            nativeEvent: { isComposing: init.isComposing ?? false },
        } as unknown as React.KeyboardEvent;
    }

    it("sends on Enter, not on Shift+Enter", () => {
        expect(isSendKey(key({ key: "Enter" }))).toBe(true);
        expect(isSendKey(key({ key: "Enter", shiftKey: true }))).toBe(false);
        expect(isSendKey(key({ key: "a" }))).toBe(false);
    });

    it("does not send while an IME composition is in flight", () => {
        expect(isImeComposing(key({ key: "Enter", isComposing: true }))).toBe(true);
        expect(isImeComposing(key({ key: "Enter", keyCode: 229 }))).toBe(true);
        expect(isSendKey(key({ key: "Enter", isComposing: true }))).toBe(false);
        expect(isSendKey(key({ key: "Enter", keyCode: 229 }))).toBe(false);
    });
});
