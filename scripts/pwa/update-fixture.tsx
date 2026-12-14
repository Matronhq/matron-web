/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import { createRoot } from "react-dom/client";
import { registerAppWorker } from "../../src/journal/app-worker";
import { UpdatePrompt } from "../../src/journal/update-check";

Object.defineProperty(navigator, "standalone", { value: true });
createRoot(document.getElementById("root")!).render(<UpdatePrompt />);
registerAppWorker({
    serviceWorker: navigator.serviceWorker,
    publicPath: process.env.PUBLIC_PATH!,
    production: true,
    standalone: true,
    pageUrl: location.href,
});
