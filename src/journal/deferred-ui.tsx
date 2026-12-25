/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * The sheets and panes that load lazily (see lazy.tsx), each with the frame it shows
 * if it is opened before its chunk has arrived. Import them from here, never from their modules,
 * or the code lands back in the initial bundle.
 */

import React, { useEffect, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "./icons";
import { deferred } from "./lazy";

type SettingsSheetProps = ComponentProps<typeof import("./SettingsSheet").SettingsSheet>;
type AcceptInviteSheetProps = ComponentProps<typeof import("./ContactInviteSheets").AcceptInviteSheet>;
type MintedInviteSheetProps = ComponentProps<typeof import("./ContactInviteSheets").MintedInviteSheet>;
type InviteAskSectionProps = ComponentProps<typeof import("./invite-ask").InviteAskSection>;
type CoordinatorChooserProps = ComponentProps<
    typeof import(/* webpackChunkName: "settings" */ "./CoordinatorSheets").CoordinatorChooserSheet
>;
type RoutinesSheetProps = ComponentProps<
    typeof import(/* webpackChunkName: "settings" */ "./CoordinatorSheets").RoutinesSheet
>;
type ChatTasksPaneProps = ComponentProps<typeof import("./tracker/ChatTasksPane").ChatTasksPane>;
type TrackerPaneProps = ComponentProps<typeof import("./tracker/TrackerPane").TrackerPane>;
type TwoFactorSignInProps = ComponentProps<typeof import("./TwoFactorSignIn").TwoFactorSignIn>;
type ForgotPasswordFormProps = ComponentProps<typeof import("./PasswordReset").ForgotPasswordForm>;
type ResetPasswordPageProps = ComponentProps<typeof import("./PasswordReset").ResetPasswordPage>;
type PinDialogProps = ComponentProps<typeof import("./PinDialogs").PinDialog>;
type CommandPaletteProps = ComponentProps<typeof import("./CommandPalette").CommandPalette>;
type MediaBrowserSheetProps = ComponentProps<typeof import("./media-browser").MediaBrowserSheet>;
type PasskeyPromptProps = ComponentProps<typeof import("./PasskeySettings").PasskeyPrompt>;

/** Same as the tasks pane's own: below this width it covers the chat. */
const CHAT_TASKS_OVERLAY_QUERY = "(max-width: 700px)";

const LOAD_FAILED = "Couldn't load this. Check your connection and try again.";

/**
 * While a frame covers the page: Escape closes it, as on the real sheet or pane, and Tab is held,
 * so focus stays on the opener rather than moving to the page behind. The frame takes no focus
 * itself: the real component remembers the element focused when it mounts, to return to on close,
 * and that must still be the opener.
 *
 * `holdTyping` is for a frame opened from the keyboard while a text field has focus: it also
 * keeps every other plain key from reaching that field, so nothing is typed or sent behind the
 * frame. Keys with ⌘ or Ctrl still reach the browser.
 */
function useModalKeys(onClose: () => void, active = true, holdTyping = false): void {
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === "Tab") {
                event.preventDefault();
            } else if (event.key === "Escape") {
                event.preventDefault();
                if (holdTyping) event.stopPropagation();
                onCloseRef.current();
            } else if (holdTyping && !event.metaKey && !event.ctrlKey) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        // Capturing, so a held key is stopped before the focused field's own handlers see it.
        document.addEventListener("keydown", onKeyDown, holdTyping);
        return () => document.removeEventListener("keydown", onKeyDown, holdTyping);
    }, [active, holdTyping]);
}

/** An empty modal sheet in the given classes. */
export function SheetFrame({
    scrimClassName,
    sheetClassName,
    label,
    failed,
    onClose,
    holdTyping = false,
}: {
    scrimClassName: string;
    sheetClassName: string;
    label: string;
    failed: boolean;
    onClose: () => void;
    /** Keep typing from reaching the field behind the frame (see useModalKeys). */
    holdTyping?: boolean;
}): React.ReactElement {
    useModalKeys(onClose, true, holdTyping);
    return createPortal(
        <div
            className={scrimClassName}
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div className={sheetClassName} role="dialog" aria-modal="true" aria-label={label} aria-busy={!failed}>
                {failed ? (
                    <p className="mj_DeferredFailed" role="alert">
                        {LOAD_FAILED}
                    </p>
                ) : null}
            </div>
        </div>,
        document.body,
    );
}

// Settings, contact invites, the Coordinator sheets and the small dialogs further down are all
// preloaded together at idle. Sharing one chunk ("settings") saves repeated bundle overhead and
// keeps code they share, such as the pin sheets' conversation chooser, from shipping twice,
// without moving any of this UI into the initial download.
export const SettingsSheet = deferred<SettingsSheetProps>(
    () => import(/* webpackChunkName: "settings" */ "./SettingsSheet").then((module) => module.SettingsSheet),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_SettingsScrim"
            sheetClassName="mj_SettingsSheet"
            label="Settings"
            failed={failed}
            onClose={props.onClose}
        />
    ),
);

