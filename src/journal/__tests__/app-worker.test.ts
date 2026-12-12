/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { BEFORE_UPDATE_RELOAD, reloadAppVersion, type ReloadResult } from "../app-worker";

const oldVersion = "0123abcd:";
const newVersion = "1234abcd:";

function worker(state: ServiceWorkerState, version: string) {
    return Object.assign(new EventTarget(), { state, version, postMessage: jest.fn() });
}

function page() {
    const previous = worker("activated", oldVersion);
    const waiting = worker("installed", newVersion);
    const registration = {
        scope: "https://example.com/",
        active: previous,
        waiting: waiting as ReturnType<typeof worker> | null,
        installing: null as ReturnType<typeof worker> | null,
        update: jest.fn(async () => undefined),
    };
    const workers = Object.assign(new EventTarget(), {
        controller: previous as ReturnType<typeof worker> | null,
        getRegistration: jest.fn(async () => registration),
    });
    const reload = jest.fn();
    const caches = { delete: jest.fn(async () => true) };
    const confirm = jest.fn(() => false);
    const win = Object.assign(new EventTarget(), {
        navigator: { serviceWorker: workers, standalone: true },
        location: { href: "https://example.com/", reload },
        caches,
        confirm,
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        setInterval: window.setInterval.bind(window),
        clearInterval: window.clearInterval.bind(window),
    });
    const acknowledge = (target: ReturnType<typeof worker>): void => {
        workers.dispatchEvent(
            Object.assign(new Event("message"), {
                source: target,
                data: { type: "APP_VERSION_READY", version: target.version },
            }),
        );
    };
    const activate = (next = waiting): void => {
        if (registration.waiting === next) registration.waiting = null;
        registration.active = next;
        next.state = "activated";
        workers.controller = next;
    };
    const start = (signal = new AbortController().signal, version = newVersion): Promise<ReloadResult> =>
        reloadAppVersion(win as unknown as Window, version, signal);
    return { win, registration, workers, waiting, confirm, acknowledge, activate, reload, caches, start };
}

const poll = async (): Promise<void> => jest.advanceTimersByTimeAsync(250);

