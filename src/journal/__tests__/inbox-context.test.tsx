/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { JournalApi, JournalApiError } from "../api";
import { MatronJournalClient } from "../client";
import { projectsNeedsYou } from "../needs-you";
import type { ClientState, Grant, InboxPeople, JournalEvent, ServerFrame } from "../types";
import { inboxContext, UNCLASSIFIED } from "../tracker/inbox-context";
import { validContext } from "../tracker/list-validation";
import { ItemsInbox } from "../tracker/ItemsInbox";
import { trackerItem, trackerMission, trackerProject } from "./tracker-fixtures";

const sam = { id: "sam", address: "sam", peer_user: "sam", display_name: "Sam", state: "active" } as const;
const ines = {
    id: "ines",
    address: "ines@example.com",
    peer_user: "ines",
    display_name: "Ines",
    state: "active",
} as const;
const grant: Grant = {
    id: "share-sam",
    direction: "out",
    subject_kind: "mission",
    subject_id: "mission",
    contact_id: "sam",
    level: "read",
    state: "active",
};
const metadata: InboxPeople = {
    contacts: [sam, ines],
    grants: [
        grant,
        {
            id: "incoming",
            direction: "in",
            subject_kind: "mission",
            level: "owner",
            state: "pending",
            owner: { name: "Ines", address: ines.address },
            subject_id: null,
        },
    ],
    rooms: [{ id: "room-link", room_id: "room", person: ines.address }],
    sessionShares: [{ id: "session-link", contact_id: "sam", contact: sam.address }],
};
const missions = [trackerMission({ id: "mission", project_id: "studio" })];
const projects = [trackerProject({ id: "studio", title: "North Studio", num: 1 })];
const snapshot = { ...metadata, missions, projects };
const model = inboxContext(metadata, missions, projects);

describe("For you context classification", () => {
    it("joins an active outgoing mission share and the mission's project, with overlapping people", () => {
        const it = trackerItem({ mission_id: "mission", origin_convo_id: "room" });
        expect([...model.classify(it)]).toEqual([
            ["person:sam", "Shared with Sam"],
            ["person:ines@example.com", "Room with Ines"],
            ["space:studio", "North Studio"],
        ]);
    });
    it("matches an explicit contributor, but not a guess from a title", () => {
        expect(model.classify(trackerItem({ contributor: { name: "sam", via: "agent" } })).get("person:sam")).toBe(
            "Contributed by Sam",
        );
        expect([...model.classify(trackerItem({ title: "Ask Sam" })).keys()]).toEqual([UNCLASSIFIED]);
    });
    it.each([
        ["contact/sam", "sam"],
        ["share/share-sam", "sam"],
        ["handover/incoming", "ines@example.com"],
        ["room/room-link", "ines@example.com"],
        ["session/session-link", "sam"],
    ])("resolves a %s consent link", (path, contact) => {
        expect(
            model.classify(trackerItem({ links: [{ url: `matron://consent/${path}` }] })).get(`person:${contact}`),
        ).toMatch(/^Request involving /);
    });
    it.each([
        { state: "revoked" },
        { state: "pending" },
        { level: "owner" },
        { direction: "in" },
        { subject_kind: "project" },
        { revoked_at: 1 },
    ] as Partial<Grant>[])("does not treat a non-live mission collaboration as a share: %o", (over) => {
        const ctx = inboxContext({ ...metadata, grants: [{ ...grant, ...over }] }, missions, projects);
        expect([...ctx.classify(trackerItem({ mission_id: "mission" })).keys()]).toEqual(["space:studio"]);
    });
    it("uses room peer identity without a contact and never substitutes a remote namesake", () => {
        const room = { id: "new", room_id: "twin", person: "sam" };
        const remote = { ...sam, id: "remote", address: "sam@example.com" };
        for (const contacts of [[], [remote]]) {
            const ctx = inboxContext({ ...metadata, contacts, rooms: [room] }, [], []);
            expect(ctx.classify(trackerItem({ origin_convo_id: "twin" })).get("person:sam")).toBeTruthy();
            expect(
                ctx.classify(trackerItem({ links: [{ url: "matron://consent/room/new" }] })).get("person:sam"),
            ).toBeTruthy();
        }
    });
    it("skips malformed item links instead of failing the classification", () => {
        const item = trackerItem({
            id: "bad-links",
            num: 9,
            links: [null, {}, { url: 7 }, { url: "matron://consent/contact/sam" }],
        } as never);
        expect([...model.classify(item).keys()]).toEqual(["person:sam"]);
        expect([...model.classify(trackerItem({ id: "x", num: 10, links: "nope" } as never)).keys()]).toEqual([
            UNCLASSIFIED,
        ]);
    });

    it("keeps the room person key when an exact contact becomes available", () => {
        const rooms = [{ id: "new", room_id: "twin", person: "sam" }];
        const before = inboxContext({ ...metadata, contacts: [], rooms }, [], []);
        const after = inboxContext({ ...metadata, contacts: [{ ...sam, id: "contact-id" }], rooms }, [], []);
        expect(before.people).toEqual([{ key: "person:sam", name: "sam" }]);
        expect(after.people).toEqual([{ key: "person:sam", name: "Sam" }]);
    });
    it("does not attribute local contributors or owners to a remote namesake", () => {
        const ctx = inboxContext(
            {
                ...metadata,
                contacts: [{ ...sam, address: "sam@example.com" }],
                rooms: [],
                grants: [{ ...grant, direction: "in", owner: { name: "sam" } }],
            },
            [],
            [],
        );
        expect(
            ctx
                .classify(trackerItem({ contributor: { name: "sam@example.com", via: "user" } }))
                .get("person:sam@example.com"),
        ).toBe("Contributed by Sam");
        expect([...ctx.classify(trackerItem({ contributor: { name: "sam", via: "user" } })).keys()]).toEqual([
            UNCLASSIFIED,
        ]);
        expect([...ctx.classify(trackerItem({ links: [{ url: "matron://consent/share/share-sam" }] })).keys()]).toEqual(
            [UNCLASSIFIED],
        );
    });
    it("does not guess when contributor display names are ambiguous", () => {
        const ctx = inboxContext({ ...metadata, contacts: [sam, { ...ines, display_name: "Sam" }] }, [], []);
        expect([...ctx.classify(trackerItem({ contributor: { name: "Sam", via: "user" } })).keys()]).toEqual([
            UNCLASSIFIED,
        ]);
    });
});

