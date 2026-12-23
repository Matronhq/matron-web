/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { contactName, type InboxPeople, type Mission, type Project, type TrackerItem } from "../types";

export const ALL = "all";
export const UNCLASSIFIED = "unclassified";

export interface ContextChoice {
    key: string;
    name: string;
}

export interface InboxContext {
    people: ContextChoice[];
    spaces: ContextChoice[];
    classify(item: TrackerItem): Map<string, string>;
}

export function contextChoice(context: InboxContext | null, key: string): ContextChoice | undefined {
    return context?.people.find((c) => c.key === key) ?? context?.spaces.find((c) => c.key === key);
}

/** Account addresses, not display aliases, identify people across all sources. */
export function inboxContext(metadata: InboxPeople, missions: Mission[], projects: Project[]): InboxContext {
    const byAddress = new Map<string, ContextChoice>();
    const byId = new Map<string, ContextChoice>();
    for (const c of metadata.contacts) {
        if (["removed", "declined", "expired"].includes(c.state)) continue;
        const choice = { key: `person:${c.address}`, name: contactName(c) };
        byAddress.set(c.address, choice);
        byId.set(c.id, choice);
    }
    const peer = (address?: string | null, name?: string): ContextChoice | undefined =>
        byAddress.get(address ?? name ?? "");
    for (const room of metadata.rooms) {
        if (!byAddress.has(room.person))
            byAddress.set(room.person, { key: `person:${room.person}`, name: room.person });
    }
    const distinguish = (choices: ContextChoice[], suffix: (choice: ContextChoice) => string): ContextChoice[] => {
        const names = choices.map((c) => c.name.toLowerCase());
        for (const c of choices) {
            if (names.indexOf(c.name.toLowerCase()) !== names.lastIndexOf(c.name.toLowerCase()))
                c.name += ` (${suffix(c)})`;
        }
        return choices.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    };
    const people = distinguish([...byAddress.values()], (c) => c.key.slice(7));
    const spaces = distinguish(
        projects.map((p) => ({ key: `space:${p.id}`, name: p.title })),
        (c) => "#" + projects.find((p) => `space:${p.id}` === c.key)!.num,
    );
    const links = new Map<string, ContextChoice>();
    const relations = new Map<string, ContextChoice[]>();
    const link = (kind: string, id: string, choice: ContextChoice): void => {
        links.set(`matron://consent/${kind}/${id}`, choice);
    };
    const relate = (key: string, choice: ContextChoice): void => {
        const peers = relations.get(key) ?? [];
        peers.push(choice);
        relations.set(key, peers);
    };
    for (const [id, choice] of byId) link("contact", id, choice);
    for (const g of metadata.grants) {
        const contact =
            g.direction === "out"
                ? g.contact_id
                    ? byId.get(g.contact_id)
                    : peer(g.grantee?.address, g.grantee?.name)
                : peer(g.owner?.address, g.owner?.name);
        if (!contact) continue;
        link("share", g.id, contact);
        link("handover", g.id, contact);
        if (
            g.direction === "out" &&
            g.subject_kind === "mission" &&
            g.subject_id &&
            g.state === "active" &&
            g.revoked_at == null &&
            (g.level === "read" || g.level === "contribute")
        )
            relate("mission:" + g.subject_id, contact);
    }
    for (const room of metadata.rooms) {
        const contact = byAddress.get(room.person)!;
        link("room", room.id, contact);
        if (room.room_id) relate("room:" + room.room_id, contact);
    }
    for (const share of metadata.sessionShares) {
        const contact = byId.get(share.contact_id) ?? peer(share.contact);
        if (contact) link("session", share.id, contact);
    }
    const projectById = new Map(spaces.map((c) => [c.key.slice(6), c]));
    const missionProjects = new Map(missions.map((m) => [m.id, m.project_id]));
    return {
        people,
        spaces,
        classify(item) {
            const reasons = new Map<string, string>();
            const add = (contact: ContextChoice | undefined, prefix: string): void => {
                if (!contact) return;
                const key = contact.key;
                if (!reasons.has(key)) reasons.set(key, `${prefix} ${contact.name}`);
            };
            for (const c of relations.get("mission:" + (item.mission_id ?? "")) ?? []) add(c, "Shared with");
            for (const c of relations.get("room:" + item.origin_convo_id) ?? []) add(c, "Room with");
            if (item.contributor) add(peer(undefined, item.contributor.name), "Contributed by");
            // Links come from JSON: skip malformed entries rather than failing the whole inbox.
            for (const link of Array.isArray(item.links) ? item.links : [])
                if (typeof link?.url === "string") add(links.get(link.url), "Request involving");
            const project = projectById.get(missionProjects.get(item.mission_id ?? "") ?? "");
            if (project) reasons.set(project.key, project.name);
            if (!reasons.size) reasons.set(UNCLASSIFIED, "Unclassified");
            return reasons;
        },
    };
}
