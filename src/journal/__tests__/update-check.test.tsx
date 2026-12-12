/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * The update prompt: a window left open learns that a newer build is deployed by reading
 * index.html's main bundle name, on focus and on being shown, and
 * never while hidden.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { reloadAppVersion } from "../app-worker";
import { entryVersion } from "../shell-sw";

jest.mock("../app-worker", () => ({
    ...jest.requireActual("../app-worker"),
    reloadAppVersion: jest.fn(async () => "reloading"),
}));
import { UPDATE_CHECK_MIN_GAP_MS, UpdatePrompt } from "../update-check";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = (hash: string): string =>
    `<!doctype html><html><head><script defer="defer" src="/assets/main.${hash}.js"></script></head></html>`;

let host: HTMLDivElement;
let root: Root;
let script: HTMLScriptElement;
let hidden = false;
let deployed = "aaaa1111";
let standalone = false;
const originalPublicPath = process.env.PUBLIC_PATH;
const update = jest.fn(async () => undefined);
const registration = {
    scope: "http://localhost/",
    update,
    installing: null as object | null,
    waiting: null as object | null,
};
const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    text: async () => page(deployed),
}));

beforeAll(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(navigator, "standalone", { configurable: true, get: () => standalone });
    Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: { getRegistration: async () => registration },
    });
});

beforeEach(() => {
    jest.useFakeTimers();
    hidden = false;
    deployed = "aaaa1111";
    standalone = false;
    process.env.PUBLIC_PATH = "/";
    registration.scope = "http://localhost/";
    update.mockClear();
    registration.installing = null;
    registration.waiting = null;
    jest.mocked(reloadAppVersion).mockClear();
    fetchMock.mockClear();
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    script = document.createElement("script");
    script.src = "/assets/main.aaaa1111.js";
    document.head.append(script);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
    script.remove();
    jest.useRealTimers();
    if (originalPublicPath === undefined) delete process.env.PUBLIC_PATH;
    else process.env.PUBLIC_PATH = originalPublicPath;
    window.history.replaceState(null, "", "/");
});

/** Let a check's fetch and its reads settle. */
async function settle(): Promise<void> {
    await act(async () => {
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
}

async function focusWindow(): Promise<void> {
    act(() => {
        window.dispatchEvent(new Event("focus"));
    });
    await settle();
}

function setHidden(next: boolean): void {
    hidden = next;
    act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
    });
}

describe("the entry version", () => {
    it("identifies the main JS and CSS in HTML and in the shell list", () => {
        expect(entryVersion(page("0123abcd"))).toBe("0123abcd:");
        expect(entryVersion('<script src="/assets/vendor.0123abcd.js">')).toBeUndefined();
        expect(entryVersion("assets/main.aaaa0000.css\nassets/main.0123abcd.js")).toBe("0123abcd:aaaa0000");
    });
});

