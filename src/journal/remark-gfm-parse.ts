/*
Copyright 2026 Matron Contributors.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * GitHub-flavoured Markdown (autolinks, footnotes, strikethrough, tables, task lists) for the
 * parser only. remark-gfm registers the same two extensions plus a third that writes Markdown
 * back out; the app only ever reads Markdown, and that third one cannot be tree-shaken away.
 */

import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import type { Processor } from "unified";

export default function remarkGfmParse(this: Processor): void {
    const data = this.data();
    (data.micromarkExtensions ??= []).push(gfm());
    (data.fromMarkdownExtensions ??= []).push(gfmFromMarkdown());
}