export const CoordinatorChooserSheet = deferred<CoordinatorChooserProps>(
    () =>
        import(/* webpackChunkName: "settings" */ "./CoordinatorSheets").then(
            (module) => module.CoordinatorChooserSheet,
        ),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_UploadConfirm_scrim"
            sheetClassName="mj_UploadConfirm mj_NewSessionSheet mj_PinSheet"
            label="Coordinator"
            failed={failed}
            onClose={props.onClose}
        />
    ),
);

export const RoutinesSheet = deferred<RoutinesSheetProps>(
    () => import(/* webpackChunkName: "settings" */ "./CoordinatorSheets").then((module) => module.RoutinesSheet),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_UploadConfirm_scrim"
            sheetClassName="mj_UploadConfirm mj_NewSessionSheet mj_RoutinesSheet"
            label="Routines"
            failed={failed}
            onClose={props.onClose}
        />
    ),
);

export const ChatTasksPane = deferred<ChatTasksPaneProps>(
    () => import("./tracker/ChatTasksPane").then((module) => module.ChatTasksPane),
    (props, failed) => <ChatTasksFrame close={() => props.client.toggleChatTasks(false)} failed={failed} />,
);

/**
 * The tasks pane's header, with its close button: on a narrow window the pane covers the whole
 * chat, including the button that opened it, so the frame must be closable on its own.
 */
export function ChatTasksFrame({ close, failed }: { close: () => void; failed: boolean }): React.ReactElement {
    // Beside the chat the pane is not modal; covering it (a narrow window) it is.
    const [overlay] = useState(() => window.matchMedia?.(CHAT_TASKS_OVERLAY_QUERY).matches ?? false);
    useModalKeys(close, overlay);
    return (
        <aside className="mj_ChatTasks" aria-label="Tasks and decisions" aria-busy={!failed}>
            <header className="mj_ChatTasks_header">
                <h1 className="mj_ChatTasks_title">Tasks &amp; decisions</h1>
                <button
                    type="button"
                    className="mj_IconButton mj_ChatTasks_close"
                    aria-label="Close tasks and decisions"
                    title="Close"
                    onClick={close}
                >
                    <CloseIcon aria-hidden />
                </button>
            </header>
            {failed ? (
                <p className="mj_DeferredFailed" role="alert">
                    {LOAD_FAILED}
                </p>
            ) : null}
        </aside>
    );
}

export const TrackerPane = deferred<TrackerPaneProps>(
    () => import("./tracker/TrackerPane").then((module) => module.TrackerPane),
    (props, failed) => <TrackerFrame close={() => props.client.closeTrackerView()} failed={failed} />,
);

/** The tracker's top bar, with its close button. */
export function TrackerFrame({ close, failed }: { close: () => void; failed: boolean }): React.ReactElement {
    return (
        <div className="mj_TrackerPane" aria-busy={!failed}>
            <div className="mj_TrackerPane_top">
                <button
                    type="button"
                    className="mj_IconButton mj_TrackerPane_close"
                    aria-label="Close tracker"
                    onClick={close}
                >
                    <CloseIcon />
                </button>
                <h1 className="mj_TrackerPane_title">Tracker</h1>
            </div>
            {failed ? (
                <div className="mj_TrackerEmpty" role="alert">
                    <p className="mj_TrackerEmpty_title">{LOAD_FAILED}</p>
                </div>
            ) : null}
        </div>
    );
}

/**
 * The sign-in screen's code step. Only two-factor accounts reach it, so it stays out of the first
 * download; the screen starts fetching it when the password is submitted.
 */
export const TwoFactorSignIn = deferred<TwoFactorSignInProps>(
    () => import("./TwoFactorSignIn").then((module) => module.TwoFactorSignIn),
    (props, failed) => (
        <div className="mj_LoginForm mj_TwoFactorStep" aria-busy={!failed}>
            {failed ? (
                <div className="mj_Error mj_Login_error" role="alert">
                    {LOAD_FAILED}
                </div>
            ) : (
                <p className="mj_TwoFactorStep_text" role="status">
                    Loading…
                </p>
            )}
            <button className="mj_TwoFactorStep_back" type="button" onClick={() => props.onBack()}>
                Back
            </button>
        </div>
    ),
);

/**
 * The sign-in screen's Forgot password? step. The screen starts fetching it once the server says
 * it sends mail, so it is usually here before the link is pressed.
 */
