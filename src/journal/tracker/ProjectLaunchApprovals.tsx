/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { useRef, useState } from "react";

import type {
    Mission,
    ProjectLaunchApproval,
    ProjectLaunchApprovalWrite,
    ProjectLaunchProposal,
    ProjectLaunchSelection,
} from "../types";

function scopeKey(scope: ProjectLaunchSelection): string {
    return JSON.stringify([scope.mission_id, scope.target_device_id, scope.revision]);
}

function proposalLabel(scope: ProjectLaunchProposal, mission?: Mission): string {
    const title = mission ? `#${scope.mission_num} ${mission.title}` : `Mission #${scope.mission_num}`;
    return `${title} on ${scope.target_name || "device"} (#${scope.target_device_id})`;
}

const manualReasons: Record<string, string> = {
    account_locked: "Account is locked",
    linked: "Linked launch",
    user_only: "Device requires your approval",
    box_locked: "Device is locked",
    unavailable: "Device is unavailable",
    bridge_upgrade: "Device needs a Bridge update",
};

function manualReason(scope: ProjectLaunchProposal): string | undefined {
    if (scope.link) return manualReasons.linked;
    if (scope.eligible === false) return manualReasons[scope.ineligible_reason ?? ""] ?? "Requires manual approval";
    return undefined;
}

function ScopeDetails({ scope }: { scope: ProjectLaunchProposal }): React.ReactElement {
    return (
        <dl className="mj_ProjectLaunch_scope">
            <dt>Folder</dt>
            <dd>{scope.workdir}</dd>
            <dt>Task</dt>
            <dd>{scope.task}</dd>
            {scope.topic && (
                <>
                    <dt>Topic</dt>
                    <dd>{scope.topic}</dd>
                </>
            )}
            <dt>Agent</dt>
            <dd>{scope.agent || "Box default"}</dd>
            <dt>Model</dt>
            <dd>{scope.model || "Box default"}</dd>
            <dt>Effort</dt>
            <dd>{scope.effort || "Box default"}</dd>
        </dl>
    );
}

const launchStates: Record<ProjectLaunchApproval["launches"][number]["state"], string> = {
    claimed: "Approved by project grant",
    reserved: "Starting with project grant",
    started: "Started with project grant",
    failed: "Start unconfirmed under project grant",
    released: "Returned to manual approval after project grant",
};

