/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// Shared controls for two-factor enrolment at sign-in and in Settings.
import React, { useState } from "react";
import { copyText } from "./clipboard";
import { QrCode } from "./device-sheet";
import type { TwoFactorSetup } from "./types";

/** The secret in groups of four, the way authenticator apps ask for it to be typed. */
export function groupedSecret(secret: string): string {
    return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

// ── Shared pieces ────────────────────────────────────────────────────────────────────────────

/** The QR code an authenticator app scans, with the key to type in for one that can't scan. */
export function SetupCode({ setup }: { setup: TwoFactorSetup }): React.ReactElement {
    const [copied, setCopied] = useState(false);
    return (
        <div className="mj_TwoFactorSetup">
            <QrCode value={setup.otpauth_uri} size={180} label="Two-factor setup QR code" />
            <p className="mj_TwoFactorSetup_hint">
                Scan this with your authenticator app, or type in the key. It shows up as{" "}
                <strong>{setup.issuer}</strong> ({setup.account}).
            </p>
            <p className="mj_TwoFactorSetup_secret" data-two-factor-secret>
                {groupedSecret(setup.secret)}
            </p>
            <div className="mj_TwoFactorSetup_actions">
                <button
                    type="button"
                    onClick={() => void copyText(setup.secret).then((ok) => setCopied(ok))}
                    data-action="copy-secret"
                >
                    {copied ? "Copied" : "Copy key"}
                </button>
                <a href={setup.otpauth_uri} data-action="open-authenticator">
                    Open in authenticator app
                </a>
            </div>
        </div>
    );
}

/** The recovery codes, shown once, with Copy and Download and an "I've saved them" check. */
export function RecoveryCodes({
    codes,
    doneLabel,
    onDone,
    busy = false,
}: {
    codes: string[];
    doneLabel: string;
    onDone: () => void;
    /** Done is pressed and its work is under way: the button stays disabled. */
    busy?: boolean;
}): React.ReactElement {
    const [saved, setSaved] = useState(false);
    const [copied, setCopied] = useState(false);
    const text = `Matron recovery codes\nEach code works once, in place of a code from your authenticator app.\n\n${codes.join("\n")}\n`;
    return (
        <div className="mj_RecoveryCodes">
            <p>
                Keep these somewhere safe, such as your password manager. Each one signs you in once if you lose your
                authenticator app. You won&apos;t see them again.
            </p>
            <ol className="mj_RecoveryCodes_list" data-recovery-codes>
                {codes.map((code) => (
                    <li key={code}>
                        <code>{code}</code>
                    </li>
                ))}
            </ol>
            <div className="mj_TwoFactorSetup_actions">
                <button
                    type="button"
                    data-action="copy-recovery-codes"
                    onClick={() => void copyText(codes.join("\n")).then((ok) => setCopied(ok))}
                >
                    {copied ? "Copied" : "Copy"}
                </button>
                <a
                    href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
                    download="matron-recovery-codes.txt"
                    data-action="download-recovery-codes"
                >
                    Download
                </a>
            </div>
            <label className="mj_RecoveryCodes_saved">
                <input
                    type="checkbox"
                    checked={saved}
                    data-recovery-saved
                    onChange={(event) => setSaved(event.target.checked)}
                />
                I&apos;ve saved these codes
            </label>
            <button type="button" className="mj_RecoveryCodes_done" disabled={!saved || busy} onClick={onDone}>
                {doneLabel}
            </button>
        </div>
    );
}

export function CodeInput({
    id,
    value,
    onChange,
    allowRecovery,
    autoFocus = true,
}: {
    id: string;
    value: string;
    onChange: (value: string) => void;
    /** Recovery codes have letters, so the field cannot be digits-only. */
    allowRecovery: boolean;
    autoFocus?: boolean;
}): React.ReactElement {
    return (
        <input
            id={id}
            type="text"
            inputMode={allowRecovery ? "text" : "numeric"}
            pattern={allowRecovery ? undefined : "[0-9 ]*"}
            autoComplete="one-time-code"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={allowRecovery ? 24 : 7}
            placeholder={allowRecovery ? "123456 or recovery code" : "123456"}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            autoFocus={autoFocus}
            data-autofocus={autoFocus ? true : undefined}
        />
    );
}
