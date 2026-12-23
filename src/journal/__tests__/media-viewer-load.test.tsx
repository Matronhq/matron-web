/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { MatronJournalClient } from "../client";
import { MediaViewer } from "../media-viewer";

// The viewer's chunk: each import fails while mockFailures is above zero (offline), then loads a
// stand-in panel. A failed require is not cached, so the next import runs this factory again.
let mockFailures = Infinity;
const mockLoads = jest.fn();
jest.mock("../media-viewer-panel", () => {
    mockLoads();
    if (mockFailures > 0) {
        mockFailures -= 1;
        throw new Error("Loading chunk media-viewer-panel failed");
    }
    return { MediaViewer: () => <div className="test-panel">viewer</div> };
});

describe("MediaViewer before its chunk has loaded", () => {
    let container: HTMLDivElement;
    let root: Root;
    let outer: jest.Mock;
    let onOuterKey: (event: KeyboardEvent) => void;

    beforeEach(() => {
        mockFailures = Infinity;
        mockLoads.mockClear();
        (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        container = document.createElement("div");
        document.body.append(container);
        root = createRoot(container);
        // A layer underneath (the subagent pane, the app's back-to-parent rung): it defers to a
        // mounted viewer scrim, as the real ones do.
        outer = jest.fn();
        onOuterKey = (event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            if (document.querySelector(".mj_MediaViewer_scrim")) return;
            outer();
        };
        document.addEventListener("keydown", onOuterKey);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        document.removeEventListener("keydown", onOuterKey);
        jest.restoreAllMocks();
    });

    const viewer = (onClose: () => void): React.ReactElement => (
        <MediaViewer
            client={{} as MatronJournalClient}
            items={[]}
            initialMediaId="img-1"
            opener={null}
            onClose={onClose}
        />
    );

    it("shows the scrim while loading, and Escape closes only the viewer", () => {
        const onClose = jest.fn();
        // Synchronous: the chunk's import has not settled yet.
        act(() => root.render(viewer(onClose)));
        const scrim = document.querySelector(".mj_MediaViewer_scrim");
        expect(scrim).not.toBeNull();
        expect(scrim?.getAttribute("aria-busy")).toBe("true");

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
    });

    it("says the viewer could not load, with a Close", async () => {
        const onClose = jest.fn();
        await act(async () => root.render(viewer(onClose)));
        expect(document.querySelector('.mj_MediaViewer_scrim [role="alert"]')?.textContent).toMatch(
            /Couldn't load the viewer/,
        );
        const close = [...document.querySelectorAll<HTMLButtonElement>(".mj_MediaViewer_scrim button")].find(
            (button) => button.textContent === "Close",
        );
        expect(document.activeElement).toBe(close);
        act(() => close?.click());
        expect(onClose).toHaveBeenCalledTimes(1);

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
        expect(onClose).toHaveBeenCalledTimes(2);
        expect(outer).not.toHaveBeenCalled();
    });

    it("fetches the chunk again when the media is opened after a failed load", async () => {
        mockFailures = 1;
        const onClose = jest.fn();
        await act(async () => root.render(viewer(onClose)));
        expect(document.querySelector('.mj_MediaViewer_scrim [role="alert"]')).not.toBeNull();
        expect(mockLoads).toHaveBeenCalledTimes(1);

        // Close unmounts the viewer; tapping the attachment again mounts a new one.
        await act(async () => root.render(<></>));
        await act(async () => root.render(viewer(onClose)));
        expect(mockLoads).toHaveBeenCalledTimes(2);
        expect(document.querySelector(".test-panel")?.textContent).toBe("viewer");
        expect(document.querySelector('[role="alert"]')).toBeNull();
    });
});
