/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * The head and the Escape handling every sheet shares. They live apart from the sheets themselves
 * so code in the first download can use them without pulling a whole sheet in with them.
 */

import React, { useEffect, useRef } from "react";

import { CloseIcon } from "./icons";

export function SheetHead({
    id,
    title,
    onClose,
}: {
    id: string;
    title: string;
    onClose: () => void;
}): React.ReactElement {
    return (
        <div className="mj_NewSessionSheet_head">
            <h2 className="mj_UploadConfirm_title" id={id}>
                {title}
            </h2>
            <button type="button" className="mj_NewSessionSheet_close" aria-label="Close" onClick={onClose}>
                <CloseIcon width="16" height="16" strokeWidth="2" />
            </button>
        </div>
    );
}

/** Escape closes the sheet; the mounted flag keeps a late response from touching an unmounted sheet. */
export function useSheetLifecycle(onClose: () => void): React.RefObject<boolean> {
    const mountedRef = useRef(true);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    useEffect(() => {
        mountedRef.current = true;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            onCloseRef.current();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => {
            mountedRef.current = false;
            document.removeEventListener("keydown", onKeyDown);
        };
    }, []);
    return mountedRef;
}
