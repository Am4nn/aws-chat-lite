---
name: csv-summary
description: Summarize a CSV file from the room's files - row count, columns, and simple stats per column - by running a small script in the sandbox.
requires: [sandbox]
---
# CSV summary

Use this when someone asks what is in a CSV file, or for a quick overview of one.

1. Find the file in the room's files.
2. Run the script that comes with this skill in the sandbox:
   `python3 .skills/csv-summary/scripts/summarize.py <path-to-file.csv>`
3. It prints the row count and, per column, the type it looks like, how many cells are empty, and either the
   min / mean / max (numbers) or the most common values (text).
4. Reply with what matters in plain words: what the data seems to be, anything odd (empty columns, mixed types,
   outliers), and the stats as a small table. Don't paste the script's output as it is.
