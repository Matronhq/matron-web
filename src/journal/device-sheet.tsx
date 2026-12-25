/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// Shared dialog primitives, used by Settings, sign-in and contact invites.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SheetHead } from "./sheet-parts";

/** The shared copy of a bare error message for the settings sheets. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong.");

/** Keeps a late answer from touching a sheet that has closed. */
export function useMounted(): React.RefObject<boolean> {
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    return mounted;
}

// ── Sheet shell ──────────────────────────────────────────────────────────────────────────────

/**
 * A modal over the Settings sheet, portalled to <body>. Escape and Tab are taken in the capture
 * phase on window so the Settings sheet underneath (which listens on document) neither closes nor
 * pulls focus back into itself; focus returns to the opener on close.
 */
export function DeviceSheet({
    id,
    title,
    className,
    role = "dialog",
    describedBy,
    onClose,
    onSubmit,
    children,
}: {
    id: string;
    title: string;
    className?: string;
    /** "alertdialog" for a confirmation that interrupts (revoke / sign out). */
    role?: "dialog" | "alertdialog";
    /** The id of the text a screen reader should read with the title. */
    describedBy?: string;
    onClose: () => void;
    onSubmit?: () => void;
    children: React.ReactNode;
}): React.ReactElement {
    const formRef = useRef<HTMLFormElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const form = formRef.current;
        const first = form?.querySelector<HTMLElement>("[data-autofocus]") ?? form;
        first?.focus();
        const onKey = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onCloseRef.current();
                return;
            }
            if (event.key !== "Tab" || !formRef.current) return;
            event.stopPropagation();
            const focusable = [
                ...formRef.current.querySelectorAll<HTMLElement>(
                    "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]",
                ),
            ];
            if (focusable.length === 0) return;
            // The control Tab would leave from, and the one it wraps to (reversed for Shift+Tab).
            const [from, to] = event.shiftKey
                ? [focusable[0], focusable[focusable.length - 1]]
                : [focusable[focusable.length - 1], focusable[0]];
            if (document.activeElement === from || !focusable.includes(document.activeElement as HTMLElement)) {
                event.preventDefault();
                to.focus();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => {
            window.removeEventListener("keydown", onKey, true);
            if (opener?.isConnected) opener.focus();
        };
    }, []);

    return createPortal(
        <div
            className="mj_UploadConfirm_scrim mj_DeviceSheet_scrim"
            role={role}
            aria-modal="true"
            aria-labelledby={id}
            aria-describedby={describedBy}
        >
            <form
                ref={formRef}
                tabIndex={-1}
                className={`mj_UploadConfirm mj_NewSessionSheet mj_DeviceSheet ${className ?? ""}`.trim()}
                onSubmit={(event) => {
                    event.preventDefault();
                    onSubmit?.();
                }}
            >
                <SheetHead id={id} title={title} onClose={onClose} />
                {children}
            </form>
        </div>,
        document.body,
    );
}

type QrFactory = typeof import("qrcode-generator");
let qrFactory: Promise<QrFactory> | undefined;
/** The QR encoder is only needed by this sheet, so it stays out of the app's first download. */
function loadQrFactory(): Promise<QrFactory> {
    qrFactory ??= import("qrcode-generator").then((module) => module.default);
    return qrFactory;
}

/** A QR code as an SVG of dark modules on a light quiet zone (readable in either theme). */
export function QrCode({
    value,
    size = 200,
    label = "Sign-in QR code",
}: {
    value: string;
    size?: number;
    label?: string;
}): React.ReactElement {
    const [factory, setFactory] = useState<QrFactory>();
    useEffect(() => {
        let live = true;
        loadQrFactory().then(
            (loaded) => {
                if (live) setFactory(() => loaded);
            },
            () => {
                // Offline mid-load: the code is shown as text under the QR, which is enough.
                qrFactory = undefined;
            },
        );
        return () => {
            live = false;
        };
    }, []);
    if (!factory) return <span className="mj_QrCode mj_QrCode_pending" style={{ width: size, height: size }} />;
    const qr = factory(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const margin = 2;
    const full = count + margin * 2;
    let path = "";
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
            if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
        }
    }
    return (
        <svg
            className="mj_QrCode"
            viewBox={`0 0 ${full} ${full}`}
            width={size}
            height={size}
            shapeRendering="crispEdges"
            role="img"
            aria-label={label}
        >
            <rect width={full} height={full} fill="#fff" />
            <path d={path} fill="#000" />
        </svg>
    );
}