export const ForgotPasswordForm = deferred<ForgotPasswordFormProps>(
    () => import("./PasswordReset").then((module) => module.ForgotPasswordForm),
    (props, failed) => (
        <div className="mj_LoginForm mj_TwoFactorStep" aria-busy={!failed}>
            {failed ? (
                <div className="mj_Error mj_Login_error" role="alert">
                    {LOAD_FAILED}
                </div>
            ) : (
                <p className="mj_TwoFactorStep_text" role="status">
                    Loading…
                </p>
            )}
            <button className="mj_TwoFactorStep_back" type="button" onClick={() => props.onBack()}>
                Back to sign in
            </button>
        </div>
    ),
);

/** /app/reset-password: only a reset link opens it. */
export const ResetPasswordPage = deferred<ResetPasswordPageProps>(
    () => import("./PasswordReset").then((module) => module.ResetPasswordPage),
    (props, failed) => (
        <div className="mj_Login" aria-busy={!failed}>
            <main className="mj_Login_column">
                <img className="mj_Login_logo" src={props.logo} alt={props.brand} />
                {failed ? (
                    <div className="mj_Error mj_Login_error" role="alert">
                        {LOAD_FAILED}
                    </div>
                ) : (
                    <p className="mj_TwoFactorStep_text" role="status">
                        Loading…
                    </p>
                )}
            </main>
        </div>
    ),
);

export const AcceptInviteSheet = deferred<AcceptInviteSheetProps>(
    () => import("./ContactInviteSheets").then((module) => module.AcceptInviteSheet),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_UploadConfirm_scrim mj_DeviceSheet_scrim"
            sheetClassName="mj_UploadConfirm mj_NewSessionSheet mj_DeviceSheet"
            label="Contact invite"
            failed={failed}
            onClose={props.onClose}
        />
    ),
);

/**
 * The journal hands a minted link over once, so until the sheet's chunk arrives (or if it never
 * does) the frame shows the link as text, and closing it only drops a link already on screen.
 */
export const MintedInviteSheet = deferred<MintedInviteSheetProps>(
    () => import("./ContactInviteSheets").then((module) => module.MintedInviteSheet),
    (props) => <MintedInviteFrame {...props} />,
);

function MintedInviteFrame({ link, onClose }: MintedInviteSheetProps): React.ReactElement {
    useModalKeys(onClose);
    return createPortal(
        <div className="mj_UploadConfirm_scrim mj_DeviceSheet_scrim">
            <div
                className="mj_UploadConfirm mj_NewSessionSheet mj_DeviceSheet"
                role="dialog"
                aria-modal="true"
                aria-label="Invite link"
            >
                <div className="mj_InviteLink">
                    <p className="mj_InviteLink_url" data-invite-link>
                        {link}
                    </p>
                </div>
                <div className="mj_UploadConfirm_actions">
                    <button type="button" className="mj_UploadConfirm_send" onClick={onClose}>
                        Done
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/** An invite ask's buttons on its card: nothing until its chunk arrives. */
export const InviteAskSection = deferred<InviteAskSectionProps>(
    () => import(/* webpackChunkName: "settings" */ "./invite-ask").then((module) => module.InviteAskSection),
    () => null,
);

/** The pin sheets (name a pin, move a pin), opened from a conversation's menu. */
export const PinDialog = deferred<PinDialogProps>(
    () => import(/* webpackChunkName: "settings" */ "./PinDialogs").then((module) => module.PinDialog),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_UploadConfirm_scrim"
            sheetClassName="mj_UploadConfirm mj_NewSessionSheet mj_PinSheet"
            label="Pin"
            failed={failed}
            onClose={props.onClose}
        />
    ),
);

/**
 * The slash-command palette behind its keyboard shortcut. The shortcut leaves focus in the
 * composer, so its frame holds typing: the loaded palette never lets a key through to the draft.
 */
export const CommandPalette = deferred<CommandPaletteProps>(
    () => import(/* webpackChunkName: "settings" */ "./CommandPalette").then((module) => module.CommandPalette),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_UploadConfirm_scrim mj_CommandPalette_scrim"
            sheetClassName="mj_CommandPalette"
            label="Slash commands"
            failed={failed}
            onClose={props.onClose}
            holdTyping
        />
    ),
);

/** A chat's media, files and links. Its opener already renders it in a portal. */
export const MediaBrowserSheet = deferred<MediaBrowserSheetProps>(
    () => import(/* webpackChunkName: "settings" */ "./media-browser").then((module) => module.MediaBrowserSheet),
    (props, failed) => (
        <SheetFrame
            scrimClassName="mj_MediaBrowser_scrim"
            sheetClassName="mj_MediaBrowser"
            label="Media, files and links"
            failed={failed}
            onClose={props.onClose}
        />
    ),
);

/**
 * The line that offers this browser's passkey after a new sign-in. Render it only while the
 * passkey is waiting to be set up on this sign-in, so other sessions never mount it early.
 */
export const PasskeyPrompt = deferred<PasskeyPromptProps>(
    () => import(/* webpackChunkName: "settings" */ "./PasskeySettings").then((module) => module.PasskeyPrompt),
    () => null,
);
