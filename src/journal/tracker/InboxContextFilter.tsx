/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CloseIcon, ProjectsIcon } from "../icons";
import { useFocusTrap } from "../use-focus-trap";
import { ALL, UNCLASSIFIED, contextChoice, type ContextChoice, type InboxContext } from "./inbox-context";

interface FilterProps {
    context: InboxContext | null;
    selection: string;
    counts: ReadonlyMap<string, number> | null;
    partial: boolean;
    onSelect: (key: string) => void;
}

function Choices({
    context,
    selection,
    counts,
    partial,
    onSelect,
    anchor,
    onClose,
}: FilterProps & { anchor: HTMLButtonElement; onClose: () => void }): React.ReactElement {
    const dialog = useRef<HTMLDivElement>(null);
    useFocusTrap(dialog);
    const topmost = (): boolean => [...document.querySelectorAll('[aria-modal="true"]')].pop() === dialog.current;
    useLayoutEffect(() => {
        const root = dialog.current;
        if (topmost() && root && !root.contains(document.activeElement)) root.querySelector("button")?.focus();
    }, [context]);
    useEffect(() => {
        const escape = (event: KeyboardEvent): void => {
            if (event.key === "Escape" && topmost()) {
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }
        };
        document.addEventListener("keydown", escape, true);
        return () => document.removeEventListener("keydown", escape, true);
    }, [onClose]);
    const [position, setPosition] = useState(() => anchor.getBoundingClientRect());
    useEffect(() => {
        const update = (): void => setPosition(anchor.getBoundingClientRect());
        window.addEventListener("resize", update);
        window.addEventListener("scroll", update, true);
        return () => {
            window.removeEventListener("resize", update);
            window.removeEventListener("scroll", update, true);
        };
    }, [anchor]);
    const row = (choice: ContextChoice, group?: "person" | "space"): React.ReactElement => {
        const count = counts ? `${counts.get(choice.key) ?? 0}${partial ? "+" : ""}` : "—";
        return (
            <button
                key={choice.key}
                type="button"
                className="mj_InboxContext_choice"
                aria-label={`${choice.name}, ${count}`}
                aria-pressed={selection === choice.key}
                onClick={() => {
                    onSelect(choice.key);
                    onClose();
                }}
            >
                {group ? (
                    <span className={`mj_InboxContext_avatar mj_InboxContext_avatar_${group}`} aria-hidden="true">
                        {group === "person" ? choice.name.charAt(0).toUpperCase() : <ProjectsIcon />}
                    </span>
                ) : null}
                <span className="mj_InboxContext_name">{choice.name}</span>
                <span className="mj_InboxContext_count">{count}</span>
                <span className="mj_InboxContext_check" aria-hidden="true" />
            </button>
        );
    };
    return createPortal(
        <div className="mj_InboxContext_scrim" onClick={onClose}>
            <div
                ref={dialog}
                className="mj_InboxContext_dialog"
                style={
                    {
                        "--filter-top": `${position.bottom + 6}px`,
                        "--filter-right": `${Math.max(8, window.innerWidth - position.right)}px`,
                    } as React.CSSProperties
                }
                role="dialog"
                aria-modal="true"
                aria-label="Filter For you"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="mj_InboxContext_heading">
                    <strong>Filter</strong>
                    <button className="mj_IconButton" type="button" aria-label="Close filter" onClick={onClose}>
                        <CloseIcon />
                    </button>
                </div>
                {row({ key: ALL, name: "All" })}
                {context ? (
                    <>
                        {context.people.length ? (
                            <div className="mj_InboxContext_group" role="group" aria-label="People">
                                <div className="mj_InboxContext_groupTitle">People</div>
                                {context.people.map((choice) => row(choice, "person"))}
                            </div>
                        ) : null}
                        {context.spaces.length ? (
                            <div className="mj_InboxContext_group" role="group" aria-label="Spaces">
                                <div className="mj_InboxContext_groupTitle">Spaces</div>
                                {context.spaces.map((choice) => row(choice, "space"))}
                            </div>
                        ) : null}
                        <div className="mj_InboxContext_group">{row({ key: UNCLASSIFIED, name: "Unclassified" })}</div>
                    </>
                ) : (
                    <p className="mj_InboxContext_unavailable">People and spaces are unavailable. Showing all items.</p>
                )}
            </div>
        </div>,
        document.body,
    );
}

export function InboxContextFilter(
    props: FilterProps & { open: boolean; setOpen: (open: boolean) => void },
): React.ReactElement {
    const button = useRef<HTMLButtonElement>(null);
    const { open, setOpen } = props;
    const active = props.selection !== ALL;
    const name = contextChoice(props.context, props.selection)?.name ?? "Unclassified";
    return (
        <>
            <button
                ref={button}
                type="button"
                className={`mj_IconButton mj_InboxContext_button${active ? " mj_InboxContext_button_active" : ""}`}
                aria-label={active ? `Filter For you: ${name}` : "Filter For you"}
                title={active ? `Filter: ${name}` : "Filter For you"}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => {
                    button.current?.focus();
                    setOpen(!open);
                }}
            >
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    aria-hidden="true"
                >
                    <path d="M4 6h16M7 12h10M10 18h4" />
                </svg>
            </button>
            {open && button.current ? (
                <Choices {...props} anchor={button.current} onClose={() => setOpen(false)} />
            ) : null}
        </>
    );
}
