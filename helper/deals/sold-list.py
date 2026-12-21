"""Reads the "All Sold" tab of the team's sold list and prints its lines as JSON (UTF-8), for helper/deals/closings.js.

    python -I helper/deals/sold-list.py "<workbook>"

It opens the workbook read-only, reads that one tab and nothing else, and saves nothing. "#" is the house number. A
number typed as 12.0 reads as 12, and a zip is padded back to five digits. What is wrong with a line is decided in
closings.js, not here.

Exit codes: 3 the tab or one of its eight headings is not there, 4 no openpyxl, 1 anything else. An error prints no
text of the workbook.
"""
import datetime
import json
import sys

TAB = "All Sold"
HEADINGS = {"#": "no", "Street": "street", "Unit": "unit", "City": "city", "State": "state", "Zip": "zip",
            "Contract Price": "price", "Closing Date": "closed"}


def text(v):
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = " ".join(str(v).split())
    return s or None


def day(v):
    if isinstance(v, datetime.datetime):
        return v.date().isoformat()
    return v.isoformat() if isinstance(v, datetime.date) else None


def main(path):
    try:
        import openpyxl
    except ImportError:
        return 4
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    if TAB not in book.sheetnames:
        return 3
    rows = book[TAB].iter_rows(values_only=True)
    where, at = None, 0
    for cells in rows:   # the headings are on the first row that holds a "#" and a "Street"
        at += 1
        names = [text(c) for c in cells]
        if "#" in names and "Street" in names:
            where = {HEADINGS[n]: i for i, n in reversed(list(enumerate(names))) if n in HEADINGS}
            break
        if at >= 10:
            break
    if not where or len(where) != len(HEADINGS):
        return 3
    out = []
    for cells in rows:
        at += 1
        v = {k: cells[i] if i < len(cells) else None for k, i in where.items()}
        if all(text(x) is None for x in v.values()):
            continue
        zip_code = text(v["zip"])
        price = v["price"]
        out.append({
            "row": at, "no": text(v["no"]), "street": text(v["street"]), "unit": text(v["unit"]), "city": text(v["city"]),
            "state": text(v["state"]), "zip": zip_code.zfill(5) if zip_code and zip_code.isdigit() else zip_code,
            "price": price if isinstance(price, (int, float)) and not isinstance(price, bool) else None, "closed": day(v["closed"])})
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(out, sys.stdout)
    return 0


if __name__ == "__main__":
    try:
        code = main(sys.argv[1])
    except Exception:
        code = 1
    sys.exit(code)