describe("For you context display", () => {
    let client: MatronJournalClient;
    let root: Root;
    let container: HTMLDivElement;
    let unsubscribe: (() => void) | undefined;
    const items = [
        trackerItem({ id: "one", num: 1, mission_id: "mission", title: "Pick a colour" }),
        trackerItem({ id: "two", num: 2, title: "Review a draft" }),
        trackerItem({
            id: "three",
            num: 3,
            kind: "task",
            awaiting: "agent",
            labels: ["spare-allowance"],
            mission_id: "mission",
        }),
    ];
    const done = {
        loaded: true,
        items: [trackerItem({ id: "four", num: 4, state: "closed", mission_id: "mission" })],
        nextCursor: "next",
        loading: false,
    };

    beforeEach(async () => {
        (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        client = new MatronJournalClient();
        jest.spyOn(client, "loadInboxDone").mockResolvedValue(undefined);
        container = document.createElement("div");
        document.body.append(container);
        root = createRoot(container);
        await render({
            inboxPeople: snapshot,
            missions,
            projects,
            session: {
                serverUrl: "https://journal.example",
                userId: 1,
                deviceId: 1,
                token: "sample",
                username: "alice",
            },
        });
    });
    afterEach(async () => {
        unsubscribe?.();
        unsubscribe = undefined;
        await act(async () => root.unmount());
        jest.useRealTimers();
        container.remove();
        localStorage.clear();
    });
    async function render(update: Partial<ClientState>): Promise<void> {
        (client as unknown as { state: ClientState }).state = { ...client.getSnapshot(), ...update };
        await act(async () =>
            root.render(
                <ItemsInbox
                    client={client}
                    items={client.getSnapshot().inboxItems ?? items}
                    done={done}
                    onOpenItem={jest.fn()}
                />,
            ),
        );
    }
    function watchClient(): void {
        unsubscribe = client.subscribe(() =>
            root.render(
                <ItemsInbox
                    client={client}
                    items={client.getSnapshot().inboxItems ?? items}
                    done={client.getSnapshot().inboxDone}
                    onOpenItem={jest.fn()}
                />,
            ),
        );
    }
    function mockApi() {
        const api = {
            contacts: jest.fn().mockResolvedValue(metadata.contacts),
            grants: jest.fn().mockResolvedValue(metadata.grants),
            personRooms: jest.fn().mockResolvedValue(metadata.rooms),
            sessionShares: jest.fn().mockResolvedValue(metadata.sessionShares),
            projects: jest.fn().mockResolvedValue({ projects }),
            missions: jest.fn().mockResolvedValue({ missions }),
            items: jest.fn().mockResolvedValue({ items, next_cursor: null }),
        };
        (client as unknown as { api: typeof api }).api = api;
        return api;
    }
    function marker(type: string, payload: Record<string, unknown>): void {
        (client as unknown as { handleTrackerMarker(event: JournalEvent): void }).handleTrackerMarker({
            kind: "journal",
            type,
            payload,
            convo_id: "twin",
            seq: 1,
            ts: 1,
            sender: "journal",
        });
    }
    async function peopleChanged(): Promise<void> {
        await (client as unknown as { handleFrame(frame: ServerFrame): Promise<void> }).handleFrame({
            kind: "people",
            event: "changed",
        });
    }
    const icon = (): HTMLButtonElement => container.querySelector(".mj_InboxContext_button")!;
    const choices = (): HTMLButtonElement[] => [
        ...document.querySelectorAll<HTMLButtonElement>(".mj_InboxContext_choice"),
    ];
    const counts = (): string[] => [...container.querySelectorAll(".mj_TrackerTabCount")].map((el) => el.textContent!);
    const rows = (): number => container.querySelectorAll(".mj_TrackerItemRow").length;
    async function select(name: string): Promise<void> {
        await act(async () => icon().click());
        const button = choices().find((el) => el.querySelector(".mj_InboxContext_name")?.textContent === name)!;
        expect(button).toBeDefined();
        await act(async () => button.click());
    }
    it("filters all tab counts and the title, preserves the source rows and displays the reason", async () => {
        expect(counts()).toEqual(["2", "3", "1+", "1"]);
        expect(rows()).toBe(2);
        await act(async () => icon().click());
        expect(choices().map((el) => el.querySelector(".mj_InboxContext_count")?.textContent)).toEqual([
            "2",
            "0",
            "1",
            "1",
            "1",
        ]);
        await act(async () =>
            choices()
                .find((el) => el.textContent?.includes("Sam"))!
                .click(),
        );
        expect(counts()).toEqual(["1", "2", "1+", "1"]);
        expect(container.querySelector(".mj_TrackerInboxTitle")?.textContent).toBe("For you 1");
        expect(container.querySelector(".mj_TrackerContextReason")?.textContent).toBe("Shared with Sam");
        expect(rows()).toBe(1);
        expect(items).toHaveLength(3);
        expect(icon().classList.contains("mj_InboxContext_button_active")).toBe(true);
        expect(document.activeElement).toBe(icon());
        await select("All");
        expect(rows()).toBe(2);
    });
    it("keeps the preference on a remount, scoped to the signed-in user", async () => {
        await select("Sam");
        await act(async () => root.unmount());
        root = createRoot(container);
        await render({});
        expect(rows()).toBe(1);
        await act(async () => root.unmount());
        root = createRoot(container);
        await render({ session: { ...client.getSnapshot().session!, userId: 2 } });
        expect(rows()).toBe(2);
    });
    it("filters by space and Unclassified independently of people", async () => {
        await select("North Studio");
        expect(rows()).toBe(1);
        expect(container.querySelector(".mj_TrackerContextReason")?.textContent).toBe("North Studio");
        await select("Unclassified");
        expect(rows()).toBe(1);
        expect(container.querySelector(".mj_TrackerItemRow_title")?.textContent).toContain("Review a draft");
    });
    it("returns focus to the icon on Escape", async () => {
        await act(async () => icon().click());
        expect(document.activeElement?.getAttribute("aria-label")).toBe("Close filter");
        await act(async () =>
            document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
        );
        expect(document.querySelector(".mj_InboxContext_dialog")).toBeNull();
        expect(document.activeElement).toBe(icon());
    });
    it.each([{ inboxPeople: null }])("fails open even after a selection: %o", async (update) => {
        await select("Sam");
        expect(rows()).toBe(1);
        await render(update);
        expect(rows()).toBe(2);
        expect(counts()).toEqual(["2", "3", "1+", "1"]);
        await act(async () => icon().click());
        expect(choices()).toHaveLength(1);
        expect(choices()[0].textContent).toContain("All");
    });
    it("recovers focus when a live update removes the focused choice", async () => {
        await act(async () => icon().click());
        choices()
            .find((el) => el.textContent?.includes("Sam"))!
            .focus();
        await render({ inboxPeople: null });
        expect(document.querySelector(".mj_InboxContext_dialog")!.contains(document.activeElement)).toBe(true);
        (document.activeElement as HTMLElement).blur();
        await act(async () =>
            document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
        );
        expect(document.querySelector(".mj_InboxContext_dialog")).toBeNull();
        expect(document.activeElement).toBe(icon());
    });
    it("distinguishes duplicate person and project names", async () => {
        await render({
            inboxPeople: {
                ...snapshot,
                contacts: [sam, { ...ines, display_name: "Sam" }],
                projects: [...projects, trackerProject({ id: "other", title: "North Studio", num: 2 })],
            },
        });
        await act(async () => icon().click());
        expect(
            choices()
                .filter((el) => el.textContent?.includes("Sam"))
                .map((el) => el.getAttribute("aria-label")),
        ).toEqual(
            expect.arrayContaining([expect.stringContaining("sam"), expect.stringContaining("ines@example.com")]),
        );
        expect(
            choices()
                .filter((el) => el.textContent?.includes("North Studio"))
                .map((el) => el.getAttribute("aria-label")),
        ).toEqual(expect.arrayContaining([expect.stringContaining("#1"), expect.stringContaining("#2")]));
    });
    it.each(["contacts", "grants", "rooms", "sessionShares", "missions", "projects"])(
        "fails open for a null %s row",
        async (list) => {
            await select("Sam");
            await render({ inboxPeople: { ...snapshot, [list]: [null] } } as Partial<ClientState>);
            expect(rows()).toBe(2);
            await act(async () => icon().click());
            expect(choices()).toHaveLength(1);
        },
    );
    it.each(["missions", "projects"] as const)("fails open for duplicate %s IDs", async (list) => {
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" } });
        watchClient();
        await select("North Studio");
        if (list === "missions") {
            api.missions.mockResolvedValue({ missions: [...missions, { ...missions[0], project_id: "other" }] });
        } else {
            api.projects.mockResolvedValue({ projects: [...projects, { ...projects[0], title: "Other" }] });
        }
        await act(async () => client.loadInboxContext());
        expect(client.getSnapshot().inboxPeople).toBeNull();
        expect(client.getSnapshot()[list]).toEqual(snapshot[list]);
        expect(rows()).toBe(2);
        expect(localStorage.getItem("matron.inbox-context.https://journal.example.1")).toBe("space:studio");
    });

    it("resets a removed contact or project to All", async () => {
        await select("Sam");
        await render({ inboxPeople: { ...snapshot, contacts: [ines] } });
        expect(rows()).toBe(2);
        await render({ inboxPeople: snapshot });
        expect(rows()).toBe(2);
        await select("North Studio");
        await render({ inboxPeople: { ...snapshot, projects: [] } });
        expect(rows()).toBe(2);
    });
    it.each(["local request", "guest twin"])("refreshes room metadata in a mounted inbox: %s", async (scenario) => {
        jest.useFakeTimers();
        const api = mockApi();
        const guest = scenario === "guest twin";
        const newItem = trackerItem({
            id: "new",
            num: 5,
            title: "New room question",
            ...(guest ? { origin_convo_id: "twin" } : { links: [{ url: "matron://consent/room/new" }] }),
        });
        const firstRooms = guest ? [...metadata.rooms, { id: "new", room_id: null, person: "sam" }] : metadata.rooms;
        api.personRooms.mockResolvedValue(firstRooms);
        await render({
            trackerView: { open: true, view: "inbox" },
            inboxItems: guest ? [...items, newItem] : items,
            inboxPeople: { ...snapshot, rooms: firstRooms },
        });
        watchClient();
        await select("Sam");
        expect(rows()).toBe(1);
        api.personRooms.mockResolvedValue([...metadata.rooms, { id: "new", room_id: "twin", person: "sam" }]);
        api.items.mockResolvedValue({ items: [...items, newItem], next_cursor: null });
        await act(async () => {
            if (guest) marker("convo_meta", { person: { name: "sam" } });
            else marker("item", { consent: "room", num: 5 });
            jest.advanceTimersByTime(250);
        });
        expect(api.personRooms).toHaveBeenCalledTimes(1);
        expect(rows()).toBe(2);
        expect(container.textContent).toContain("New room question");
    });
    it("keeps a healthy selection, counts and focused chooser choice through unrelated item traffic", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxDone: done, inboxItems: items });
        watchClient();
        await select("Sam");
        await act(async () => icon().click());
        const samChoice = choices().find((el) => el.textContent?.includes("Sam"))!;
        samChoice.focus();
        for (const action of ["commented", "updated", "closed"]) {
            await act(async () => marker("item", { num: 2, action }));
            expect(rows()).toBe(1);
            expect(counts()).toEqual(["1", "2", "1+", "1"]);
            expect(document.activeElement).toBe(samChoice);
            expect(client.getSnapshot().inboxPeople).toBe(snapshot);
            await act(async () => jest.advanceTimersByTime(250));
            expect(rows()).toBe(1);
            expect(document.activeElement).toBe(samChoice);
        }
        expect(api.items).toHaveBeenCalledTimes(3);
        expect(api.missions).toHaveBeenCalledTimes(3); // normal rail/rollup refresh
        expect(api.projects).toHaveBeenCalledTimes(3);
        for (const source of [api.contacts, api.grants, api.personRooms, api.sessionShares])
            expect(source).not.toHaveBeenCalled();
    });

    it("publishes a slow successful batch despite sustained unrelated item markers", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxItems: items });
        watchClient();
        await select("Sam");
        let finish!: (rooms: typeof metadata.rooms) => void;
        api.personRooms.mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            }),
        );
        await act(async () => {
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        expect(rows()).toBe(2); // the people signal genuinely dirtied the prior snapshot
        for (let i = 0; i < 5; i++) {
            await act(async () => {
                marker("item", { num: 2, action: "commented" });
                jest.advanceTimersByTime(250);
            });
        }
        await act(async () => finish(metadata.rooms));
        expect(client.getSnapshot().inboxPeople).toEqual(snapshot);
        expect(rows()).toBe(1);
        await act(async () => {
            marker("item", { num: 2, action: "updated" });
            jest.advanceTimersByTime(250);
        });
        expect(rows()).toBe(1);
        expect(api.items).toHaveBeenCalledTimes(6);
        expect(api.personRooms).toHaveBeenCalledTimes(1);
        expect(api.contacts).toHaveBeenCalledTimes(1);
    });

    it("distinguishes relationship markers from ordinary mission and conversation activity", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" } });
        watchClient();
        await select("Sam");
        for (const [type, payload] of [
            ["mission", { action: "updated", status_changed: true }],
            ["mission", { action: "closed" }],
            ["convo_meta", { title: "A new title" }],
        ] as const) {
            await act(async () => {
                marker(type, payload);
                jest.advanceTimersByTime(250);
            });
            expect(rows()).toBe(1);
        }
        expect(api.contacts).not.toHaveBeenCalled();
        for (const [type, payload] of [
            ["item", { consent: "share", num: 2 }],
            ["mission", { action: "updated", project_changed: true }],
            ["mission", { action: "updated", share_changed: true }],
            ["mission", { action: "created" }],
            ["convo_meta", { participants: [] }],
        ] as const) {
            await act(async () => marker(type, payload));
            expect(rows()).toBe(2);
            await act(async () => jest.advanceTimersByTime(250));
            expect(rows()).toBe(1);
        }
        expect(api.contacts).toHaveBeenCalledTimes(5);
        expect(api.missions).toHaveBeenCalledTimes(7);
        expect(api.projects).toHaveBeenCalledTimes(7);
        // An intervening regular read must not satisfy a later marker's pending count refresh.
        await act(async () => {
            marker("item", { num: 2, action: "commented" });
            await peopleChanged();
            await client.loadMissions();
            await client.loadProjects();
            marker("item", { num: 2, action: "updated" });
            jest.advanceTimersByTime(250);
        });
        expect(rows()).toBe(1);
        expect(api.missions).toHaveBeenCalledTimes(9);
        expect(api.projects).toHaveBeenCalledTimes(9);
    });

    it("does not fetch context for All until the chooser opens", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxPeople: null });
        watchClient();
        await act(async () => {
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        expect(api.contacts).not.toHaveBeenCalled();
        await act(async () => client.loadMissions());
        await act(async () => client.loadProjects());
        await act(async () => icon().click());
        expect(api.missions).toHaveBeenCalledTimes(1);
        expect(api.projects).toHaveBeenCalledTimes(1);
        expect(api.contacts).toHaveBeenCalledTimes(1);
        expect(choices().some((el) => el.textContent?.includes("Sam"))).toBe(true);
    });

    it.each(["missions", "projects", "projects 404"] as const)(
        "retries %s after a failed regular refresh instead of reusing old rows",
        async (source) => {
            const api = mockApi();
            await render({ trackerView: { open: true, view: "inbox" }, inboxPeople: null });
            watchClient();
            await act(async () => {
                await client.loadMissions();
                await client.loadProjects();
            });
            const list = source === "missions" ? "missions" : "projects";
            if (source === "projects 404") {
                api.projects.mockRejectedValue(new JournalApiError("not found", 404));
            } else {
                api[list].mockResolvedValue({ [list]: [null] });
            }
            await act(async () => {
                if (list === "missions") await client.loadMissions();
                else await client.loadProjects();
            });
            expect(client.getSnapshot()[list]).toEqual(snapshot[list]);
            await act(async () => icon().click());
            expect(api[list]).toHaveBeenCalledTimes(3);
            expect(client.getSnapshot().inboxPeople).toBeNull();
            expect(choices()).toHaveLength(1);
            await act(async () => icon().click());
            api[list].mockResolvedValue({ [list]: snapshot[list] });
            await act(async () => icon().click());
            expect(api[list]).toHaveBeenCalledTimes(4);
            expect(client.getSnapshot().inboxPeople).toEqual(snapshot);
            expect(choices().some((el) => el.textContent?.includes("North Studio"))).toBe(true);
        },
    );

    it.each(["success", "failure"])(
        "keeps the inbox spinner and banner independent of a context mission %s",
        async (result) => {
            const api = mockApi();
            await render({ trackerView: { open: true, view: "inbox" }, inboxPeople: null });
            watchClient();
            let finish!: (value: { items: typeof items; next_cursor: null }) => void;
            api.items.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
            if (result === "failure") api.missions.mockRejectedValue(new Error("missions unavailable"));
            let inbox!: Promise<void>;
            await act(async () => {
                inbox = client.loadInbox();
            });
            expect(client.getSnapshot().trackerLoading).toBe(true);
            await act(async () => icon().click());
            expect(client.getSnapshot().trackerLoading).toBe(true);
            expect(client.getSnapshot().trackerError).toBeUndefined();
            expect(client.getSnapshot().missionsError).toBe(result === "failure" ? "missions unavailable" : undefined);
            if (result === "failure") {
                expect(client.getSnapshot().inboxPeople).toBeNull();
                expect(choices()).toHaveLength(1);
            }
            await act(async () => {
                finish({ items, next_cursor: null });
                await inbox;
            });
            expect(client.getSnapshot().trackerLoading).toBe(false);
            expect(client.getSnapshot().trackerError).toBeUndefined();
            expect(rows()).toBe(2);
        },
    );

    it("refreshes the Projects rail even when a people read fails before the regular rollup", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxItems: items });
        watchClient();
        await select("Sam");
        const railCount = () => projectsNeedsYou(client.getSnapshot().inboxItems, client.getSnapshot().missions);
        expect(railCount()).toBe(1);
        const closedMissions = [{ ...missions[0], state: "closed" as const, closed_over_open_items: 1 }];
        const refreshedProjects = [{ ...projects[0], needs_you: 0 }];
        let finishMissions!: (value: { missions: typeof missions }) => void;
        let finishProjects!: (value: { projects: typeof projects }) => void;
        api.missions.mockReturnValueOnce(new Promise((resolve) => (finishMissions = resolve)));
        api.projects.mockReturnValueOnce(new Promise((resolve) => (finishProjects = resolve)));
        api.contacts.mockRejectedValueOnce(new Error("offline"));
        await act(async () => {
            marker("mission", { num: missions[0].num, action: "closed" });
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        expect(api.contacts).toHaveBeenCalledTimes(1);
        expect(api.missions).toHaveBeenCalledTimes(1);
        expect(api.projects).toHaveBeenCalledTimes(1);
        expect(client.getSnapshot().inboxPeople).toBeNull();
        expect(rows()).toBe(2);
        expect(railCount()).toBe(1);
        await act(async () => {
            finishMissions({ missions: closedMissions });
            finishProjects({ projects: refreshedProjects });
        });
        await act(async () => jest.advanceTimersByTime(1000));
        expect(railCount()).toBe(0);
        expect(client.getSnapshot().missions).toEqual(closedMissions);
        expect(client.getSnapshot().projects).toEqual(refreshedProjects);
        expect(client.getSnapshot().missionsError).toBeUndefined();
        expect(client.getSnapshot().projectsError).toBeUndefined();
        expect(client.getSnapshot().inboxPeople).toBeNull();
        expect(api.missions).toHaveBeenCalledTimes(1);
        expect(api.projects).toHaveBeenCalledTimes(1);
    });

    it("refreshes missions for the Projects rail on an All-idle inbox reconnect", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxItems: items });
        watchClient();
        const railCount = () => projectsNeedsYou(client.getSnapshot().inboxItems, client.getSnapshot().missions);
        expect(railCount()).toBe(1);
        expect(document.querySelector(".mj_InboxContext_dialog")).toBeNull();
        api.missions.mockResolvedValue({
            missions: [{ ...missions[0], state: "closed", closed_over_open_items: 1 }],
        });
        Object.assign(client, {
            database: {
                outbox: jest.fn().mockResolvedValue([]),
                conversations: jest.fn().mockResolvedValue([]),
                cursor: jest.fn().mockResolvedValue(undefined),
            },
            connection: { send: jest.fn() },
        });
        await act(async () => (client as unknown as { handleReady(): Promise<void> }).handleReady());
        await act(async () => jest.advanceTimersByTime(1000));
        expect(api.items).toHaveBeenCalledTimes(1);
        expect(railCount()).toBe(0);
        expect(api.missions).toHaveBeenCalledTimes(1);
        expect(api.projects).not.toHaveBeenCalled();
        for (const source of [api.contacts, api.grants, api.personRooms, api.sessionShares])
            expect(source).not.toHaveBeenCalled();
    });

    it("shares the reconnect missions read even when people metadata fails first", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxItems: items });
        watchClient();
        await select("Sam");
        const railCount = () => projectsNeedsYou(client.getSnapshot().inboxItems, client.getSnapshot().missions);
        expect(railCount()).toBe(1);
        const closedMissions = [{ ...missions[0], state: "closed" as const, closed_over_open_items: 1 }];
        let finish!: (value: { missions: typeof missions }) => void;
        api.missions.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
        api.contacts.mockRejectedValueOnce(new Error("offline"));
        Object.assign(client, {
            database: {
                outbox: jest.fn().mockResolvedValue([]),
                conversations: jest.fn().mockResolvedValue([]),
                cursor: jest.fn().mockResolvedValue(undefined),
            },
            connection: { send: jest.fn() },
        });
        await act(async () => (client as unknown as { handleReady(): Promise<void> }).handleReady());
        await act(async () => jest.advanceTimersByTime(250));
        expect(api.contacts).toHaveBeenCalledTimes(1);
        expect(api.missions).toHaveBeenCalledTimes(1);
        expect(client.getSnapshot().inboxPeople).toBeNull();
        expect(rows()).toBe(2);
        await act(async () => finish({ missions: closedMissions }));
        expect(railCount()).toBe(0);
        expect(client.getSnapshot().missions).toEqual(closedMissions);
        expect(client.getSnapshot().inboxPeople).toBeNull();
    });
    it.each([
        ["reuses a pending reconnect missions read in the trailing context refresh", false],
        ["starts a fresh context read after a later people marker invalidates the reconnect read", true],
    ] as const)("%s", async (_, invalidated) => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxItems: items });
        watchClient();
        await select("Sam");
        const railCount = () => projectsNeedsYou(client.getSnapshot().inboxItems, client.getSnapshot().missions);
        expect(railCount()).toBe(1);
        const closedMissions = [{ ...missions[0], state: "closed" as const, closed_over_open_items: 1 }];
        let finishRooms!: (value: typeof metadata.rooms) => void;
        let finishReconnect!: (value: { missions: typeof missions }) => void;
        api.personRooms.mockReturnValueOnce(new Promise((resolve) => (finishRooms = resolve)));
        api.missions
            .mockResolvedValueOnce({ missions })
            .mockReturnValueOnce(new Promise((resolve) => (finishReconnect = resolve)))
            .mockReturnValue(new Promise(() => {}));
        await act(async () => {
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        expect(api.personRooms).toHaveBeenCalledTimes(1);
        expect(api.missions).toHaveBeenCalledTimes(1);
        Object.assign(client, {
            database: {
                outbox: jest.fn().mockResolvedValue([]),
                conversations: jest.fn().mockResolvedValue([]),
                cursor: jest.fn().mockResolvedValue(undefined),
            },
            connection: { send: jest.fn() },
        });
        await act(async () => (client as unknown as { handleReady(): Promise<void> }).handleReady());
        expect(api.missions).toHaveBeenCalledTimes(2);
        expect(api.personRooms).toHaveBeenCalledTimes(1);
        if (invalidated) await act(async () => peopleChanged());
        await act(async () => finishRooms(metadata.rooms));
        expect(client.getSnapshot().inboxPeople).toBeNull();
        expect(rows()).toBe(2);
        await act(async () => jest.advanceTimersByTime(250));
        expect(api.personRooms).toHaveBeenCalledTimes(2);
        await act(async () => finishReconnect({ missions: closedMissions }));
        expect(railCount()).toBe(0);
        expect(client.getSnapshot().missions).toEqual(closedMissions);
        if (invalidated) {
            expect(api.missions).toHaveBeenCalledTimes(3);
            expect(client.getSnapshot().inboxPeople).toBeNull();
            expect(rows()).toBe(2);
        } else {
            expect(api.missions).toHaveBeenCalledTimes(2);
            expect(client.getSnapshot().inboxPeople?.missions).toEqual(closedMissions);
            expect(rows()).toBe(1);
            expect(client.getSnapshot().missionsError).toBeUndefined();
        }
        await act(async () => jest.advanceTimersByTime(10000));
        expect(railCount()).toBe(0);
    });

    it.each(["missions", "projects"] as const)(
        "publishes a successful %s read while a newer one is pending",
        async (list) => {
            const api = mockApi();
            await render({ trackerView: { open: true, view: "inbox" }, inboxPeople: null });
            watchClient();
            const refresh = () => (list === "missions" ? client.loadMissions() : client.loadProjects());
            const fresh = [{ ...snapshot[list][0], title: "Refreshed" }];
            let finish!: (value: unknown) => void;
            let fail!: (error: Error) => void;
            api[list]
                .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
                .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
            let older!: ReturnType<typeof refresh>;
            let newer!: ReturnType<typeof refresh>;
            await act(async () => {
                older = refresh();
                newer = refresh();
            });
            await act(async () => {
                finish({ [list]: fresh });
                await older;
            });
            expect(client.getSnapshot()[list]).toEqual(fresh);
            await act(async () => {
                fail(new Error("offline"));
                await newer;
            });
            expect(client.getSnapshot()[list]).toEqual(fresh);
            expect(client.getSnapshot()[`${list}Error`]).toBe("offline");
            // A failed latest read must still force a fresh chooser fetch.
            await act(async () => icon().click());
            expect(api[list]).toHaveBeenCalledTimes(3);
        },
    );

    it.each(["missions", "projects"] as const)(
        "publishes a successful %s read after a newer one fails",
        async (list) => {
            const api = mockApi();
            await render({ trackerView: { open: true, view: "inbox" } });
            watchClient();
            const refresh = () => (list === "missions" ? client.loadMissions() : client.loadProjects());
            const fresh = [{ ...snapshot[list][0], title: "Refreshed" }];
            let finish!: (value: unknown) => void;
            api[list]
                .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
                .mockRejectedValueOnce(new Error("offline"));
            let older!: ReturnType<typeof refresh>;
            await act(async () => {
                older = refresh();
                await refresh();
            });
            expect(client.getSnapshot()[`${list}Error`]).toBe("offline");
            await act(async () => {
                finish({ [list]: fresh });
                await older;
            });
            expect(client.getSnapshot()[list]).toEqual(fresh);
            expect(client.getSnapshot()[`${list}Error`]).toBeUndefined();
        },
    );

    it.each(["missions", "projects"] as const)(
        "keeps the newest published %s result when an earlier read finishes last",
        async (list) => {
            const api = mockApi();
            await render({ trackerView: { open: true, view: "inbox" } });
            watchClient();
            const refresh = () => (list === "missions" ? client.loadMissions() : client.loadProjects());
            const fresh = [{ ...snapshot[list][0], title: "Refreshed" }];
            let finish!: (value: unknown) => void;
            api[list]
                .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
                .mockResolvedValueOnce({ [list]: fresh });
            let older!: ReturnType<typeof refresh>;
            await act(async () => {
                older = refresh();
                await refresh();
            });
            await act(async () => {
                finish({ [list]: snapshot[list] });
                await older;
            });
            expect(client.getSnapshot()[list]).toEqual(fresh);
        },
    );

    it("uses All during a delayed refresh, coalesces markers, times out and recovers the stored choice", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" } });
        watchClient();
        await select("Sam");
        api.personRooms.mockReturnValue(new Promise(() => {}));
        await act(async () => {
            await peopleChanged();
            await peopleChanged();
        });
        expect(rows()).toBe(2);
        expect(localStorage.getItem("matron.inbox-context.https://journal.example.1")).toBe("person:sam");
        await act(async () => jest.advanceTimersByTime(250));
        expect(api.personRooms).toHaveBeenCalledTimes(1);
        expect(rows()).toBe(2);
        await act(async () => {
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        expect(api.personRooms).toHaveBeenCalledTimes(1);
        const signal = api.personRooms.mock.calls[0][0] as AbortSignal;
        await act(async () => jest.advanceTimersByTime(10000));
        expect(signal.aborted).toBe(true);
        expect(rows()).toBe(2);
        api.personRooms.mockResolvedValue(metadata.rooms);
        await act(async () => {
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        expect(rows()).toBe(1);
    });
    it("keeps Done counts unknown during the first request and after failure, then displays a loaded zero", async () => {
        const api = mockApi();
        jest.mocked(client.loadInboxDone).mockRestore();
        watchClient();
        let fail!: (err: Error) => void;
        api.items.mockReturnValueOnce(
            new Promise((_, reject) => {
                fail = reject;
            }),
        );
        await act(async () => container.querySelectorAll<HTMLButtonElement>('[role="tab"]')[2].click());
        expect(counts()[2]).toBe("—");
        await act(async () => icon().click());
        expect(choices().every((el) => el.querySelector(".mj_InboxContext_count")?.textContent === "—")).toBe(true);
        await act(async () => fail(new Error("offline")));
        expect(counts()[2]).toBe("—");
        expect(choices().every((el) => el.querySelector(".mj_InboxContext_count")?.textContent === "—")).toBe(true);
        api.items.mockResolvedValue({ items: [], next_cursor: null });
        await act(async () => client.loadInboxDone());
        expect(counts()[2]).toBe("0");
        expect(choices().every((el) => el.querySelector(".mj_InboxContext_count")?.textContent === "0")).toBe(true);
    });
    it("keeps a usable selection during a non-invalidating refresh", async () => {
        const api = mockApi();
        watchClient();
        await select("Sam");
        let finish!: (rooms: typeof metadata.rooms) => void;
        api.personRooms.mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            }),
        );
        let loading!: Promise<void>;
        await act(async () => {
            loading = client.loadInboxContext();
        });
        expect(rows()).toBe(1);
        await act(async () => {
            finish(metadata.rooms);
            await loading;
        });
        expect(rows()).toBe(1);
    });

    it("fails open after a successful HTTP response containing a null room row", async () => {
        const api = mockApi();
        const real = new JournalApi("https://journal.example", "sample");
        const prior = globalThis.fetch;
        globalThis.fetch = jest.fn().mockResolvedValue({
            status: 200,
            headers: new Headers(),
            arrayBuffer: async () => new TextEncoder().encode('{"person_rooms":[null]}').buffer,
        });
        try {
            api.personRooms.mockImplementation((signal) => real.personRooms(signal));
            watchClient();
            await select("Sam");
            await act(async () => client.loadInboxContext());
            expect(globalThis.fetch).toHaveBeenCalledTimes(1);
            expect(client.getSnapshot().inboxPeople).toBeNull();
            expect(localStorage.getItem("matron.inbox-context.https://journal.example.1")).toBe("person:sam");
            expect(rows()).toBe(2);
            await act(async () => icon().click());
            expect(choices()).toHaveLength(1);
        } finally {
            globalThis.fetch = prior;
        }
    });
    it("retries a malformed batch when the All chooser reopens and caches a valid empty batch", async () => {
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxPeople: null });
        watchClient();
        api.personRooms.mockResolvedValueOnce([null]);
        await act(async () => icon().click());
        expect(client.getSnapshot().inboxPeople).toBeNull();
        expect(choices()).toHaveLength(1);
        await act(async () => icon().click());
        api.contacts.mockResolvedValue([]);
        api.grants.mockResolvedValue([]);
        api.personRooms.mockResolvedValue([]);
        api.sessionShares.mockResolvedValue([]);
        // Empty lists remain valid; make the next regular lists empty too before retrying.
        api.missions.mockResolvedValue({ missions: [] });
        api.projects.mockResolvedValue({ projects: [] });
        await act(async () => {
            await client.loadMissions();
            await client.loadProjects();
            icon().click();
        });
        expect(client.getSnapshot().inboxPeople).toEqual({
            contacts: [],
            grants: [],
            rooms: [],
            sessionShares: [],
            missions: [],
            projects: [],
        });
        expect(api.personRooms).toHaveBeenCalledTimes(2);
        await act(async () => icon().click());
        await act(async () => icon().click());
        expect(api.personRooms).toHaveBeenCalledTimes(2);
    });

    it("keeps a successful reconnect missions read for the trailing batch", async () => {
        jest.useFakeTimers();
        const api = mockApi();
        await render({ trackerView: { open: true, view: "inbox" }, inboxItems: items });
        watchClient();
        await select("Sam");
        const closedMissions = [{ ...missions[0], state: "closed" as const, closed_over_open_items: 1 }];
        let finishRooms!: (value: typeof metadata.rooms) => void;
        api.personRooms.mockReturnValueOnce(new Promise((resolve) => (finishRooms = resolve)));
        api.missions
            .mockResolvedValueOnce({ missions })
            .mockResolvedValueOnce({ missions: closedMissions })
            .mockReturnValue(new Promise(() => {}));
        await act(async () => {
            await peopleChanged();
            jest.advanceTimersByTime(250);
        });
        Object.assign(client, {
            database: {
                outbox: jest.fn().mockResolvedValue([]),
                conversations: jest.fn().mockResolvedValue([]),
                cursor: jest.fn().mockResolvedValue(undefined),
            },
            connection: { send: jest.fn() },
        });
        await act(async () => (client as unknown as { handleReady(): Promise<void> }).handleReady());
        expect(api.missions).toHaveBeenCalledTimes(2);
        await act(async () => finishRooms(metadata.rooms));
        await act(async () => jest.advanceTimersByTime(250));
        expect(api.missions).toHaveBeenCalledTimes(2);
        expect(client.getSnapshot().inboxPeople?.missions).toEqual(closedMissions);
    });

    it("retries unavailable context when the chooser opens with a saved choice", async () => {
        const api = mockApi();
        watchClient();
        await select("Sam");
        await render({ inboxPeople: null });
        if (document.querySelector(".mj_InboxContext_dialog")) await act(async () => icon().click());
        api.contacts.mockClear();
        await act(async () => icon().click());
        expect(api.contacts).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem("matron.inbox-context.https://journal.example.1")).toBe("person:sam");
    });

    it("keeps Done pagination available if no loaded row matches", async () => {
        await select("Ines");
        await act(async () =>
            [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
                .find((el) => el.textContent?.startsWith("Done "))!
                .click(),
        );
        expect(rows()).toBe(0);
        expect(container.querySelector(".mj_TrackerShowMore")).not.toBeNull();
    });
});

