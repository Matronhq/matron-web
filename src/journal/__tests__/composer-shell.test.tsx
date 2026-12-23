/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TextEncoder as NodeTextEncoder } from "node:util";

import { favoriteStore, MatronJournalClient, pinnedStore, unreadStore } from "../client";
import { MatronApp } from "../components";
import type { ClientState, Conversation, Session } from "../types";

jest.mock("../../../res/matron-logo-simple.svg", () => "matron-logo.svg");

const SESSION: Session = {
    serverUrl: "https://journal.example",
    token: "t",
    deviceId: 1,
    userId: 2,
    username: "alice",
};
const CONVERSATION: Conversation = {
    id: "c1",
    title: "One",
    session_state: "running",
    last_seq: 1,
    unread_count: 0,
    snippet: "",
    created_at: 1,
    read_up_to_seq: 1,
};

function signedInClient(): MatronJournalClient {
    const client = new MatronJournalClient();
    (client as unknown as { state: ClientState }).state = {
        ...client.getSnapshot(),
        phase: "signed-in",
        session: SESSION,
        conversations: [CONVERSATION],
        selectedConversationId: "c1",
        events: [],
        pendingMessages: [],
        connection: "online",
        archivedIds: new Set(),
        pinnedIds: pinnedStore.read(SESSION).ids,
        favoriteIds: favoriteStore.read(SESSION).ids,
        unreadOverrideIds: unreadStore.read(SESSION).ids,
    };
    return client;
}

