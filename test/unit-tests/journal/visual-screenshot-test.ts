/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

it("rejects update screenshots on the login screen before opening a browser", () => {
    const result = spawnSync(
        process.execPath,
        [resolve("scripts/visual/shoot-pages.mjs"), "--screen=login", "--update"],
        { cwd: tmpdir(), encoding: "utf8", timeout: 5000 },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("--update requires a signed-in screen.\n");
});
