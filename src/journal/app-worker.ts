/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { deleteShellCaches, workerServesPush } from "./shell-sw";
import { pushScope } from "./web-push";

interface AppWorkerEnvironment {
    serviceWorker?: { register(url: string, options: { scope: string }): Promise<unknown> };
    publicPath: string;
    production: boolean;
    /** The page runs as the installed app (see runsInstalled), not in a browser tab. */
    standalone: boolean;
    pageUrl: string;
}

/**
 * Whether the page runs as the installed app rather than in a browser tab: display-mode standalone,
 * or navigator.standalone, which is how Safari on iOS marks a home-screen app.
 */
export function runsInstalled(win: { matchMedia?(query: string): { matches: boolean }; navigator: object }): boolean {
    const iosStandalone = (win.navigator as { standalone?: unknown }).standalone === true;
    return Boolean(win.matchMedia?.("(display-mode: standalone)").matches) || iosStandalone;
}

/**
 * Registers sw.js (the offline app shell and push handlers) once the page has loaded, in the
 * installed app of a production build served from the page's own origin. A browser tab gets no
 * worker from this; turning on web push still registers it there. Browsers offer the install
 * without a worker. It is the same script and scope that web
 * push registers, so the two share one registration. Returns whether it asked to register.
 */
export function registerAppWorker(environment: AppWorkerEnvironment): boolean {
    const scope = pushScope(environment.publicPath);
    if (!environment.production || !environment.standalone || !environment.serviceWorker || scope === null)
        return false;
    const scopeUrl = new URL(scope, environment.pageUrl);
    environment.serviceWorker
        .register(new URL("sw.js", scopeUrl).href, { scope })
        .catch(() => undefined /* No worker means no offline shell; the app works as before. */);
    return true;
}

interface AppWorkerRegistration {
    /** The registration's scope as an absolute URL. */
    scope: string;
    active?: { scriptURL: string } | null;
    pushManager?: { getSubscription(): Promise<unknown> };
    unregister(): Promise<boolean>;
}

/**
 * The page's side of the off switch (OFFLINE_SHELL_OFF=1, see index.tsx): instead of registering
 * sw.js, deletes the shell caches and removes the page's registration, unless web push still uses
 * it (the new sw.js then keeps it as a push-only worker with no caches). The page deletes the caches
 * itself because unregistering does not, and once the registration is gone no worker is left to.
 * `caches` is the window's Cache Storage, undefined where the browser has none.
 */
export async function unregisterAppWorker(
    serviceWorker: { getRegistration(scope: string): Promise<AppWorkerRegistration | undefined> } | undefined,
    publicPath: string,
    caches?: { keys(): Promise<string[]>; delete(name: string): Promise<boolean> },
): Promise<void> {
    const scope = pushScope(publicPath);
    try {
        if (caches) await deleteShellCaches(caches);
    } catch {
        /* Storage refused; a later load tries again. */
    }
    try {
        const registration = scope === null ? undefined : await serviceWorker?.getRegistration(scope);
        // getRegistration matches the longest scope prefix, so it can return a registration of
        // some other app higher up the origin (say "/" when Matron runs at /app/). Only remove ours.
        if (!registration || registration.scope !== new URL(scope!, registration.scope).href) return;
        if (registration.active && (await workerServesPush(registration.active.scriptURL, registration))) return;
        await registration.unregister();
    } catch {
        /* The browser refused; the new sw.js removes itself on activate anyway. */
    }
}

/** Don't update or message a worker belonging to a different app higher up the origin. */
export async function appWorkerRegistration(win: Window = window): Promise<ServiceWorkerRegistration | undefined> {
    const scope = pushScope(process.env.PUBLIC_PATH || "/");
    if (scope === null) return undefined;
    const registration = await win.navigator.serviceWorker?.getRegistration(scope);
    return registration?.scope === new URL(scope, win.location.href).href ? registration : undefined;
}

export const BEFORE_UPDATE_RELOAD = "matron:before-update-reload";

export type ReloadResult = "reloading" | "cancelled" | "failed";

export async function reloadAppVersion(win: Window, version: string, signal: AbortSignal): Promise<ReloadResult> {
    const reload = (): ReloadResult => {
        if (signal.aborted) return "cancelled";
        // An editor can become dirty while the worker is preparing. Ask at navigation time.
        if (
            !win.dispatchEvent(new Event(BEFORE_UPDATE_RELOAD, { cancelable: true })) &&
            !win.confirm("Reload and discard unsent work?")
        )
            return "cancelled";
        win.location.reload();
        return "reloading";
    };
    const workers = win.navigator.serviceWorker;
    if (!workers?.controller) return reload();
    const registration = await appWorkerRegistration(win).catch(() => null);
    if (signal.aborted) return "cancelled";
    if (registration === null) return "failed";
    if (!registration) return reload();

    return new Promise<ReloadResult>((resolve) => {
        let checked = false;
        let finished = false;
        const requested = new Set<ServiceWorker>();
        const confirmed = new Set<ServiceWorker>();
        const abort = (): void => finish("cancelled");
        const finish = (result: ReloadResult): void => {
            finished = true;
            win.clearInterval(poll);
            win.clearTimeout(deadline);
            workers.removeEventListener("message", onMessage);
            signal.removeEventListener("abort", abort);
            resolve(result);
        };
        const request = (worker: ServiceWorker): void => {
            if (requested.has(worker)) return;
            requested.add(worker);
            try {
                worker.postMessage({ type: "ACTIVATE_VERSION", version });
            } catch {
                // This worker may be gone. A replacement can still answer before the deadline.
            }
        };
        const advance = (): void => {
            if (finished) return;
            const controller = workers.controller;
            if (controller && confirmed.has(controller) && controller.state === "activated") {
                finish(reload());
                return;
            }
            if (controller && controller === registration.active) request(controller);
            const waiting = registration.waiting;
            if (checked && !registration.installing && waiting) request(waiting);
        };
        const onMessage = (event: MessageEvent): void => {
            const source = event.source as ServiceWorker | null;
            if (
                source &&
                requested.has(source) &&
                event.data?.type === "APP_VERSION_READY" &&
                event.data.version === version
            ) {
                confirmed.add(source);
                advance();
            }
        };
        // Check for this deployment before contacting a waiting worker. The script may still
        // be downloading and registration.installing can still be empty at this point.
        void registration
            .update()
            .catch(() => undefined)
            .then(() => {
                checked = true;
                advance();
            });
        // Read actual control and activation even if standalone Safari misses controllerchange.
        const poll = win.setInterval(advance, 250);
        const deadline = win.setTimeout(() => finish("failed"), 30000);
        workers.addEventListener("message", onMessage);
        signal.addEventListener("abort", abort);
        advance();
    });
}
