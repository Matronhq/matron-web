/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// Code/enrolment challenge after password submit; no signed-in Settings dependencies.
import React, { useEffect, useRef, useState } from "react";
import { JournalApiError } from "./api";
import type { HeldSignIn, MatronJournalClient, TwoFactorChallenge } from "./client";
import { messageOf } from "./device-sheet";
import { CodeInput, RecoveryCodes, SetupCode } from "./two-factor-controls";
import type { TwoFactorSetup } from "./types";

/** Whether a failed code step has used up its ticket: the user must type their password again. */
function ticketSpent(error: unknown): boolean {
    if (!(error instanceof JournalApiError)) return false;
    if (error.code === "two_factor_ticket_invalid" || error.code === "locked_out") return true;
    return error.code === "bad_code" && error.body?.ticket_valid === false;
}

/**
 * Finishing a held sign-in, once: a second press while the first is still opening the app would
 * start a second session. A failure is shown and the button works again.
 */
function useFinish(): { finishing: boolean; error?: string; finish: (held: HeldSignIn) => void } {
    const [finishing, setFinishing] = useState(false);
    const [error, setError] = useState<string>();
    const inFlight = useRef(false);
    const finish = (held: HeldSignIn): void => {
        if (inFlight.current) return;
        inFlight.current = true;
        setFinishing(true);
        setError(undefined);
        held.finish().catch((failure: unknown) => {
            inFlight.current = false;
            setFinishing(false);
            setError(messageOf(failure));
        });
    };
    return { finishing, error, finish };
}

// ── Sign-in step ─────────────────────────────────────────────────────────────────────────────

/**
 * The second step of signing in. `onBack` returns to the password form, with a message when the
 * ticket is spent (too many wrong codes, locked out, or it timed out).
 */
export function TwoFactorSignIn({
    client,
    challenge,
    onBack,
}: {
    client: MatronJournalClient;
    challenge: TwoFactorChallenge;
    onBack: (message?: string) => void;
}): React.ReactElement {
    return challenge.kind === "code" ? (
        <CodeStep client={client} challenge={challenge} onBack={onBack} />
    ) : (
        <EnrolStep client={client} challenge={challenge} onBack={onBack} />
    );
}

function CodeStep({
    client,
    challenge,
    onBack,
}: {
    client: MatronJournalClient;
    challenge: TwoFactorChallenge;
    onBack: (message?: string) => void;
}): React.ReactElement {
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();
    const [held, setHeld] = useState<{ left: number } & HeldSignIn>();
    const finishing = useFinish();

    const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault();
        if (busy || !code.trim()) return;
        setBusy(true);
        setError(undefined);
        try {
            const result = await client.loginWithCode(challenge, code);
            if (result.usedRecoveryCode) {
                setHeld({ left: result.recoveryCodesLeft, finish: result.finish });
                setBusy(false);
                return;
            }
            await result.finish();
        } catch (failure) {
            if (ticketSpent(failure)) {
                onBack(
                    failure instanceof JournalApiError && failure.code === "bad_code"
                        ? "Too many wrong codes. Enter your password again."
                        : messageOf(failure),
                );
                return;
            }
            setError(messageOf(failure));
            setCode("");
            setBusy(false);
        }
    };

    if (held) {
        return (
            <div className="mj_LoginForm mj_TwoFactorStep" data-two-factor-step="recovery-used">
                <p className="mj_TwoFactorStep_text">
                    You signed in with a recovery code. You have{" "}
                    <strong>
                        {held.left} {held.left === 1 ? "code" : "codes"}
                    </strong>{" "}
                    left. Make a new set in Settings → Security.
                </p>
                {finishing.error && (
                    <div className="mj_Error mj_Login_error" role="alert">
                        {finishing.error}
                    </div>
                )}
                <button
                    className="mj_LoginSubmit"
                    type="button"
                    disabled={finishing.finishing}
                    onClick={() => finishing.finish(held)}
                >
                    Continue
                </button>
            </div>
        );
    }

    return (
        <form className="mj_LoginForm mj_TwoFactorStep" data-two-factor-step="code" onSubmit={(e) => void submit(e)}>
            <p className="mj_TwoFactorStep_text">Enter the 6-digit code from your authenticator app.</p>
            <label className="mj_LoginField" htmlFor="mj_LoginForm_code">
                <span className="mj_LoginField_label">Code</span>
                <CodeInput id="mj_LoginForm_code" value={code} onChange={setCode} allowRecovery />
            </label>
            <p className="mj_TwoFactorStep_hint">Lost your phone? Type one of your recovery codes instead.</p>
            {error && (
                <div className="mj_Error mj_Login_error" role="alert">
                    {error}
                </div>
            )}
            <button className="mj_LoginSubmit" type="submit" disabled={busy || !code.trim()}>
                {busy ? "Checking…" : "Verify"}
            </button>
            <button className="mj_TwoFactorStep_back" type="button" onClick={() => onBack()}>
                Back
            </button>
        </form>
    );
}