describe("For you metadata loading", () => {
    it("retains the shared valid mission and project lists on malformed rows", async () => {
        const client = new MatronJournalClient();
        const api = {
            missions: jest.fn().mockResolvedValue({ missions }),
            projects: jest.fn().mockResolvedValue({ projects }),
        };
        Object.assign(client, { api });
        await client.loadMissions();
        await client.loadProjects();
        api.missions.mockResolvedValue({ missions: [null] });
        api.projects.mockResolvedValue({ projects: [{ ...projects[0], missions: null }] });
        await client.loadMissions();
        await client.loadProjects();
        expect(client.getSnapshot().missions).toEqual(missions);
        expect(client.getSnapshot().projects).toEqual(projects);
        expect(client.getSnapshot().missionsError).toBeTruthy();
        expect(client.getSnapshot().projectsError).toBeTruthy();
    });

    it("bounds shared list loading even when a context request ignores abort", async () => {
        jest.useFakeTimers();
        try {
            const client = new MatronJournalClient();
            const api = {
                contacts: jest.fn().mockResolvedValue(metadata.contacts),
                grants: jest.fn().mockResolvedValue(metadata.grants),
                personRooms: jest.fn().mockResolvedValue(metadata.rooms),
                sessionShares: jest.fn().mockResolvedValue(metadata.sessionShares),
                missions: jest.fn().mockReturnValue(new Promise(() => {})),
                projects: jest.fn().mockReturnValue(new Promise(() => {})),
            };
            Object.assign(client, { api });
            const loading = client.loadInboxContext();
            expect(client.getSnapshot().trackerLoading).toBeUndefined();
            await jest.advanceTimersByTimeAsync(10000);
            await loading;
            expect(client.getSnapshot().inboxPeople).toBeNull();
            expect(client.getSnapshot().trackerLoading).toBeUndefined();
            expect(client.getSnapshot().missionsError).toBeTruthy();
            expect(client.getSnapshot().projectsError).toBeTruthy();
        } finally {
            jest.useRealTimers();
        }
    });

    it("fetches each batch once, and any failure invalidates all people metadata", async () => {
        const client = new MatronJournalClient();
        const api = {
            contacts: jest.fn().mockResolvedValue(metadata.contacts),
            grants: jest.fn().mockResolvedValue(metadata.grants),
            personRooms: jest.fn().mockResolvedValue(metadata.rooms),
            sessionShares: jest.fn().mockResolvedValue(metadata.sessionShares),
            projects: jest.fn().mockResolvedValue({ projects }),
            missions: jest.fn().mockResolvedValue({ missions }),
        };
        (client as unknown as { api: typeof api }).api = api;
        await client.loadInboxContext();
        expect(client.getSnapshot().inboxPeople).toEqual(snapshot);
        for (const mock of Object.values(api)) expect(mock).toHaveBeenCalledTimes(1);
        api.personRooms.mockRejectedValue(new Error("offline"));
        await client.loadInboxContext();
        expect(client.getSnapshot().inboxPeople).toBeNull();
        api.projects.mockRejectedValue(new Error("offline"));
        await client.loadProjects();
        expect(client.getSnapshot().projectsError).toBe("offline");
    });
});

