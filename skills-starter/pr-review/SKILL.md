---
name: pr-review
description: Review a GitHub pull request against a short checklist and post the findings as one review comment.
requires: [github]
---
# PR review

Use this when someone asks you to review a pull request.

1. Read the pull request: its description, the changed files and the diff.
2. Go through `checklist.md` (read it with skill_read) and note every item the change fails, with the file and line.
3. Write one review comment:
   - a one-line verdict first: **Looks good**, **Small fixes** or **Needs changes**;
   - then the findings, most important first, each with where it is and what to change;
   - skip items that pass. Don't pad the review with praise or a summary of the diff.
4. Post it on the pull request, or in the thread if you can't post on GitHub.

Keep it short: a reviewer's time is the cost. If the diff is too big to review well, say so and review the riskiest files.
