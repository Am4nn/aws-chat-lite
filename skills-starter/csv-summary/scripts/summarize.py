"""Prints a short summary of a CSV file: row count, and per column its empties and simple stats."""
import csv
import statistics
import sys
from collections import Counter


def number(cell):
    try:
        return float(cell)
    except ValueError:
        return None


def main(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    print(f"rows: {len(rows)}")
    if not rows:
        return
    for column in rows[0].keys():
        cells = [(row.get(column) or "").strip() for row in rows]
        filled = [c for c in cells if c]
        numbers = [n for n in map(number, filled) if n is not None]
        line = f"{column}: {len(cells) - len(filled)} empty"
        if filled and len(numbers) == len(filled):
            line += f", number, min {min(numbers):g}, mean {statistics.fmean(numbers):.4g}, max {max(numbers):g}"
        elif filled:
            common = ", ".join(f"{value} ({count})" for value, count in Counter(filled).most_common(3))
            line += f", text, {len(set(filled))} distinct, most common: {common}"
        print(line)


if __name__ == "__main__":
    main(sys.argv[1])
