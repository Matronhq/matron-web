/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// Settings → Security: password, email and two-factor setup/recovery.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { JournalApiError } from "./api";
import type { MatronJournalClient } from "./client";
import { AccountEmailRow } from "./AccountEmail";
import { ChangePassword } from "./ChangePassword";
import { DeviceSheet, messageOf } from "./device-sheet";
import { CodeInput, RecoveryCodes, SetupCode } from "./two-factor-controls";
import type { TwoFactorSetup, TwoFactorStatus } from "./types";

export { groupedSecret } from "./two-factor-controls";

/** Fewer recovery codes than this left, and Settings suggests making a new set. */
export const RECOVERY_CODES_LOW = 3;

// ── Settings → Security ──────────────────────────────────────────────────────────────────────

type SecurityDialog = "setup" | "move" | "recovery" | "disable";

export function SecuritySettings({
    client,
    onPasswordChanged,
}: {
    client: MatronJournalClient;
    /** After a password change, with how many other devices it signed out. */
    onPasswordChanged?: (signedOut: number) => void;
}): React.ReactElement | null {
    const [status, setStatus] = useState<TwoFactorStatus>();
    const [admin, setAdmin] = useState(false);
    const [missing, setMissing] = useState(false);
    const [error, setError] = useState<string>();
    const [dialog, setDialog] = useState<SecurityDialog>();
    const [policyBusy, setPolicyBusy] = useState(false);
    const mounted = useRef(true);

    const refresh = useCallback(async (): Promise<void> => {
        try {
            const loaded = await client.twoFactorStatus();
            if (!mounted.current) return;
            setStatus(loaded);
            setError(undefined);
        } catch (failure) {
            if (!mounted.current) return;
            // An older journal has no /2fa: say nothing rather than show a broken section.
            if (failure instanceof JournalApiError && failure.status === 404) setMissing(true);
            else setError(`Couldn't load two-factor settings: ${messageOf(failure)}`);
        }
    }, [client]);

    useEffect(() => {
        mounted.current = true;
        void refresh();
        client.isAdmin().then(
            (yes) => {
                if (mounted.current) setAdmin(yes);
            },
            () => undefined,
        );
        return () => {
            mounted.current = false;
        };
    }, [client, refresh]);

    // Nothing until the first answer, so the two-factor rows never flash up and go. A journal
    // without /2fa still has Password.
    if (!missing && !status && !error) return null;

    const setRequired = async (required: boolean): Promise<void> => {
        setPolicyBusy(true);
        try {
            await client.twoFactorPolicy(required);
            await refresh();
        } catch (failure) {
            if (mounted.current) setError(`Couldn't change the requirement: ${messageOf(failure)}`);
        }
        if (mounted.current) setPolicyBusy(false);
    };

    const close = (): void => {
        setDialog(undefined);
        void refresh();
    };

    const since =
        status?.enabled_at != null
            ? new Date(status.enabled_at).toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
              })
            : undefined;

    return (
        <section className="mj_SettingsSheet_group" aria-labelledby="mj-settings-security">
            <h3 id="mj-settings-security" className="mj_SettingsSheet_groupTitle">
                Security
            </h3>
            <div className="mj_SettingsSheet_rows">
                <AccountEmailRow client={client} />
                <ChangePassword client={client} onChanged={onPasswordChanged} />
                {status && (
                    <>
                        <div
                            className="mj_SettingsSheet_row mj_SettingsSheet_switchRow"
                            data-two-factor={status.enabled ? "on" : "off"}
                        >
                            <span className="mj_SettingsSheet_switchText">
                                <span>Two-factor sign-in</span>
                                <span className="mj_SettingsSheet_help">
                                    {status.enabled
                                        ? `On since ${since} · ${status.recovery_codes_left} recovery ${status.recovery_codes_left === 1 ? "code" : "codes"} left`
                                        : status.available
                                          ? "Off. Signing in takes only your password."
                                          : "This server isn't set up for two-factor sign-in."}
                                </span>
                            </span>
                            {!status.enabled && status.available && (
                                <button
                                    type="button"
                                    className="mj_SettingsSheet_clear"
                                    data-action="two-factor-setup"
                                    onClick={() => setDialog("setup")}
                                >
                                    Set Up…
                                </button>
                            )}
                        </div>
                        {status.enabled && status.recovery_codes_left < RECOVERY_CODES_LOW && (
                            <p className="mj_SettingsSheet_error" data-two-factor-low>
                                You&apos;re running out of recovery codes. Make a new set.
                            </p>
                        )}
                        {status.enabled && (
                            <div className="mj_DevicesList_footer">
                                <button
                                    type="button"
                                    data-action="two-factor-recovery"
                                    onClick={() => setDialog("recovery")}
                                >
                                    New Recovery Codes…
                                </button>
                                <button type="button" data-action="two-factor-move" onClick={() => setDialog("move")}>
                                    Change App…
                                </button>
                                {!status.required && (
                                    <button
                                        type="button"
                                        data-action="two-factor-disable"
                                        onClick={() => setDialog("disable")}
                                    >
                                        Turn Off…
                                    </button>
                                )}
                            </div>
                        )}
                        {admin && status.available && (
                            <div className="mj_SettingsSheet_row mj_SettingsSheet_switchRow">
                                <span className="mj_SettingsSheet_switchText">
                                    <span id="mj-settings-two-factor-required">Require two-factor for everyone</span>
                                    <span id="mj-settings-two-factor-required-help" className="mj_SettingsSheet_help">
                                        Anyone without it sets it up the next time they sign in with a password. Devices
                                        that are already signed in stay signed in.
                                    </span>
                                </span>
                                <button
                                    type="button"
                                    role="switch"
                                    className="mj_SettingsSheet_switch"
                                    data-setting="two-factor-required"
                                    aria-checked={status.required}
                                    aria-labelledby="mj-settings-two-factor-required"
                                    aria-describedby="mj-settings-two-factor-required-help"
                                    disabled={policyBusy}
                                    onClick={() => void setRequired(!status.required)}
                                />
                            </div>
                        )}
                        {!admin && status.required && (
                            <p className="mj_SettingsSheet_help">
                                This server requires two-factor sign-in for everyone.
                            </p>
                        )}
                    </>
                )}
            </div>
            {error && (
                <p className="mj_SettingsSheet_error" role="alert">
                    {error}
                </p>
            )}
            {(dialog === "setup" || dialog === "move") && (
                <SetupSheet client={client} moving={dialog === "move"} onClose={close} />
            )}
            {dialog === "recovery" && <ConfirmSheet client={client} action="recovery" onClose={close} />}
            {dialog === "disable" && <ConfirmSheet client={client} action="disable" onClose={close} />}
        </section>
    );
}

