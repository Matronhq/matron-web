/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// Exercise the real prompt and service worker across deployments in a live browser.
// Run: pnpm test:pwa-update (SW_UPDATE_BROWSER=webkit for WebKit).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import webpack from "webpack";
import { chromium, webkit } from "@playwright/test";

const dir = await mkdtemp(join(tmpdir(), "matron-sw-update-"));
const scope = "/app/";
const hashes = { A: "aaaa1111", B: "bbbb2222", C: "cccc3333" };
let build = "A";
const requests = [];
let release;
const installing = new Promise((resolve) => (release = resolve));
let releaseScript;
const downloading = new Promise((resolve) => (releaseScript = resolve));
let requestedC = false;
let held = false;
let browser;
let server;

try {
    const compiler = webpack({
        mode: "production",
        entry: { main: "./scripts/pwa/update-fixture.tsx", sw: "./src/journal/sw.ts" },
        output: { path: dir, filename: "[name].js" },
        resolve: { extensions: [".tsx", ".ts", ".js"] },
        plugins: [
            new webpack.DefinePlugin({
                "process.env.OFFLINE_SHELL_OFF": JSON.stringify("0"),
                "process.env.PUBLIC_PATH": JSON.stringify(scope),
            }),
        ],
        module: { rules: [{ test: /\.[jt]sx?$/, exclude: /node_modules/, use: "babel-loader" }] },
    });
    await new Promise((resolve, reject) =>
        compiler.run((err, stats) => {
            compiler.close(() => {});
            if (err || stats.hasErrors()) reject(err || new Error(stats.toString({ errors: true })));
            else resolve();
        }),
    );
    const main = await readFile(join(dir, "main.js"), "utf8");
    const sw = await readFile(join(dir, "sw.js"), "utf8");
    const html = (id) =>
        `<!doctype html><head><script defer src="${scope}assets/main.${hashes[id]}.js"></script></head><body><div id="root"></div></body>`;
    server = createServer(async (req, res) => {
        const path = new URL(req.url, "http://localhost").pathname;
        requests.push({ url: req.url, dest: req.headers["sec-fetch-dest"] });
        if (path === scope + "sw.js") {
            const id = build;
            if (id === "C") {
                requestedC = true;
                await downloading;
            }
            res.setHeader("Cache-Control", "no-cache");
            res.setHeader("Content-Type", "application/javascript");
            res.end(
                sw.replace(
                    "self.__MATRON_SHELL__",
                    JSON.stringify({
                        build: id,
                        files: ["./", `assets/main.${hashes[id]}.js`],
                    }),
                ),
            );
        } else if (path.startsWith(scope + "assets/main.")) {
            const id = Object.keys(hashes).find((key) => path.includes(hashes[key]));
            if (id === "B" && !held) {
                held = true;
                await installing;
            }
            res.setHeader("Cache-Control", "public, max-age=3600");
            res.setHeader("Content-Type", "application/javascript");
            res.end(`window.buildId=${JSON.stringify(id)};\n` + main);
        } else {
            // Deliberately cacheable: the probe and the eventual navigation must bypass this.
            res.setHeader("Cache-Control", "public, max-age=3600");
            res.setHeader("Content-Type", "text/html");
            res.end(html(build));
        }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}${scope}`;
    browser = await (process.env.SW_UPDATE_BROWSER === "webkit" ? webkit : chromium).launch();

    async function open(path = "") {
        build = "A";
        const page = await browser.newPage();
        page.on("pageerror", (error) => console.error(error));
        await page.goto(base + path);
        await page.waitForFunction(() => navigator.serviceWorker.controller && window.buildId === "A");
        return page;
    }

    function navigations(page) {
        const urls = [];
        page.on("framenavigated", (frame) => {
            if (frame === page.mainFrame()) urls.push(frame.url());
        });
        return urls;
    }

    async function expectNewBuild(page, urls) {
        await page.waitForFunction(() => window.buildId === "B");
        await page.waitForFunction(async () => {
            const names = await caches.keys();
            return (
                navigator.serviceWorker.controller?.state === "activated" &&
                names.includes("matron-shell-B") &&
                !names.includes("matron-shell-A")
            );
        });
        assert.equal(urls.length, 1, "one tap navigates exactly once");
    }

    const page = await open();
    // Simulate a return to the foreground without navigating or waiting for a timer.
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    build = "B";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByText("New version available").waitFor();
    const deadline = Date.now() + 10000;
    while (!held && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
    assert(held, "the detected update reached the new worker's precache");
    const urls = navigations(page);
    await page.getByRole("button", { name: "Reload" }).click();
    // Even the iOS fallback must wait for the precache to complete.
    await page.waitForTimeout(3200);
    assert.equal(urls.length, 0, "Reload must not navigate during installation");
    release();
    await expectNewBuild(page, urls);
    console.log("PASS: one Reload during a slow installation activates and runs build B");
    await page.close();

    const resumed = await open("section/page");
    await resumed.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    const before = requests.length;
    build = "B";
    const resumedUrls = navigations(resumed);
    await resumed.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await resumed.getByText("New version available").waitFor();
    await resumed.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
    const resumeRequests = requests.slice(before);
    assert(
        resumeRequests.some((r) => r.url.startsWith(scope + "index.html?") && r.dest !== "document"),
        "resume checks fresh app-root HTML without navigation",
    );
    assert(
        resumeRequests.some((r) => r.url === scope + "sw.js"),
        "resume asks for the updated worker",
    );
    await resumed.waitForTimeout(3200);
    assert.equal(await resumed.evaluate(() => window.buildId), "A");
    assert.equal(resumedUrls.length, 0, "no navigation before Reload");
    assert(await resumed.evaluate(async () => (await caches.keys()).includes("matron-shell-A")));
    await resumed.getByRole("button", { name: "Reload" }).click();
    await expectNewBuild(resumed, resumedUrls);
    assert.equal(resumed.url(), base + "section/page", "reload preserves the current route");
    console.log("PASS: persisted pageshow prompts without activation; one Reload reaches B on the same route");
    await resumed.close();

    const newest = await open();
    await newest.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    build = "B";
    await newest.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await newest.getByText("New version available").waitFor();
    await newest.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
    await newest.getByRole("button", { name: "Later" }).click();
    await newest.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    build = "C";
    await newest.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await newest.getByText("New version available").waitFor();
    const newestUrls = navigations(newest);
    await newest.getByRole("button", { name: "Reload" }).click();
    const downloadDeadline = Date.now() + 10000;
    while (!requestedC && Date.now() < downloadDeadline) await new Promise((r) => setTimeout(r, 25));
    assert(requestedC, "the C script request is held before installation");
    await newest.waitForTimeout(500);
    assert.equal(newestUrls.length, 0, "Reload for C must leave B waiting while C downloads");
    assert(await newest.evaluate(async () => (await caches.keys()).includes("matron-shell-A")));
    releaseScript();
    await newest.waitForFunction(() => window.buildId === "C");
    assert.equal(newestUrls.length, 1, "one tap reaches C");
    await newest.context().setOffline(true);
    await newest.reload();
    await newest.waitForFunction(() => window.buildId === "C");
    console.log("PASS: Reload waits for C while B is waiting, and C launches offline");
} finally {
    release?.();
    releaseScript?.();
    await browser?.close();
    server?.close();
    await rm(dir, { recursive: true, force: true });
}
