/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { workerServesPush } from "./shell-sw";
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
    active?: { scriptURL: string } | null;
    pushManager?: { getSubscription(): Promise<unknown> };
    unregister(): Promise<boolean>;
}

/**
 * The page's side of the off switch (OFFLINE_SHELL_OFF=1, see index.tsx): instead of registering
 * sw.js, removes the page's registration, unless web push still uses it (the new sw.js then keeps
 * it as a push-only worker with no caches). Without worker support there is nothing to do.
 */
export async function unregisterAppWorker(
    serviceWorker: { getRegistration(scope: string): Promise<AppWorkerRegistration | undefined> } | undefined,
    publicPath: string,
): Promise<void> {
    const scope = pushScope(publicPath);
    try {
        const registration = scope === null ? undefined : await serviceWorker?.getRegistration(scope);
        if (!registration) return;
        if (registration.active && (await workerServesPush(registration.active.scriptURL, registration))) return;
        await registration.unregister();
    } catch {
        /* The browser refused; the new sw.js removes itself on activate anyway. */
    }
}
