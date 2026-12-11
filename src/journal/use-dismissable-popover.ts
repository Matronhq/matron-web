/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
    type KeyboardEvent as ReactKeyboardEvent,
    type FocusEvent as ReactFocusEvent,
    type Dispatch,
    type RefObject,
    type SetStateAction,
    useCallback,
    useLayoutEffect,
    useRef,
    useState,
} from "react";

type OpeningTap = [at: number, x: number, y: number];

function isTap(pointerType: string): boolean {
    return pointerType === "touch" || pointerType === "pen";
}

const edges = ["left", "top", "right", "bottom"] as const;
const menuItems = '[role="menuitem"], [role="menuitemradio"]';

/** Menu navigation; Escape restores focus without scrolling the anchor. */
function onPopoverMenuKeyDown(
    event: ReactKeyboardEvent<HTMLElement>,
    close: () => void,
    openerRef: RefObject<HTMLElement | null>,
    homeEnd = false,
): void {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(menuItems));
    const index = items.findIndex((item) => item === document.activeElement);
    if (homeEnd && (event.key === "Home" || event.key === "End")) {
        event.preventDefault();
        items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next = index === -1 ? (step === 1 ? 0 : items.length - 1) : (index + step + items.length) % items.length;
        items[next]?.focus();
    } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        openerRef.current?.focus({ preventScroll: true });
    }
}

/** Shared state, refs and keyboard handling for the click-only header menus. */
export function useHeaderMenu(homeEnd = false) {
    const [open, setOpen] = useState(false);
    const openerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const close = useCallback(() => setOpen(false), []);
    const { openingProps, onBlur } = useDismissablePopover(open, close, { openerRef, panelRef }, setOpen);
    return {
        open,
        close,
        openerRef,
        openingProps,
        panelProps: {
            ref: panelRef,
            onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) =>
                onPopoverMenuKeyDown(event, close, openerRef, homeEnd),
        },
        onBlur,
    };
}

/**
 * Closes an open popover on a pointer press outside its opener and panel, on Escape (focus
 * goes back to the opener) and on a scroll that moves its anchor. Spread `openingProps` onto
 * the opener to guard touch/pen openings against delayed compatibility clicks, and attach
 * `onBlur` to the containing group to close when focus leaves it.
 * For hover disclosures, `activated` tracks click-pinned rather than hover-open state, so only
 * click/keyboard activation moves focus into the panel.
 */
export function useDismissablePopover<T extends HTMLElement>(
    open: boolean,
    close: () => void,
    refs: { openerRef: RefObject<T | null>; panelRef: RefObject<HTMLElement | null> },
    setActivated: Dispatch<SetStateAction<boolean>>,
    activated = open,
) {
    const { openerRef, panelRef } = refs;
    // A pending touch/pen press identifies its button; only the opening click arms the guard
    // with a time and point. Safari's click may be a MouseEvent with no pointerType.
    const tapRef = useRef<Element | OpeningTap | null>(null);
    useLayoutEffect(() => {
        if (!open) {
            tapRef.current = null;
            return;
        }
        // Snapshot when opened or pinned, before focusing. Other scrollers can emit scrolls
        // without moving the anchor.
        const anchor = openerRef.current?.getBoundingClientRect();
        // Cancel delayed compatibility mouse events before they move focus or activate a control.
        // A fresh pointerdown starts a new interaction. Compatibility mouse events arrive
        // without another pointerdown, so they can be filtered without swallowing a real mouse press.
        const guard = (event: MouseEvent): void => {
            const tap = tapRef.current;
            if (!Array.isArray(tap)) return;
            if (
                event.type === "pointerdown" ||
                performance.now() - tap[0] > 400 ||
                Math.abs(event.clientX - tap[1]) > 8 ||
                Math.abs(event.clientY - tap[2]) > 8 ||
                (event.type === "click" && event.detail === 0)
            ) {
                tapRef.current = null;
                return;
            }
            event.preventDefault();
            event.stopPropagation();
        };
        const onPointerDown = (event: PointerEvent): void => {
            const target = event.target as Node;
            if (!openerRef.current?.contains(target) && !panelRef.current?.contains(target)) close();
        };
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key !== "Escape") return;
            close();
            openerRef.current?.focus({ preventScroll: true });
        };
        const onScroll = (event: Event): void => {
            if (panelRef.current?.contains(event.target as Node)) return;
            const opener = openerRef.current;
            if (anchor && opener?.isConnected) {
                const current = opener.getBoundingClientRect();
                if (edges.every((edge) => Math.abs(current[edge] - anchor[edge]) <= 2)) return;
            }
            close();
        };
        const listeners: [string, EventListener, boolean?][] = [
            ["pointerdown", guard as EventListener, true],
            ["mousedown", guard as EventListener, true],
            ["click", guard as EventListener, true],
            ["pointerdown", onPointerDown as EventListener],
            ["keydown", onKeyDown as EventListener],
            ["scroll", onScroll, true],
        ];
        for (const listener of listeners) document.addEventListener(...listener);

        if (activated) {
            const panel = panelRef.current;
            (panel?.querySelector<HTMLElement>(menuItems) ?? panel)?.focus({ preventScroll: true });
        }
        return () => {
            for (const listener of listeners) document.removeEventListener(...listener);
        };
    }, [open, activated, close, openerRef, panelRef]);

    return {
        openingProps: {
            ref: openerRef,
            onPointerDown: (event: ReactPointerEvent) => {
                tapRef.current = isTap(event.pointerType) ? event.currentTarget : null;
            },
            onPointerCancel: () => {
                tapRef.current = null;
            },
            onClick: (event: ReactMouseEvent) => {
                tapRef.current =
                    !activated && tapRef.current === event.currentTarget && event.detail > 0
                        ? [performance.now(), event.clientX, event.clientY]
                        : null;
                setActivated((current) => !current);
            },
        },
        onBlur: (event: ReactFocusEvent<HTMLElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
        },
    };
}