/** Set Up… and Change App…: password (and, moving, a code from the old app), QR, code, recovery codes. */
function SetupSheet({
    client,
    moving,
    onClose,
}: {
    client: MatronJournalClient;
    moving: boolean;
    onClose: () => void;
}): React.ReactElement {
    const [phase, setPhase] = useState<"password" | "scan" | "codes">("password");
    const [password, setPassword] = useState("");
    const [oldCode, setOldCode] = useState("");
    const [code, setCode] = useState("");
    const [signOutOthers, setSignOutOthers] = useState(false);
    const [setup, setSetup] = useState<TwoFactorSetup>();
    const [codes, setCodes] = useState<string[]>([]);
    const [signedOut, setSignedOut] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();

    const submit = async (): Promise<void> => {
        if (busy) return;
        setBusy(true);
        setError(undefined);
        try {
            if (phase === "password") {
                setSetup(await client.twoFactorSetup(password, moving ? oldCode : undefined));
                setPassword("");
                setOldCode("");
                setPhase("scan");
            } else if (phase === "scan") {
                const result = await client.twoFactorEnable(code, signOutOthers);
                setCodes(result.recovery_codes);
                setSignedOut(result.signed_out);
                setPhase("codes");
            }
        } catch (failure) {
            setError(messageOf(failure));
            if (failure instanceof JournalApiError && failure.code === "no_pending_setup") setPhase("password");
            setCode("");
        }
        setBusy(false);
    };

    const title = moving ? "Change Authenticator App" : "Set Up Two-Factor";
    return (
        <DeviceSheet
            id="mj-two-factor-setup-title"
            title={title}
            className="mj_TwoFactorSheet"
            onClose={onClose}
            onSubmit={() => void submit()}
        >
            {phase === "password" && (
                <>
                    <p>
                        {moving
                            ? "Enter your password and a code from your current app (or a recovery code). Your current app keeps working until the new one is confirmed."
                            : "You'll need an authenticator app such as Google Authenticator or 1Password. Enter your password to start."}
                    </p>
                    <div>
                        <label htmlFor="mj-two-factor-password">Password</label>
                        <input
                            id="mj-two-factor-password"
                            type="password"
                            data-autofocus
                            autoComplete="current-password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                        />
                    </div>
                    {moving && (
                        <div>
                            <label htmlFor="mj-two-factor-old-code">Code from your current app</label>
                            <CodeInput
                                id="mj-two-factor-old-code"
                                value={oldCode}
                                onChange={setOldCode}
                                allowRecovery
                                autoFocus={false}
                            />
                        </div>
                    )}
                </>
            )}
            {phase === "scan" && setup && (
                <>
                    <SetupCode setup={setup} />
                    <div>
                        <label htmlFor="mj-two-factor-code">Code from the app</label>
                        <CodeInput id="mj-two-factor-code" value={code} onChange={setCode} allowRecovery={false} />
                    </div>
                    {!moving && (
                        <label className="mj_RecoveryCodes_saved">
                            <input
                                type="checkbox"
                                checked={signOutOthers}
                                data-sign-out-others
                                onChange={(event) => setSignOutOthers(event.target.checked)}
                            />
                            Also sign out my other browsers and apps (agent boxes stay connected)
                        </label>
                    )}
                </>
            )}
            {phase === "codes" && (
                <>
                    <p className="mj_DeviceSheet_success" role="status">
                        {moving ? "Your new app is set up." : "Two-factor sign-in is on."}
                        {signedOut > 0 && ` Signed out ${signedOut} other ${signedOut === 1 ? "device" : "devices"}.`}
                    </p>
                    <RecoveryCodes codes={codes} doneLabel="Done" onDone={onClose} />
                </>
            )}
            {error && (
                <p className="mj_UploadConfirm_error" role="alert">
                    {error}
                </p>
            )}
            {phase !== "codes" && (
                <div className="mj_UploadConfirm_actions">
                    <button type="button" onClick={onClose}>
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="mj_UploadConfirm_send"
                        disabled={
                            busy || (phase === "password" ? !password || (moving && !oldCode.trim()) : !code.trim())
                        }
                    >
                        {phase === "password" ? "Continue" : "Turn On"}
                    </button>
                </div>
            )}
        </DeviceSheet>
    );
}