function type(textarea: HTMLTextAreaElement, value: string): void {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("composer shell (Mac layout)", () => {
    let root: Root;
    let container: HTMLDivElement;
    const originalMatchMedia = window.matchMedia;
    const androidChrome = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36";
    let pointerQuery: EventTarget & { matches: boolean };

    function pointers(...queries: string[]): void {
        const matches = queries.includes("(pointer: coarse)") && !queries.includes("(any-pointer: fine)");
        if (pointerQuery.matches === matches) return;
        pointerQuery.matches = matches;
        pointerQuery.dispatchEvent(new Event("change"));
    }

    beforeAll(() => {
        (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        Object.defineProperty(globalThis, "TextEncoder", { value: NodeTextEncoder, configurable: true });
    });

    beforeEach(() => {
        localStorage.clear();
        pointerQuery = Object.assign(new EventTarget(), { matches: false });
        window.matchMedia = ((query: string) =>
            query === "(pointer: coarse) and (not (any-pointer: fine))"
                ? pointerQuery
                : { matches: false }) as typeof window.matchMedia;
        container = document.createElement("div");
        document.body.append(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
        window.matchMedia = originalMatchMedia;
        jest.restoreAllMocks();
    });

    async function render(client: MatronJournalClient): Promise<void> {
        await act(async () => root.render(<MatronApp client={client} />));
    }

    const textarea = (): HTMLTextAreaElement => container.querySelector<HTMLTextAreaElement>("textarea")!;
    const sendButton = (): HTMLButtonElement | null =>
        container.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');

    async function keydown(key: string, options: KeyboardEventInit = {}): Promise<KeyboardEvent> {
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
        await act(async () => textarea().dispatchEvent(event));
        return event;
    }

    it("has no hint row and uses the Mac placeholder", async () => {
        await render(signedInClient());
        expect(container.querySelector(".mj_ComposerHint")).toBeNull();
        expect(textarea().placeholder).toBe("Message…");
        // The instructions stay for assistive tech as a visually hidden description.
        const hint = document.getElementById(textarea().getAttribute("aria-describedby")!);
        expect(hint?.classList.contains("mj_ScreenReaderOnly")).toBe(true);
        expect(hint?.textContent).toContain("/ commands · shift+enter for newline");
    });

    it("keeps the send glyph disabled until there is text to send", async () => {
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        expect(sendButton()!.disabled).toBe(true);
        expect(sendButton()!.dataset.empty).toBe("true");
        await act(async () => sendButton()!.click());
        expect(send).not.toHaveBeenCalled();
        await act(async () => type(textarea(), "hi"));
        expect(sendButton()!.disabled).toBe(false);
        expect(sendButton()!.dataset.empty).toBe("false");
        expect(sendButton()!.classList.contains("mj_ComposerSend")).toBe(true);
        await act(async () => type(textarea(), "   "));
        expect(sendButton()!.disabled).toBe(true);
    });

    it("keeps attach and mic outside the field, as siblings of it", async () => {
        await render(signedInClient());
        const row = container.querySelector(".mj_ComposerRow")!;
        const children = [...row.children];
        const field = container.querySelector(".mj_ComposerField")!;
        const attach = container.querySelector('button[aria-label="Attach a file"]')!;
        const mic = container.querySelector('button[aria-label="Record voice message"]')!;
        expect(children.indexOf(attach)).toBeGreaterThanOrEqual(0);
        expect(children.indexOf(attach)).toBeLessThan(children.indexOf(field));
        expect(children.indexOf(mic)).toBeGreaterThan(children.indexOf(field));
        expect(field.contains(attach)).toBe(false);
        expect(field.contains(mic)).toBe(false);
    });

    it("returns focus to the textarea after sending with the button", async () => {
        const client = signedInClient();
        jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "hi"));
        sendButton()!.focus();
        await act(async () => {
            sendButton()!.click();
        });
        expect(sendButton()!.disabled).toBe(true);
        expect(document.activeElement).toBe(textarea());
    });

    it("sends on Enter with text and does nothing on Enter when empty", async () => {
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        const enter = () =>
            textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        await act(async () => {
            enter();
        });
        expect(send).not.toHaveBeenCalled();
        await act(async () => type(textarea(), "ship it"));
        await act(async () => {
            enter();
        });
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][0]).toBe("ship it");
    });

    it("leaves Return to the touch keyboard and sends the multiline draft with the button", async () => {
        pointers("(pointer: coarse)");
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "first line"));

        expect((await keydown("Enter")).defaultPrevented).toBe(false);
        expect(send).not.toHaveBeenCalled();
        expect(textarea().value).toBe("first line");
        expect(textarea().getAttribute("enterkeyhint")).toBe("enter");
        const hint = document.getElementById(textarea().getAttribute("aria-describedby")!);
        expect(hint?.textContent).toContain("return for newline");

        // JSDOM doesn't insert the newline itself; simulate the resulting input event.
        await act(async () => type(textarea(), "first line\nsecond line"));
        await act(async () => sendButton()!.click());
        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith("first line\nsecond line", CONVERSATION.id);
    });

    it("selects a highlighted slash command on touch Return without sending", async () => {
        pointers("(pointer: coarse)");
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "/st"));
        const row = container.querySelector<HTMLElement>('[role="option"]')!;
        await act(async () => row.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
        expect(row.getAttribute("aria-selected")).toBe("true");

        expect((await keydown("Enter")).defaultPrevented).toBe(true);
        expect(textarea().value).toBe("/start ");
        expect(send).not.toHaveBeenCalled();
    });

    it("keeps the slash list open on touch Return when no row is highlighted", async () => {
        pointers("(pointer: coarse)");
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "/st"));
        expect(textarea().getAttribute("aria-expanded")).toBe("true");
        expect(textarea().hasAttribute("aria-activedescendant")).toBe(false);

        expect((await keydown("Enter")).defaultPrevented).toBe(true);
        expect(textarea().value).toBe("/st");
        expect(send).not.toHaveBeenCalled();
    });

    it("keeps Enter to send on a touch device with a fine pointer", async () => {
        pointers("(pointer: coarse)", "(any-pointer: fine)");
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "hello"));

        expect((await keydown("Enter")).defaultPrevented).toBe(true);
        expect(send).toHaveBeenCalledWith("hello", CONVERSATION.id);
        expect(textarea().getAttribute("enterkeyhint")).toBe("send");
    });

    it("leaves on-screen Return alone after using a hardware keyboard", async () => {
        pointers("(pointer: coarse)");
        jest.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPad) AppleWebKit/605.1.15");
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "first draft"));
        await keydown("ArrowLeft", { code: "ArrowLeft" });
        expect((await keydown("Enter", { code: "Enter", metaKey: true })).defaultPrevented).toBe(true);
        expect(send).toHaveBeenCalledWith("first draft", CONVERSATION.id);
        send.mockClear();

        // WebKit can give on-screen Return the same code after the keyboard is detached.
        await act(async () => type(textarea(), "second draft"));
        expect((await keydown("Enter", { code: "Enter" })).defaultPrevented).toBe(false);
        expect(send).not.toHaveBeenCalled();
        expect(textarea().value).toBe("second draft");
    });

    it("sends on hardware Enter after plain typing on a keyboard-only tablet", async () => {
        pointers("(pointer: coarse)");
        jest.spyOn(navigator, "userAgent", "get").mockReturnValue(androidChrome);
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await keydown("h", { code: "KeyH" });
        await keydown("i", { code: "KeyI" });
        await act(async () => type(textarea(), "hi"));

        expect((await keydown("Enter", { code: "Enter" })).defaultPrevented).toBe(true);
        expect(send).toHaveBeenCalledWith("hi", CONVERSATION.id);
    });

    it("updates both newline hints when a tablet mouse disconnects or reconnects", async () => {
        pointers("(pointer: coarse)", "(any-pointer: fine)");
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "draft"));
        const hint = document.getElementById(textarea().getAttribute("aria-describedby")!);
        expect(textarea().getAttribute("enterkeyhint")).toBe("send");
        expect(hint?.textContent).toContain("shift+enter for newline");

        await act(async () => pointers("(pointer: coarse)"));
        expect(textarea().getAttribute("enterkeyhint")).toBe("enter");
        expect(hint?.textContent).toContain("return for newline");
        expect((await keydown("Enter")).defaultPrevented).toBe(false);
        expect(send).not.toHaveBeenCalled();

        await act(async () => pointers("(pointer: coarse)", "(any-pointer: fine)"));
        expect(textarea().getAttribute("enterkeyhint")).toBe("send");
        expect(hint?.textContent).toContain("shift+enter for newline");
        expect((await keydown("Enter")).defaultPrevented).toBe(true);
        expect(send).toHaveBeenCalledWith("draft", CONVERSATION.id);
    });

    it("keeps on-screen Return, Shift+Enter and IME handling with hardware input", async () => {
        pointers("(pointer: coarse)");
        jest.spyOn(navigator, "userAgent", "get").mockReturnValue(androidChrome);
        const client = signedInClient();
        const send = jest.spyOn(client, "sendMessage").mockResolvedValue(true);
        await render(client);
        await act(async () => type(textarea(), "hello"));

        await keydown("ArrowLeft", { code: "ArrowLeft" });
        expect(textarea().getAttribute("enterkeyhint")).toBe("enter");
        expect((await keydown("Enter")).defaultPrevented).toBe(false);
        expect((await keydown("Enter", { code: "Enter", isComposing: true })).defaultPrevented).toBe(false);
        expect((await keydown("Enter", { code: "Enter", shiftKey: true })).defaultPrevented).toBe(false);
        expect(send).not.toHaveBeenCalled();
        expect((await keydown("Enter", { code: "NumpadEnter" })).defaultPrevented).toBe(true);
        expect(send).toHaveBeenCalledWith("hello", CONVERSATION.id);
    });
});