describe("For you metadata ambiguity and freshness", () => {
    it.each(["contacts", "grants", "rooms", "sessionShares"] as const)("rejects duplicate %s ids", (key) => {
        expect(validContext(snapshot)).toBe(true);
        const rows = snapshot[key] as { id: string }[];
        expect(validContext({ ...snapshot, [key]: [...rows, { ...rows[0] }] })).toBe(false);
    });

    it("keeps distinct ids valid when people share a display name", () => {
        const twin = { ...ines, id: "ines2", address: "ines2@example.com" };
        expect(validContext({ ...snapshot, contacts: [sam, ines, twin] })).toBe(true);
    });

    it.each(["missions", "projects"] as const)(
        "does not let an older %s success restore reuse after a newer failure",
        async (list) => {
            const client = new MatronJournalClient();
            const api = {
                contacts: jest.fn().mockResolvedValue(metadata.contacts),
                grants: jest.fn().mockResolvedValue(metadata.grants),
                personRooms: jest.fn().mockResolvedValue(metadata.rooms),
                sessionShares: jest.fn().mockResolvedValue(metadata.sessionShares),
                missions: jest.fn().mockResolvedValue({ missions }),
                projects: jest.fn().mockResolvedValue({ projects }),
            };
            Object.assign(client, { api });
            const load = () =>
                list === "missions"
                    ? client.loadMissions(AbortSignal.timeout(10000))
                    : client.loadProjects(AbortSignal.timeout(10000));
            let finish!: (value: unknown) => void;
            api[list].mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
            api[list].mockRejectedValueOnce(new Error("offline"));
            const older = load();
            await load();
            finish(list === "missions" ? { missions } : { projects });
            await older;
            api[list].mockClear();
            await client.loadInboxContext(true);
            expect(api[list]).toHaveBeenCalledTimes(1);
        },
    );

    it("lets a foreground missions retry clear loading after a context read supersedes it", async () => {
        const client = new MatronJournalClient();
        let finish!: (value: unknown) => void;
        const api = {
            missions: jest
                .fn()
                .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
                .mockResolvedValue({ missions }),
        };
        Object.assign(client, { api });
        const foreground = client.loadMissions();
        expect(client.getSnapshot().trackerLoading).toBe(true);
        await client.loadMissions(AbortSignal.timeout(10000));
        finish({ missions });
        await foreground;
        expect(client.getSnapshot().trackerLoading).toBe(false);
    });
});
