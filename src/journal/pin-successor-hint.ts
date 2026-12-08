/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { useSyncExternalStore } from "react";

import type { Session } from "./types";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** A local preference, shared by Settings and the sidebar for the signed-in account. */
export function usePinSuccessorHint(session: Session | undefined): [boolean, (value: boolean) => void] {
    const key = session && `matron.pinSuccessorHint:${encodeURIComponent(session.serverUrl)}:${session.userId}`;
    const value = useSyncExternalStore(subscribe, () => {
        try {
            return !key || localStorage.getItem(key) !== "false";
        } catch {
            return true;
        }
    });
    return [
        value,
        (next) => {
            if (!key) return;
            try {
                localStorage.setItem(key, String(next));
            } catch {
                // Storage unavailable: the setting just does not stick.
            }
            listeners.forEach((listener) => listener());
        },
    ];
}