describe("the update prompt", () => {
    it("checks on first focus, coalesces resume bursts, and checks each return to visibility", async () => {
        act(() => root.render(<UpdatePrompt />));
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toMatch(/\/index\.html\?build-check=\d+-\d+$/);
        expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
        expect(host.textContent).toBe("");
        expect(update).not.toHaveBeenCalled();
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        setHidden(true);
        setHidden(false);
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        // Even if the visibility probe already settled, pageshow and focus belong to the same burst.
        act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        act(() => jest.advanceTimersByTime(UPDATE_CHECK_MIN_GAP_MS));
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(fetchMock.mock.calls[2][0]).not.toBe(fetchMock.mock.calls[0][0]);
        act(() => jest.advanceTimersByTime(UPDATE_CHECK_MIN_GAP_MS * 2));
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(3); // no polling
    });

    it("shows a Reload banner once a newer build is deployed", async () => {
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        act(() => jest.advanceTimersByTime(UPDATE_CHECK_MIN_GAP_MS));
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const banner = host.querySelector(".mj_UpdateBanner");
        expect(banner?.textContent).toContain("New version available");
        expect(banner?.querySelector("[role=status]")?.textContent).toBe("New version available");
        expect(banner?.querySelector("button")?.textContent).toBe("Reload");
        expect(update).toHaveBeenCalledTimes(1);
        expect(reloadAppVersion).not.toHaveBeenCalled();
        await act(async () => banner!.querySelector("button")!.click());
        expect(reloadAppVersion).toHaveBeenCalledTimes(1);
    });

    it("offers Reload when only the entry stylesheet changes", async () => {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = "/assets/main.aaaa0000.css";
        document.head.append(style);
        try {
            act(() => root.render(<UpdatePrompt />));
            fetchMock.mockResolvedValueOnce({
                ok: true,
                text: async () =>
                    page(deployed).replace(
                        "</head>",
                        '<link rel="stylesheet" href="/assets/main.bbbb0000.css"></head>',
                    ),
            });
            await focusWindow();
            expect(host.textContent).toContain("New version available");
            expect(update).toHaveBeenCalledTimes(1);
        } finally {
            style.remove();
        }
    });

    it("cancels a queued reload when Later dismisses the banner", async () => {
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        const [reload, later] = host.querySelectorAll("button");
        act(() => {
            reload.click();
            reload.click();
        });
        await act(async () => later.click());
        expect(host.textContent).toBe("");
        expect(reloadAppVersion).toHaveBeenCalledTimes(1);
        expect(reloadAppVersion).toHaveBeenCalledWith(
            window,
            expect.any(String),
            expect.objectContaining({ aborted: true }),
        );
    });

    it("shows reload progress and offers a retry after failure", async () => {
        let finish!: (result: "failed") => void;
        jest.mocked(reloadAppVersion).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        const [reload, later] = host.querySelectorAll("button");
        act(() => reload.click());
        expect(host.querySelector("[role=status]")?.textContent).toBe("Preparing update…");
        expect(reload.disabled).toBe(true);
        expect(later.disabled).toBe(false);
        await act(async () => finish("failed"));
        expect(host.querySelector("[role=status]")?.textContent).toBe("Couldn’t reload. Try again.");
        expect(reload.disabled).toBe(false);

        jest.mocked(reloadAppVersion).mockResolvedValueOnce("cancelled");
        await act(async () => reload.click());
        expect(reloadAppVersion).toHaveBeenCalledTimes(2);
        expect(host.querySelector("[role=status]")?.textContent).toBe("New version available");
    });

    it("probes the configured app root from a nested route, not the route's directory", async () => {
        process.env.PUBLIC_PATH = "/app/";
        registration.scope = "http://localhost/app/";
        window.history.replaceState(null, "", "/app/section/page");
        script.src = "/app/assets/main.aaaa1111.js";
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        expect(fetchMock.mock.calls[0][0]).toMatch(/^http:\/\/localhost\/app\/index\.html\?build-check=/);
        expect(host.textContent).toContain("New version available");
        expect(update).toHaveBeenCalledTimes(1);
    });

    it("ignores a registration outside the app scope", async () => {
        process.env.PUBLIC_PATH = "/app/";
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        expect(host.textContent).toContain("New version available");
        expect(update).not.toHaveBeenCalled();
    });

    it("checks page HTML when the assets are hosted on a CDN", async () => {
        process.env.PUBLIC_PATH = "https://cdn.example/app/";
        script.src = "https://cdn.example/app/assets/main.aaaa1111.js";
        act(() => root.render(<UpdatePrompt />));
        window.history.replaceState(null, "", "/u/team/12?view=thread#reply");
        deployed = "bbbb2222";
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/^http:\/\/localhost\/u\/team\/12\?view=thread&build-check=\d+-\d+$/),
            expect.any(Object),
        );
        expect(host.textContent).toContain("New version available");
        expect(update).not.toHaveBeenCalled();
    });

    it("does not poll while the window is hidden, and checks when it is shown again", async () => {
        act(() => root.render(<UpdatePrompt />));
        setHidden(true);
        act(() => jest.advanceTimersByTime(UPDATE_CHECK_MIN_GAP_MS * 6));
        await settle();
        await focusWindow();
        act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
        expect(fetchMock).not.toHaveBeenCalled();
        deployed = "bbbb2222";
        setHidden(false);
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(host.querySelector(".mj_UpdateBanner")).not.toBeNull();
    });

    it.each([false, true])(
        "checks first pageshow (persisted=%s) and only prompts in an idle installed app",
        async (persisted) => {
            standalone = true;
            act(() => root.render(<UpdatePrompt />));
            deployed = "bbbb2222";
            act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted })));
            await settle();
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(reloadAppVersion).not.toHaveBeenCalled();
            expect(update).toHaveBeenCalledTimes(1);
            expect(host.textContent).toContain("New version available");
            expect(host.textContent).toContain("Later");
        },
    );

    it("checks immediately after pagehide even within the focus gap", async () => {
        act(() => root.render(<UpdatePrompt />));
        await focusWindow();
        act(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
        deployed = "bbbb2222";
        act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(host.textContent).toContain("New version available");
        expect(reloadAppVersion).not.toHaveBeenCalled();
    });

    it("cancels a pre-suspension request and starts a fresh check on becoming visible", async () => {
        act(() => root.render(<UpdatePrompt />));
        let finish!: (value: { ok: boolean; text: () => Promise<string> }) => void;
        fetchMock.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        await focusWindow();
        const signal = fetchMock.mock.calls[0][1]!.signal;
        setHidden(true);
        expect(signal?.aborted).toBe(true);
        deployed = "bbbb2222";
        setHidden(false);
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(host.textContent).toContain("New version available");
        finish({ ok: true, text: async () => page("aaaa1111") });
        await settle();
        expect(host.textContent).toContain("New version available");
    });

    it("times out a hung probe after 15 seconds and accepts a subsequent check", async () => {
        act(() => root.render(<UpdatePrompt />));
        let finish!: (value: { ok: boolean; text: () => Promise<string> }) => void;
        fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
        await focusWindow();
        const signal = fetchMock.mock.calls[0][1]!.signal;
        act(() => jest.advanceTimersByTime(14999));
        expect(signal?.aborted).toBe(false);
        act(() => jest.advanceTimersByTime(1));
        expect(signal?.aborted).toBe(true);
        deployed = "bbbb2222";
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(host.textContent).toContain("New version available");
        finish({ ok: true, text: async () => page("cccc3333") });
        await settle();
        expect(update).toHaveBeenCalledTimes(1);
        expect(reloadAppVersion).not.toHaveBeenCalled();
    });

    it("requests a worker once per target hash, including while installing, waiting and after Later", async () => {
        standalone = true;
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        expect(host.textContent).toContain("New version available");
        expect(update).toHaveBeenCalledTimes(1);
        const resume = async (): Promise<void> => {
            setHidden(true);
            setHidden(false);
            await settle();
        };
        registration.installing = {};
        await resume();
        expect(update).toHaveBeenCalledTimes(1);
        registration.installing = null;
        registration.waiting = {};
        await resume();
        expect(update).toHaveBeenCalledTimes(1);
        act(() => host.querySelectorAll("button")[1].click());
        await resume();
        expect(host.textContent).toBe("");
        expect(update).toHaveBeenCalledTimes(1);

        // The waiting worker may be for B, but a new target C still needs one update.
        deployed = "cccc3333";
        await resume();
        expect(host.textContent).toContain("New version available");
        expect(update).toHaveBeenCalledTimes(2);
        await resume();
        expect(fetchMock).toHaveBeenCalledTimes(6);
        expect(update).toHaveBeenCalledTimes(2);
        expect(reloadAppVersion).not.toHaveBeenCalled();
    });

    it("still prompts if worker update fails, without retrying or reloading automatically", async () => {
        update.mockRejectedValueOnce(new Error("offline"));
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        expect(host.textContent).toContain("New version available");
        setHidden(true);
        setHidden(false);
        await settle();
        expect(update).toHaveBeenCalledTimes(1);
        expect(reloadAppVersion).not.toHaveBeenCalled();
    });

    it("clears the banner when the running build is deployed again", async () => {
        act(() => root.render(<UpdatePrompt />));
        deployed = "bbbb2222";
        await focusWindow();
        expect(host.textContent).toContain("New version available");
        setHidden(true);
        deployed = "aaaa1111";
        setHidden(false);
        await settle();
        expect(host.textContent).toBe("");
    });

    it("ignores failed probes and pages without a build, then checks again", async () => {
        act(() => root.render(<UpdatePrompt />));
        fetchMock.mockRejectedValueOnce(new Error("offline"));
        await focusWindow();
        expect(host.textContent).toBe("");
        setHidden(true);
        fetchMock.mockResolvedValueOnce({ ok: false, text: async () => page("bbbb2222") });
        setHidden(false);
        await settle();
        expect(host.textContent).toBe("");
        setHidden(true);
        fetchMock.mockResolvedValueOnce({ ok: true, text: async () => "Unavailable" });
        setHidden(false);
        await settle();
        expect(host.textContent).toBe("");
        setHidden(true);
        deployed = "bbbb2222";
        setHidden(false);
        await settle();
        expect(host.textContent).toContain("New version available");
    });

    it("cancels its probe and unregisters resume listeners on unmount", async () => {
        act(() => root.render(<UpdatePrompt />));
        fetchMock.mockImplementationOnce(() => new Promise(() => undefined));
        await focusWindow();
        const signal = fetchMock.mock.calls[0][1]!.signal;
        act(() => root.render(null));
        expect(signal?.aborted).toBe(true);
        await focusWindow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does nothing where the running bundle is unknown (a dev server, a test page)", async () => {
        script.remove();
        act(() => root.render(<UpdatePrompt />));
        act(() => jest.advanceTimersByTime(UPDATE_CHECK_MIN_GAP_MS * 2));
        await focusWindow();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
