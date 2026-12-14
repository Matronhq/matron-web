/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * The update prompt. A window left open (the installed app most of all) keeps running the build
 * it loaded. It compares the entry bundles in index.html with the ones this page runs.
 * When they differ it offers a reload. It asks on resume and
 * never while hidden.
 */

import React, { useEffect, useRef, useState } from "react";

import { appWorkerRegistration, reloadAppVersion } from "./app-worker";
import { entryVersion } from "./shell-sw";

/** Coalesce a burst of resume events, not separate visits to the foreground. */
export const UPDATE_CHECK_MIN_GAP_MS = 1000;

/** The newer entry version once one is deployed, else undefined. */
export function useNewVersion(): string | undefined {
    const [latest, setLatest] = useState<string>();
    useEffect(() => {
        const running = entryVersion(document.head.innerHTML);
        if (!running || typeof fetch !== "function") return undefined;
        const assets = new URL(process.env.PUBLIC_PATH || "/", window.location.origin);
        let lastAt = -Infinity;
        let active: AbortController | undefined;
        let timer: number | undefined;
        let checkCount = 0;
        // A worker's script URL does not identify its build. Ask once per detected version,
        // even if an older worker is installing/waiting; Later must not restart this check.
        const requested = new Set<string>();
        const cancel = (): void => {
            window.clearTimeout(timer);
            active?.abort();
            active = undefined;
        };
        const check = (): void => {
            if (document.hidden || active || Date.now() - lastAt < UPDATE_CHECK_MIN_GAP_MS) return;
            lastAt = Date.now();
            const controller = (active = new AbortController());
            timer = window.setTimeout(cancel, 15000);
            // A non-navigation HTML request is outside the shell worker's cache routes.
            // no-store plus a fresh URL also avoids browser/intermediary cached HTML.
            // The current route serves the app HTML when the bundles live on a CDN.
            const html = new URL(
                assets.origin === window.location.origin ? "index.html" : window.location.href,
                assets,
            );
            html.hash = "";
            html.searchParams.set("build-check", `${lastAt}-${++checkCount}`);
            fetch(html.href, {
                cache: "no-store",
                credentials: "same-origin",
                signal: controller.signal,
            })
                .then((response) => (response.ok ? response.text() : ""))
                .then((text) => {
                    const deployed = entryVersion(text);
                    if (active !== controller || !deployed) return;
                    if (deployed === running) {
                        setLatest(undefined);
                        return;
                    }
                    setLatest(deployed);
                    if (requested.has(deployed)) return;
                    requested.add(deployed);
                    // Prefetch the worker only. Activation and navigation are user-initiated.
                    void appWorkerRegistration()
                        .then((registration) => registration?.update())
                        .catch(() => undefined);
                })
                .catch(() => undefined)
                .finally(() => {
                    if (active === controller) {
                        window.clearTimeout(timer);
                        active = undefined;
                    }
                });
        };
        // A request started before suspension may not settle until long after resume.
        // Forget the gap on hide/pagehide, so even a short trip away gets a fresh check.
        const onHide = (): void => {
            cancel();
            lastAt = -Infinity;
        };
        const onVisibility = (): void => {
            if (document.hidden) onHide();
            else check();
        };
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("focus", check);
        window.addEventListener("pageshow", check);
        window.addEventListener("pagehide", onHide);
        return () => {
            cancel();
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("focus", check);
            window.removeEventListener("pageshow", check);
            window.removeEventListener("pagehide", onHide);
        };
    }, []);
    return latest;
}

/** The app-wide update banner. Later dismisses only this build, not future deployments. */
export function UpdatePrompt(): React.ReactElement | null {
    const latest = useNewVersion();
    const [dismissed, setDismissed] = useState<string>();
    if (!latest || latest === dismissed) return null;
    return <ReloadOffer key={latest} version={latest} dismiss={() => setDismissed(latest)} />;
}

function ReloadOffer({ version, dismiss }: { version: string; dismiss: () => void }): React.ReactElement {
    const pending = useRef<AbortController | null>(null);
    const [status, setStatus] = useState<"pending" | "failed">();
    useEffect(() => () => pending.current?.abort(), []);
    return (
        <div className="mj_UpdateBanner">
            <span role="status">
                {status === "pending"
                    ? "Preparing update…"
                    : status === "failed"
                      ? "Couldn’t reload. Try again."
                      : "New version available"}
            </span>
            <button
                type="button"
                disabled={status === "pending"}
                onClick={() => {
                    if (pending.current) return;
                    const attempt = new AbortController();
                    pending.current = attempt;
                    setStatus("pending");
                    void reloadAppVersion(window, version, attempt.signal).then((result) => {
                        if (attempt.signal.aborted || result === "reloading") return;
                        pending.current = null;
                        setStatus(result === "failed" ? "failed" : undefined);
                    });
                }}
            >
                Reload
            </button>
            <button
                type="button"
                onClick={() => {
                    pending.current?.abort();
                    dismiss();
                }}
            >
                Later
            </button>
        </div>
    );
}