describe("reloadAppVersion", () => {
    const originalPublicPath = process.env.PUBLIC_PATH;
    beforeEach(() => {
        jest.useFakeTimers();
        process.env.PUBLIC_PATH = "/";
    });
    afterEach(() => {
        jest.useRealTimers();
        if (originalPublicPath === undefined) delete process.env.PUBLIC_PATH;
        else process.env.PUBLIC_PATH = originalPublicPath;
    });

    it("reloads a browser tab with no controller immediately", async () => {
        const { start, workers, reload } = page();
        workers.controller = null;
        await start();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(workers.getRegistration).not.toHaveBeenCalled();
    });

    it("checks for drafts at navigation time and respects a declined reload", async () => {
        const { win, start, waiting, confirm, acknowledge, activate, reload } = page();
        const done = start();
        await poll();
        acknowledge(waiting);
        // The user started editing while the worker was preparing.
        win.addEventListener(BEFORE_UPDATE_RELOAD, (event) => event.preventDefault());
        activate();
        await poll();
        await expect(done).resolves.toBe("cancelled");
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(reload).not.toHaveBeenCalled();
        confirm.mockReturnValueOnce(true);
        const retry = start();
        await poll();
        acknowledge(waiting);
        await retry;
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("reloads exactly once after the matching worker activates and controls the page", async () => {
        const { start, workers, waiting, reload, acknowledge, activate, registration } = page();
        const done = start();
        await poll();
        expect(waiting.postMessage).toHaveBeenCalledTimes(1);
        expect(waiting.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_VERSION", version: newVersion });
        expect(registration.update).toHaveBeenCalledTimes(1);
        acknowledge(waiting);
        workers.controller = waiting;
        waiting.state = "activating";
        await poll();
        expect(reload).not.toHaveBeenCalled();
        activate();
        await poll();
        await done;
        await jest.advanceTimersByTimeAsync(30000);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("waits for an in-flight install even if it is slow", async () => {
        const { start, registration, waiting, acknowledge, activate, reload } = page();
        registration.waiting = null;
        registration.installing = waiting;
        waiting.state = "installing";
        const done = start();
        await jest.advanceTimersByTimeAsync(4000);
        expect(reload).not.toHaveBeenCalled();
        expect(waiting.postMessage).not.toHaveBeenCalled();
        registration.installing = null;
        registration.waiting = waiting;
        waiting.state = "installed";
        await poll();
        expect(waiting.postMessage).toHaveBeenCalledTimes(1);
        acknowledge(waiting);
        activate();
        await poll();
        await done;
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("accepts the matching controller when a newer worker is waiting", async () => {
        const { start, registration, waiting, acknowledge, activate, reload } = page();
        activate();
        const newer = worker("installed", "cccc3333:");
        registration.waiting = newer;
        const done = start();
        await poll();
        expect(waiting.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_VERSION", version: newVersion });
        expect(newer.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_VERSION", version: newVersion });
        acknowledge(newer);
        await poll();
        expect(reload).not.toHaveBeenCalled();
        acknowledge(waiting);
        await done;
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("leaves an older waiting worker alone while the requested script downloads", async () => {
        const { start, registration, waiting, acknowledge, activate, reload } = page();
        let finishUpdate!: () => void;
        registration.update.mockImplementationOnce(
            () => new Promise((resolve) => (finishUpdate = () => resolve(undefined))),
        );
        const newest = worker("installed", "cccc3333:");
        const done = start(undefined, newest.version);
        await poll();
        expect(waiting.postMessage).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        registration.waiting = newest;
        finishUpdate();
        await poll();
        expect(newest.postMessage).toHaveBeenCalledWith({ type: "ACTIVATE_VERSION", version: newest.version });
        acknowledge(waiting);
        activate(waiting);
        await poll();
        expect(reload).not.toHaveBeenCalled();
        acknowledge(newest);
        activate(newest);
        await poll();
        await done;
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("cancels navigation when Later aborts before the worker takes control", async () => {
        const { start, waiting, acknowledge, activate, reload } = page();
        const attempt = new AbortController();
        const done = start(attempt.signal);
        await poll();
        acknowledge(waiting);
        attempt.abort();
        await expect(done).resolves.toBe("cancelled");
        activate();
        await jest.advanceTimersByTimeAsync(30000);
        expect(reload).not.toHaveBeenCalled();
    });

    it("keeps the active shell while a standalone update waits to activate", async () => {
        const { start, waiting, acknowledge, activate, reload, caches } = page();
        const done = start();
        await poll();
        acknowledge(waiting);
        await jest.advanceTimersByTimeAsync(4000);
        expect(caches.delete).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        // No controllerchange event is delivered.
        activate();
        await poll();
        await done;
        expect(reload).toHaveBeenCalledTimes(1);
        expect(caches.delete).not.toHaveBeenCalled();
    });

    it("can retry when the version never becomes available", async () => {
        const { start, registration, waiting, acknowledge, activate, reload } = page();
        registration.waiting = null;
        registration.update.mockRejectedValueOnce(new Error("offline"));
        const first = start();
        await jest.advanceTimersByTimeAsync(30000);
        await expect(first).resolves.toBe("failed");
        expect(reload).not.toHaveBeenCalled();
        registration.waiting = waiting;
        const retry = start();
        await poll();
        acknowledge(waiting);
        activate();
        await poll();
        await retry;
        expect(registration.update).toHaveBeenCalledTimes(2);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("ignores a different app's registration", async () => {
        const { start, registration, waiting, reload } = page();
        registration.scope = "https://example.com/other/";
        await start();
        expect(registration.update).not.toHaveBeenCalled();
        expect(waiting.postMessage).not.toHaveBeenCalled();
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
