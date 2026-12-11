/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { act } from "react";

export function pointerMouse(type: string, x: number, y: number, pointerType?: string, detail = 1): MouseEvent {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, detail, clientX: x, clientY: y });
    if (pointerType !== undefined) Object.defineProperty(event, "pointerType", { value: pointerType });
    return event;
}

/** Exercise the real trigger, including clicks without pointerType (as on Safari). */
export async function expectPopoverTapAndMouseToggle(trigger: HTMLButtonElement): Promise<void> {
    const now = jest.spyOn(performance, "now").mockReturnValue(10);
    const focus = jest.spyOn(HTMLElement.prototype, "focus");
    const press = async (pointerType: string, detail = 1): Promise<void> => {
        const down = pointerMouse("pointerdown", 100, 200, pointerType);
        const click = pointerMouse("click", 100, 200, undefined, detail);
        await act(async () => {
            trigger.dispatchEvent(down);
            trigger.dispatchEvent(click);
        });
        expect(down.defaultPrevented).toBe(false);
        expect(click.defaultPrevented).toBe(false);
    };
    try {
        await press("touch");
        expect(trigger.getAttribute("aria-expanded")).toBe("true");

        now.mockReturnValue(110);
        // A compatibility sequence can land outside the panel or back on the opener.
        for (const type of ["mousedown", "click"]) {
            const event = pointerMouse(type, 100, 200);
            await act(async () => (type === "click" ? trigger : document.body).dispatchEvent(event));
            expect(event.defaultPrevented).toBe(true);
        }
        expect(trigger.getAttribute("aria-expanded")).toBe("true");
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });

        await act(async () => document.dispatchEvent(new Event("scroll")));
        expect(trigger.getAttribute("aria-expanded")).toBe("true");

        // A second genuine tap at the same point still toggles the popover closed.
        await press("touch");
        expect(trigger.getAttribute("aria-expanded")).toBe("false");

        now.mockReturnValue(120);
        await press("mouse");
        expect(trigger.getAttribute("aria-expanded")).toBe("true");
        now.mockReturnValue(130);
        await press("mouse", 2);
        expect(trigger.getAttribute("aria-expanded")).toBe("false");

        // Keyboard activation and menu navigation must remain available.
        await act(async () => trigger.click());
        expect(trigger.getAttribute("aria-expanded")).toBe("true");
        const items = trigger.parentElement?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]');
        if (items?.length) {
            expect(document.activeElement).toBe(items[0]);
            const arrow = (key: string): KeyboardEvent =>
                new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
            await act(async () => items[0].dispatchEvent(arrow("ArrowUp")));
            expect(document.activeElement).toBe(items[items.length - 1]);
            await act(async () => items[items.length - 1].dispatchEvent(arrow("ArrowDown")));
            expect(document.activeElement).toBe(items[0]);
        }
        focus.mockClear();
        await act(async () =>
            document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
        );
        expect(trigger.getAttribute("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(trigger);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    } finally {
        now.mockRestore();
        focus.mockRestore();
    }
}
