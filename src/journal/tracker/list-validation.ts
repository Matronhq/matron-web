/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import type { InboxPeople, Mission, Project } from "../types";

// A ? suffix denotes a nullable/optional string field on older journals.
function rows(list: unknown, fields: string): boolean {
    const keys = fields.split(" ");
    return (
        Array.isArray(list) &&
        list.every(
            (row) =>
                row &&
                typeof row === "object" &&
                !Array.isArray(row) &&
                keys.every((field) => {
                    const optional = field.endsWith("?");
                    const value = row[optional ? field.slice(0, -1) : field];
                    return (
                        (optional && value == null) ||
                        (typeof value === "string" && (optional || field === "title" || !!value))
                    );
                }),
        )
    );
}

// Validate the fields shared by the rail, list displays and relationship indexes before any
// list can enter the store. Older nullable identity/status fields may still be absent.
function validTrackerRow(row: Mission | Project): boolean {
    return (
        (row.state === "open" || row.state === "closed") &&
        Number.isSafeInteger(row.num) &&
        Number.isFinite(row.needs_you) &&
        Number.isFinite(row.open_items)
    );
}

function uniqueIds(list: { id: string }[]): boolean {
    return new Set(list.map((row) => row.id)).size === list.length;
}

export function validMissions(list: Mission[]): boolean {
    return (
        rows(list, "id title state project_id? name? status? close_summary?") &&
        uniqueIds(list) &&
        list.every((m) => validTrackerRow(m) && (m.last_milestone == null || rows([m.last_milestone], "title")))
    );
}

export function validProjects(list: Project[]): boolean {
    return (
        rows(list, "id title state status?") &&
        uniqueIds(list) &&
        list.every(
            (p) =>
                validTrackerRow(p) &&
                p.missions &&
                ["running", "waiting", "idle", "quiet", "closed"].every((k) =>
                    Number.isFinite(p.missions[k as keyof Project["missions"]]),
                ),
        )
    );
}

/** A context is usable only when every list contains the identity fields it needs. */
export function validContext(metadata: InboxPeople & { missions: Mission[]; projects: Project[] }): boolean {
    return (
        rows(metadata.contacts, "id address peer_user state display_name?") &&
        rows(metadata.grants, "id direction subject_kind state level subject_id? contact_id?") &&
        metadata.grants.every(
            (g) =>
                (g.direction === "in" || g.direction === "out") &&
                [g.owner, g.grantee].every((p) => p == null || rows([p], "name? address?")) &&
                (g.revoked_at == null || typeof g.revoked_at === "number"),
        ) &&
        rows(metadata.rooms, "id person room_id?") &&
        rows(metadata.sessionShares, "id contact_id? contact?") &&
        // Ambiguous ids would attach consent links to the wrong person: treat them as unusable.
        [metadata.contacts, metadata.grants, metadata.rooms, metadata.sessionShares].every(uniqueIds) &&
        validMissions(metadata.missions) &&
        validProjects(metadata.projects)
    );
}
