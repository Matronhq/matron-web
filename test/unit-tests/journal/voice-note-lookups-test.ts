/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type MediaTranscriptResponse, VoiceNoteLookups } from "../../../src/journal/voice-note-lookups";

interface Call {
    blobRef: string;
    wait: number;
    resolve: (response: MediaTranscriptResponse) => void;
    reject: (error: unknown) => void;
}

function harness(options = { maxInFlight: 3, rounds: 3, waitSeconds: 20 }) {
    const calls: Call[] = [];
    const lookups = new VoiceNoteLookups(
        (blobRef, wait) =>
            new Promise<MediaTranscriptResponse>((resolve, reject) => calls.push({ blobRef, wait, resolve, reject })),
        options,
    );
    return { calls, lookups };
}

const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe("VoiceNoteLookups", () => {
    it("asks once per blob and remembers the words", async () => {
        const { calls, lookups } = harness();
        const listener = jest.fn();
        lookups.subscribe(listener);
        lookups.request("a");
        lookups.request("a");
        expect(calls.map((call) => [call.blobRef, call.wait])).toEqual([["a", 0]]);
        expect(lookups.get("a")).toEqual({ state: "asking" });
        calls[0].resolve({ status: "done", transcript: " hello " });
        await flush();
        expect(lookups.get("a")).toEqual({ state: "words", words: "hello" });
        expect(listener).toHaveBeenCalled();
        lookups.request("a");
        expect(calls).toHaveLength(1);
    });

    it("asks about at most a few blobs at a time", async () => {
        const { calls, lookups } = harness();
        for (const ref of ["a", "b", "c", "d", "e"]) lookups.request(ref);
        expect(calls.map((call) => call.blobRef)).toEqual(["a", "b", "c"]);
        calls[0].resolve({ status: "none" });
        await flush();
        expect(calls.map((call) => call.blobRef)).toEqual(["a", "b", "c", "d"]);
        expect(lookups.get("a")).toEqual({ state: "none" });
    });

    it("long-polls while the journal is transcribing, then gives up quietly", async () => {
        const { calls, lookups } = harness();
        lookups.request("a");
        calls[0].resolve({ status: "pending" });
        await flush();
        expect(lookups.get("a")).toEqual({ state: "transcribing" });
        expect(calls[1].wait).toBe(20);
        calls[1].resolve({ status: "pending" });
        await flush();
        calls[2].resolve({ status: "pending" });
        await flush();
        expect(calls).toHaveLength(3);
        expect(lookups.get("a")).toEqual({ state: "none" });
    });

    it("shows nothing for failures, errors and empty words", async () => {
        const { calls, lookups } = harness();
        lookups.request("failed");
        lookups.request("error");
        lookups.request("empty");
        calls[0].resolve({ status: "failed" });
        calls[1].reject(new Error("404"));
        calls[2].resolve({ status: "done", transcript: "  " });
        await flush();
        expect(lookups.get("failed")).toEqual({ state: "none" });
        expect(lookups.get("error")).toEqual({ state: "none" });
        expect(lookups.get("empty")).toEqual({ state: "none" });
    });

    it("drops answers that arrive after clear()", async () => {
        const { calls, lookups } = harness();
        lookups.request("a");
        lookups.clear();
        calls[0].resolve({ status: "done", transcript: "stale" });
        await flush();
        expect(lookups.get("a")).toBeUndefined();
    });
});