function EnrolStep({
    client,
    challenge,
    onBack,
}: {
    client: MatronJournalClient;
    challenge: TwoFactorChallenge;
    onBack: (message?: string) => void;
}): React.ReactElement {
    const [setup, setSetup] = useState<TwoFactorSetup>();
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();
    const [held, setHeld] = useState<{ codes: string[] } & HeldSignIn>();
    const finishing = useFinish();
    const onBackRef = useRef(onBack);
    onBackRef.current = onBack;

    useEffect(() => {
        let live = true;
        client.loginTwoFactorSetup(challenge).then(
            (loaded) => {
                if (live) setSetup(loaded);
            },
            (failure: unknown) => {
                if (live) onBackRef.current(messageOf(failure));
            },
        );
        return () => {
            live = false;
        };
    }, [client, challenge]);

    const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault();
        if (busy || !code.trim()) return;
        setBusy(true);
        setError(undefined);
        try {
            const result = await client.loginTwoFactorEnable(challenge, code);
            setHeld({ codes: result.recoveryCodes, finish: result.finish });
        } catch (failure) {
            if (ticketSpent(failure)) {
                onBack(
                    failure instanceof JournalApiError && failure.code === "bad_code"
                        ? "Too many wrong codes. Enter your password again."
                        : messageOf(failure),
                );
                return;
            }
            setError(messageOf(failure));
            setCode("");
        }
        setBusy(false);
    };

    if (held) {
        return (
            <div className="mj_LoginForm mj_TwoFactorStep" data-two-factor-step="recovery-codes">
                <p className="mj_TwoFactorStep_text">
                    <strong>Two-factor sign-in is on.</strong>
                </p>
                <RecoveryCodes
                    codes={held.codes}
                    doneLabel="Continue"
                    busy={finishing.finishing}
                    onDone={() => finishing.finish(held)}
                />
                {finishing.error && (
                    <div className="mj_Error mj_Login_error" role="alert">
                        {finishing.error}
                    </div>
                )}
            </div>
        );
    }

    return (
        <form className="mj_LoginForm mj_TwoFactorStep" data-two-factor-step="enrol" onSubmit={(e) => void submit(e)}>
            <p className="mj_TwoFactorStep_text">
                This server requires two-factor sign-in. Set it up with an authenticator app such as Google
                Authenticator or 1Password, then enter the code it shows.
            </p>
            {setup ? <SetupCode setup={setup} /> : <p role="status">Getting a setup code…</p>}
            <label className="mj_LoginField" htmlFor="mj_LoginForm_code">
                <span className="mj_LoginField_label">Code from the app</span>
                <CodeInput id="mj_LoginForm_code" value={code} onChange={setCode} allowRecovery={false} />
            </label>
            {error && (
                <div className="mj_Error mj_Login_error" role="alert">
                    {error}
                </div>
            )}
            <button className="mj_LoginSubmit" type="submit" disabled={busy || !setup || !code.trim()}>
                {busy ? "Checking…" : "Turn on and sign in"}
            </button>
            <button className="mj_TwoFactorStep_back" type="button" onClick={() => onBack()}>
                Back
            </button>
        </form>
    );
}
