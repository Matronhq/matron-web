/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// Contact invitations can be accepted or displayed before opening People Settings.
import React, { useEffect, useState } from "react";
import type { MatronJournalClient } from "./client";
import {
    ACCEPT_SENT,
    FINGERPRINT_NOTE,
    INVALID_LINK,
    KEY_CHANGED_NOTE,
    parseContactLink,
    refusalText,
    type InviteOpened,
} from "./contacts";
import { copyText } from "./clipboard";
import { DeviceSheet, QrCode, useMounted } from "./device-sheet";

const canShare = (): boolean => typeof navigator !== "undefined" && typeof navigator.share === "function";

/** A freshly minted invite link: its QR code, the link itself, and Copy / Share. */
export function InviteLinkView({ link, note }: { link: string; note: string }): React.ReactElement {
    const [copied, setCopied] = useState(false);
    return (
        <div className="mj_InviteLink">
            <QrCode value={link} label="Invite QR code" />
            <p className="mj_InviteLink_url" data-invite-link>
                {link}
            </p>
            <p className="mj_DeviceSheet_muted">{note}</p>
            <div className="mj_UploadConfirm_actions mj_InviteLink_actions">
                <button
                    type="button"
                    data-action="copy-invite"
                    onClick={() => void copyText(link).then((ok) => setCopied(ok))}
                >
                    {copied ? "Copied" : "Copy link"}
                </button>
                {canShare() && (
                    <button
                        type="button"
                        data-action="share-invite"
                        onClick={() => void navigator.share({ text: link }).catch(() => undefined)}
                    >
                        Share…
                    </button>
                )}
            </div>
        </div>
    );
}

/** The link the journal minted for an approved agent ask, shown once on this device. */
export function MintedInviteSheet({ link, onClose }: { link: string; onClose: () => void }): React.ReactElement {
    return (
        <DeviceSheet id="mj-minted-invite-title" title="Invite link" className="mj_InviteSheet" onClose={onClose}>
            <div className="mj_LinkDeviceSheet_body">
                <InviteLinkView
                    link={link}
                    note="Shown only on this device, this once. Send it to them yourself. It works once and lasts 7 days."
                />
            </div>
            <div className="mj_UploadConfirm_actions">
                <button type="button" className="mj_UploadConfirm_send" data-autofocus onClick={onClose}>
                    Done
                </button>
            </div>
        </DeviceSheet>
    );
}

type AcceptPhase =
    | { kind: "opening" }
    | { kind: "open"; opened: InviteOpened }
    | { kind: "accepting"; opened: InviteOpened }
    | { kind: "sent"; opened: InviteOpened }
    | { kind: "refused"; message: string; opened?: InviteOpened };

/**
 * The accept card for a contact invite link. Opening it asks the journal who sent the link and
 * checks that journal's key against the link's fingerprint; nothing is sent until Accept.
 */
export function AcceptInviteSheet({
    client,
    link,
    onAccepted,
    onClose,
}: {
    client: MatronJournalClient;
    link: string;
    onAccepted?: () => void;
    onClose: () => void;
}): React.ReactElement {
    const host = parseContactLink(link)?.journal;
    const valid = host !== undefined;
    const [phase, setPhase] = useState<AcceptPhase>(() =>
        valid ? { kind: "opening" } : { kind: "refused", message: INVALID_LINK },
    );
    const mounted = useMounted();

    useEffect(() => {
        if (!valid) return;
        let live = true;
        setPhase({ kind: "opening" });
        client.openContactInviteLink(link).then(
            (opened) => {
                if (live) setPhase({ kind: "open", opened });
            },
            (failure: unknown) => {
                if (live) setPhase({ kind: "refused", message: refusalText(failure, host) });
            },
        );
        return () => {
            live = false;
        };
    }, [client, link, valid, host]);

    const accept = async (opened: InviteOpened): Promise<void> => {
        setPhase({ kind: "accepting", opened });
        try {
            await client.acceptContactInvite(link);
            if (!mounted.current) return;
            setPhase({ kind: "sent", opened });
            onAccepted?.();
        } catch (failure) {
            if (mounted.current) setPhase({ kind: "refused", message: refusalText(failure, host), opened });
        }
    };

    const opened = phase.kind === "opening" ? undefined : phase.kind === "refused" ? phase.opened : phase.opened;
    // Already contacts under the same key: nothing to accept. On a changed key a fresh invite is
    // how the contact reconnects, so Accept stays.
    const existing = opened?.contact?.state === "active" && !opened.key_changed && !opened.contact.key_changed;
    const canAccept = (phase.kind === "open" || phase.kind === "accepting") && !existing;

    return (
        <DeviceSheet id="mj-accept-invite-title" title="Contact invite" className="mj_AcceptInvite" onClose={onClose}>
            {phase.kind === "opening" && <p role="status">Checking the link with their journal…</p>}
            {opened && (
                <>
                    <p className="mj_AcceptInvite_headline">
                        <strong>{opened.inviter.address}</strong> invites you to be contacts
                    </p>
                    <dl className="mj_AcceptInvite_details">
                        <dt>From</dt>
                        <dd data-field="address">{opened.inviter.address}</dd>
                        <dt>Journal</dt>
                        <dd data-field="journal">{opened.inviter.journal}</dd>
                        <dt>Fingerprint</dt>
                        <dd data-field="fingerprint" className="mj_AcceptInvite_fingerprint">
                            {opened.inviter.fingerprint}
                        </dd>
                    </dl>
                    {opened.key_changed ? (
                        <p className="mj_DeviceSheet_warning">{KEY_CHANGED_NOTE}</p>
                    ) : (
                        <p className="mj_DeviceSheet_muted">{FINGERPRINT_NOTE}</p>
                    )}
                    {existing && phase.kind !== "refused" && (
                        <p className="mj_DeviceSheet_muted">You are already contacts.</p>
                    )}
                </>
            )}
            {phase.kind === "sent" && (
                <p className="mj_DeviceSheet_success" role="status">
                    {ACCEPT_SENT}
                </p>
            )}
            {phase.kind === "refused" && (
                <p className="mj_UploadConfirm_error" role="alert" data-refusal>
                    {phase.message}
                </p>
            )}
            <div className="mj_UploadConfirm_actions">
                {canAccept ? (
                    <>
                        <button type="button" data-autofocus onClick={onClose}>
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="mj_UploadConfirm_send"
                            data-action="accept-invite"
                            disabled={phase.kind === "accepting"}
                            onClick={() => void accept(phase.opened)}
                        >
                            Accept
                        </button>
                    </>
                ) : (
                    <button type="button" data-autofocus onClick={onClose}>
                        {phase.kind === "opening" ? "Cancel" : "Close"}
                    </button>
                )}
            </div>
        </DeviceSheet>
    );
}
