/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

it("does not force Settings into the password-submit and invite chunks", () => {
    // Load the actual ESM production config in Node, not the Jest/Babel module transform.
    // A renamed group with the same broad match is also a regression.
    expect(() =>
        execFileSync(
            process.execPath,
            [
                "--input-type=module",
                "-e",
                `
                import assert from "node:assert/strict";
                import config from "./webpack.config.mjs";
                const groups = config({}, { mode: "production" }).optimization.splitChunks.cacheGroups;
                assert(!groups.account);
                for (const { test } of Object.values(groups)) {
                    if (!(test instanceof RegExp)) continue;
                    const matches = file => test.test("src/journal/" + file + ".tsx");
                    if (["SettingsSheet", "PeopleSettings", "DevicesSettings", "TwoFactor"].some(matches)) {
                        assert(!["TwoFactorSignIn", "ContactInviteSheets", "invite-ask"].some(matches));
                    }
                }
            `,
            ],
            { cwd: resolve(__dirname, "../../..") },
        ),
    ).not.toThrow();
});
