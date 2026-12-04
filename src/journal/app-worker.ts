/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { pushScope } from "./web-push";

interface AppWorkerEnvironment {
    serviceWorker?: { register(url: string, options: { scope: string }): Promise<unknown> };
    publicPath: string;
    production: boolean;
    /** The page runs as the installed app (display-mode: standalone), not in a browser tab. */
    standalone: boolean;
    pageUrl: string;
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
