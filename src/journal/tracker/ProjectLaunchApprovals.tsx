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
import { formatRelativeTime } from "./format";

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

const launchErrors = new Map([
    ["grant_runtime_mismatch", "The box cannot run the approved model or effort."],
    ["project_approval_changed", "The project grant or its scope changed before the reservation."],
    ["continuation_blocked", "The box could not reserve the worker."],
    ["agent_unreachable", "The box was unreachable before launch."],
    ["journal_restarted", "The Journal restarted before the reservation."],
    ["approval_required", "The target box requires signed approval."],
    ["lockdown", "The target box is in lockdown."],
    ["bad_workdir", "The workspace folder is unavailable on the target box."],
    ["bad_model", "The target box rejected the model."],
    ["bad_effort", "The target box rejected the effort setting."],
    ["bad_agent", "The target box rejected the agent."],
    ["spawn_failed", "The target box could not start the worker."],
    ["bad_start_reply", "The target box returned an invalid start receipt."],
    ["timeout", "The target box did not confirm the launch in time."],
    ["send_failed", "The Journal could not confirm delivery to the target box."],
    ["managed_reservation_unconfirmed", "The target box could not confirm the reservation."],
    ["orphaned", "The Journal restarted before the launch was confirmed."],
    ["account_locked", "The account was locked before launch."],
    ["mission_closed", "The mission closed before launch."],
    ["project_closed", "The project closed before launch."],
    ["coordinator_changed", "The requesting conversation is no longer the Coordinator."],
    ["already_assigned", "The mission already has a worker."],
    ["target_unavailable", "The target box is no longer available for this launch."],
]);

export function ProjectLaunchApprovals({
    approval,
    missions,
    canApprove,
    now,
    onWrite,
}: {
    approval: ProjectLaunchApproval;
    missions: Mission[];
    canApprove: boolean;
    now: number;
    onWrite?: (change: ProjectLaunchApprovalWrite) => Promise<string | null>;
}): React.ReactElement {
    const { version, proposals, grant, launches } = approval;
    const [selection, setSelection] = useState<{ version: number; keys: string[] }>({ version, keys: [] });
    const [pending, setPending] = useState(false);
    const [failure, setFailure] = useState<{ change: ProjectLaunchApprovalWrite; message: string } | null>(null);
    // A live refresh can confirm the result even if the response was lost.
    // Never suggest retrying an old revoke against a replacement grant.
    let error = failure?.message;
    if (failure && failure.change.version !== version) {
        const { change } = failure;
        if (change.op === "revoke") {
            error = grant ? "The grant changed. Review the current grant before revoking it." : undefined;
        } else if (
            grant &&
            grant.entries.length === change.entries.length &&
            change.entries.every((entry) => grant.entries.some((saved) => scopeKey(entry) === scopeKey(saved)))
        ) {
            error = undefined;
        }
    }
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
        setFailure(null);
        try {
            const error = await onWrite(change);
            if (error) setFailure({ change, message: error });
            else {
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
                        Grant {grant.id} · Approved by client #{grant.actor_device_id} ·{" "}
                        {formatRelativeTime(grant.created_at, now)}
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
                                    {Object.hasOwn(launchStates, launch.state)
                                        ? launchStates[launch.state]
                                        : `Launch state (${launch.state}) · Grant`}{" "}
                                    {launch.grant_id} · Client #{launch.actor_device_id} ·{" "}
                                    {formatRelativeTime(launch.claimed_at, now)}
                                </p>
                                {typeof launch.error_code === "string" && launch.error_code && (
                                    <p className="mj_TrackerCaption">
                                        {launchErrors.get(launch.error_code) ?? `Launch error (${launch.error_code}).`}
                                    </p>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}
