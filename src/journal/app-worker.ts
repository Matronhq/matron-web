/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { workerServesPush } from "./shell-sw";
import { pushScope } from "./web-push";

interface AppWorkerRegistration {
    active?: { scriptURL: string } | null;
    pushManager?: { getSubscription(): Promise<unknown> };
    unregister(): Promise<boolean>;
}

interface AppWorkerEnvironment {
    serviceWorker?: {
        register(url: string, options: { scope: string }): Promise<unknown>;
        getRegistration?(scope: string): Promise<AppWorkerRegistration | undefined>;
    };
    publicPath: string;
    production: boolean;
    /** The page runs as the installed app (display-mode: standalone), not in a browser tab. */
    standalone: boolean;
    pageUrl: string;
    /** The build's off switch for the offline shell (OFFLINE_SHELL_OFF=1). */
    shellOff?: boolean;
}

/**
 * Registers sw.js (the offline app shell and push handlers) once the page has loaded, in the
 * installed app of a production build served from the page's own origin. A browser tab gets no
 * worker from this; turning on web push still registers it there. Browsers offer the install
 * without a worker. It is the same script and scope that web
 * push registers, so the two share one registration. Returns whether it asked to register.
 *
 * With the off switch on it registers nothing and removes the page's registration instead, unless
 * web push still uses it (then the new sw.js keeps it as a push-only worker with no caches).
 */
export function registerAppWorker(environment: AppWorkerEnvironment): boolean {
    const scope = pushScope(environment.publicPath);
    if (environment.shellOff) {
        if (scope !== null) void unregisterAppWorker(environment.serviceWorker, scope);
        return false;
    }
    if (!environment.production || !environment.standalone || !environment.serviceWorker || scope === null)
        return false;
    const scopeUrl = new URL(scope, environment.pageUrl);
    environment.serviceWorker
        .register(new URL("sw.js", scopeUrl).href, { scope })
        .catch(() => undefined /* No worker means no offline shell; the app works as before. */);
    return true;
}

async function unregisterAppWorker(serviceWorker: AppWorkerEnvironment["serviceWorker"], scope: string): Promise<void> {
    try {
        const registration = await serviceWorker?.getRegistration?.(scope);
        if (!registration) return;
        if (registration.active && (await workerServesPush(registration.active.scriptURL, registration))) return;
        await registration.unregister();
    } catch {
        /* Nothing to remove, or the browser refused; the new sw.js removes itself on activate. */
    }
}