/** New Recovery Codes… and Turn Off…: both need the password and a current code. */
function ConfirmSheet({
    client,
    action,
    onClose,
}: {
    client: MatronJournalClient;
    action: "recovery" | "disable";
    onClose: () => void;
}): React.ReactElement {
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [codes, setCodes] = useState<string[]>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();

    const submit = async (): Promise<void> => {
        if (busy || !password || !code.trim()) return;
        setBusy(true);
        setError(undefined);
        try {
            if (action === "recovery") {
                setCodes((await client.twoFactorRecoveryCodes(password, code)).recovery_codes);
            } else {
                await client.twoFactorDisable(password, code);
                onClose();
                return;
            }
        } catch (failure) {
            setError(messageOf(failure));
            setCode("");
        }
        setBusy(false);
    };

    const title = action === "recovery" ? "New Recovery Codes" : "Turn Off Two-Factor";
    return (
        <DeviceSheet
            id="mj-two-factor-confirm-title"
            title={title}
            className="mj_TwoFactorSheet"
            role={action === "disable" ? "alertdialog" : "dialog"}
            onClose={onClose}
            onSubmit={() => void submit()}
        >
            {codes ? (
                <RecoveryCodes codes={codes} doneLabel="Done" onDone={onClose} />
            ) : (
                <>
                    <p>
                        {action === "recovery"
                            ? "Your old recovery codes stop working as soon as the new set is made."
                            : "Signing in will take only your password again. Your recovery codes stop working."}
                    </p>
                    <div>
                        <label htmlFor="mj-two-factor-confirm-password">Password</label>
                        <input
                            id="mj-two-factor-confirm-password"
                            type="password"
                            data-autofocus
                            autoComplete="current-password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                        />
                    </div>
                    <div>
                        <label htmlFor="mj-two-factor-confirm-code">Code from your app (or a recovery code)</label>
                        <CodeInput
                            id="mj-two-factor-confirm-code"
                            value={code}
                            onChange={setCode}
                            allowRecovery
                            autoFocus={false}
                        />
                    </div>
                    {error && (
                        <p className="mj_UploadConfirm_error" role="alert">
                            {error}
                        </p>
                    )}
                    <div className="mj_UploadConfirm_actions">
                        <button type="button" onClick={onClose}>
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className={action === "disable" ? "mj_DeviceSheet_destructive" : "mj_UploadConfirm_send"}
                            disabled={busy || !password || !code.trim()}
                        >
                            {action === "recovery" ? "Make New Codes" : "Turn Off"}
                        </button>
                    </div>
                </>
            )}
        </DeviceSheet>
    );
}