export function ProjectLaunchApprovals({
    approval,
    missions,
    canApprove,
    onWrite,
}: {
    approval: ProjectLaunchApproval;
    missions: Mission[];
    canApprove: boolean;
    onWrite?: (change: ProjectLaunchApprovalWrite) => Promise<string | null>;
}): React.ReactElement {
    const { version, proposals, grant, launches } = approval;
    const [selection, setSelection] = useState<{ version: number; keys: string[] }>({ version, keys: [] });
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const submitted = useRef<Extract<ProjectLaunchApprovalWrite, { op: "create" }> | null>(null);
    // Review again after a version change, even if the same pairs are present.
    const selected = selection.version === version ? selection.keys : [];
    const entries = proposals
        .filter((scope) => selected.includes(scopeKey(scope)) && !manualReason(scope))
        .map(({ mission_id, target_device_id, revision }) => ({ mission_id, target_device_id, revision }));
    const missionFor = (id: string): Mission | undefined => missions.find((mission) => mission.id === id);

    const write = async (change: ProjectLaunchApprovalWrite): Promise<void> => {
        if (!onWrite || pending) return;
        setPending(true);
        setError(null);
        try {
            const error = await onWrite(change);
            setError(error);
            if (!error) {
                setSelection({ version, keys: [] });
                submitted.current = null;
            }
        } finally {
            setPending(false);
        }
    };

    return (
        <section className="mj_ProjectCardSection mj_ProjectLaunch" aria-label="Worker launch approvals">
            <h2 className="mj_ProjectSection_head">
                <span className="mj_ProjectSection_title">Worker launch approvals</span>
            </h2>
            {proposals.length > 0 ? (
                <>
                    <p className="mj_TrackerCaption">
                        Select the worker launches that can start as soon as their prerequisites are ready.
                        {grant ? " Saving replaces the current grant." : ""}
                    </p>
                    <ul className="mj_ProjectLaunch_list" aria-label="Proposed launches">
                        {proposals.map((scope) => {
                            const key = scopeKey(scope);
                            const reason = manualReason(scope);
                            return (
                                <li key={key}>
                                    <label className="mj_ProjectLaunch_choice">
                                        <input
                                            type="checkbox"
                                            checked={selected.includes(key) && !reason}
                                            disabled={!canApprove || !onWrite || pending || !!reason}
                                            onChange={(event) => {
                                                submitted.current = null;
                                                setSelection({
                                                    version,
                                                    keys: event.target.checked
                                                        ? [...selected, key]
                                                        : selected.filter((item) => item !== key),
                                                });
                                            }}
                                        />
                                        <span>{proposalLabel(scope, missionFor(scope.mission_id))}</span>
                                    </label>
                                    {reason && <p className="mj_TrackerCaption">{reason} · Manual approval</p>}
                                    <ScopeDetails scope={scope} />
                                </li>
                            );
                        })}
                    </ul>
                    {onWrite && canApprove && (
                        <button
                            type="button"
                            className="mj_TrackerButton"
                            disabled={pending || entries.length === 0}
                            onClick={() => {
                                // Keep the key for a retry of the same selection if the response is lost.
                                if (
                                    submitted.current?.version !== version ||
                                    JSON.stringify(submitted.current.entries) !== JSON.stringify(entries)
                                ) {
                                    submitted.current = {
                                        op: "create",
                                        version,
                                        idempotency_key: crypto.randomUUID(),
                                        entries,
                                    };
                                }
                                void write(submitted.current);
                            }}
                        >
                            {grant ? "Replace grant with selected launches" : "Pre-approve selected launches"}
                        </button>
                    )}
                </>
            ) : (
                <p className="mj_TrackerCaption">No proposed launches.</p>
            )}
            {grant && (
                <>
                    <h3 className="mj_ProjectSection_head">Saved grant</h3>
                    <p className="mj_TrackerCaption">
                        Grant {grant.id} · Approved by client #{grant.actor_device_id} on{" "}
                        {new Date(grant.created_at).toLocaleString()}
                    </p>
                    <ul className="mj_ProjectLaunch_list" aria-label="Approved launches">
                        {grant.entries.map((scope) => {
                            const key = scopeKey(scope);
                            return (
                                <li key={key}>
                                    <strong>{proposalLabel(scope, missionFor(scope.mission_id))}</strong>
                                    {!proposals.some((proposal) => scopeKey(proposal) === key) && (
                                        <p className="mj_TrackerCaption">Scope changed or is no longer available.</p>
                                    )}
                                    <ScopeDetails scope={scope} />
                                </li>
                            );
                        })}
                    </ul>
                    {onWrite && (
                        <button
                            type="button"
                            className="mj_TrackerButton mj_TrackerButton_danger"
                            disabled={pending}
                            onClick={() => void write({ op: "revoke", version, grant_id: grant.id })}
                        >
                            Revoke grant
                        </button>
                    )}
                </>
            )}
            {error && <p role="alert">{error}</p>}
            {launches.length > 0 && (
                <>
                    <h3 className="mj_ProjectSection_head">Launch history</h3>
                    <ul className="mj_ProjectLaunch_list" aria-label="Launch history">
                        {launches.map((launch) => (
                            <li key={`${launch.spawn_id}:${launch.grant_id}:${launch.claimed_at}`}>
                                <strong>
                                    {missionFor(launch.mission_id)?.title ?? `Mission #${launch.mission_num}`} on device
                                    #{launch.target_device_id}
                                </strong>
                                <p className="mj_TrackerCaption">
                                    {launchStates[launch.state]} {launch.grant_id} · Client #{launch.actor_device_id} ·{" "}
                                    {new Date(launch.claimed_at).toLocaleString()}
                                </p>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}
