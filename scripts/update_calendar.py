#!/usr/bin/env python3
"""Refresh the GB and Ireland upcoming-meets calendar JSON files.

Reads live governing-body calendars and writes:
- calendar/meets.json for the GB /calendar/ page (England, Wales, Scotland)
- ireland-calendar/meets.json for /ireland-calendar/ (Swim Ireland, Swim Ulster
  and the Leinster, Munster and Connacht regions)

No personal names or contact details are stored.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from http.cookiejar import CookieJar
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "calendar" / "meets.json"
IRELAND_OUT = ROOT / "ireland-calendar" / "meets.json"
IRELAND_REGIONAL_SEED = Path(__file__).resolve().parent / "ireland_regional_meets.json"
GB_NATIONS = {"England", "Wales", "Scotland"}
IRELAND_NATIONS = {"Ireland", "Northern Ireland"}
PROVINCE_KEYS = {
    "National": "national",
    "Ulster": "ulster",
    "Leinster": "leinster",
    "Munster": "munster",
    "Connacht": "connacht",
}
IRELAND_LEVEL_ORDER = [
    "level-3",
    "level-2",
    "level-1",
    "aspiring-champions",
    "future-challenger",
    "championships",
]
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

LICENSED_LIST = "https://www.swimmingresults.org/licensed_meets/"
LICENSED_MEET = "https://www.swimmingresults.org/licensed_meets/meet.php?meet={meet_id}"
ULSTER_COMPETITIONS = "https://www.swimulster.com/competitions/"
ULSTER_HOME = "https://www.swimulster.com/"
SWIM_IRELAND_INFO = "https://swimireland.ie/competitions-events/competition-information-2/"
SWIM_IRELAND_CALENDAR = "https://swimireland.ie/competitions-events/calendar/"
SWIM_IRELAND_FRAMEWORK = (
    "https://swimireland.ie/wp-content/uploads/sites/2/2026/09/"
    "2026-2027-Swim-Ireland-Competition-Framework-Pathway.pdf"
)
SWIM_WALES_EVENTS = "https://www.swimwales.org/events/"
SWIM_WALES_JUSTGO = (
    "https://swimwales.justgo.com/weblets/Load/Events/"
    "64728f3b-1e94-44fc-8217-e70f15953221/browse"
)
SCOTTISH_CALENDAR = "https://www.scottishswimming.com/events/events-calendar"
SCOTTISH_PAGES = [
    {
        "url": "https://www.scottishswimming.com/our-sports/diving/events/scottish-diving-championship",
        "discipline": "diving",
        "course_key": "other",
        "course": "Diving",
    },
    {
        "url": "https://www.scottishswimming.com/our-sports/swimming/events/scottish-national-age-group-championships",
        "discipline": "swimming",
        "course_key": "lcm",
        "course": "50m LCM",
    },
]
SCOTTISH_SNAGS_PDF = (
    "https://ocs-sport.ams3.digitaloceanspaces.com/scotswim-full/2026/10/23193032/SNAGS-Meet-Info-2027-.pdf"
)

ENGLAND_REGIONS = {
    "ER": "East",
    "EM": "East Midlands",
    "LR": "London",
    "NE": "North East",
    "NW": "North West",
    "SE": "South East",
    "SW": "South West",
    "WM": "West Midlands",
}
REGION_KEYS = {
    "East": "east",
    "East Midlands": "east-midlands",
    "East Midland": "east-midlands",
    "London": "london",
    "North East": "north-east",
    "North West": "north-west",
    "South East": "south-east",
    "South West": "south-west",
    "West Midlands": "west-midlands",
    "Wales": "wales",
    "Scotland": "scotland",
    "Northern Ireland": "northern-ireland",
    "Ireland": "ireland",
}

MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
MONTH_NAMES = {
    "January": 1, "February": 2, "March": 3, "April": 4, "May": 5, "June": 6,
    "July": 7, "August": 8, "September": 9, "October": 10, "November": 11, "December": 12,
}

SKIP_ULSTER = re.compile(
    r"\b(conference|agm|officials conference)\b", re.I
)
IRISH_NATIONAL_ON_ULSTER = re.compile(
    r"irish winter|irish open|irish minor schools|irish schools interprovincial|"
    r"irish summer national|mccullagh international",
    re.I,
)


class FetchError(Exception):
    pass


def log(message: str) -> None:
    print(message, file=sys.stderr)


def opener() -> urllib.request.OpenerDirector:
    jar = CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


HTTP = opener()


def fetch(url: str, timeout: int = 40, accept: str = "*/*") -> tuple[bytes, str]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": accept,
            "Accept-Language": "en-GB,en;q=0.9",
        },
    )
    try:
        with HTTP.open(req, timeout=timeout) as resp:
            return resp.read(), resp.headers.get_content_type()
    except urllib.error.HTTPError as exc:
        raise FetchError(f"{url} returned HTTP {exc.code}") from exc
    except Exception as exc:  # noqa: BLE001
        raise FetchError(f"{url} failed: {exc}") from exc


def fetch_text(url: str, timeout: int = 40) -> str:
    body, _ = fetch(url, timeout=timeout, accept="text/html,application/xhtml+xml")
    return body.decode("utf-8", "replace")


def chrome_dump(url: str, timeout: int = 90) -> str:
    chrome = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
    if not chrome:
        raise FetchError("Chrome is not available for JavaScript pages")
    cmd = [
        chrome, "--headless=new", "--disable-gpu", "--no-sandbox",
        "--virtual-time-budget=20000", "--dump-dom", url,
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)
        html_text = proc.stdout.decode("utf-8", "replace")
    except subprocess.TimeoutExpired as exc:
        html_text = (exc.stdout or b"").decode("utf-8", "replace")
        if len(html_text) < 500:
            raise FetchError(f"Chrome timed out loading {url}") from exc
    if len(html_text) < 500:
        raise FetchError(f"Chrome returned an empty page for {url}")
    return html_text


def visible_lines(page_html: str) -> list[str]:
    text = re.sub(r"<script[\s\S]*?</script>", " ", page_html, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "\n", text)
    text = html.unescape(text)
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    return [line for line in lines if line]


def parse_iso(value: str) -> dt.date:
    return dt.date.fromisoformat(value)


def month_number(token: str) -> int:
    key = token.strip(".").lower()
    if key not in MONTHS:
        raise ValueError(f"Unknown month {token}")
    return MONTHS[key]


def slug(value: str) -> str:
    value = html.unescape(value).lower()
    value = re.sub(r"[^a-z0-9]+", "-", value).strip("-")
    return value[:80] or "meet"


def repair_mojibake(value: str) -> str:
    if not value or ("Ã" not in value and "â€" not in value and "Â" not in value):
        return value
    for encoding in ("latin-1", "cp1252"):
        try:
            repaired = value.encode(encoding).decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            continue
        if repaired:
            return repaired
    return value


def clean_text(value: str) -> str:
    value = html.unescape(value or "")
    value = repair_mojibake(value)
    value = value.replace("\xa0", " ")
    return re.sub(r"\s+", " ", value).strip()


def course_fields(raw: str) -> tuple[str, str]:
    text = (raw or "").lower()
    if "div" in text:
        return "Diving", "other"
    if "open water" in text or "open-water" in text:
        return "Open water", "other"
    if "50" in text or "long" in text or "lcm" in text:
        return "50m LCM", "lcm"
    if "25" in text or "short" in text or "scm" in text:
        return "25m SCM", "scm"
    return "Other", "other"


def level_fields(level_text: str, category: str = "", name: str = "") -> tuple[str, list[str]]:
    blob = f"{level_text} {category} {name}".lower()
    keys: list[str] = []
    label = clean_text(level_text) or "Unspecified"
    national_name = name.lower()
    looks_national = (
        category.lower() == "national"
        or re.search(r"\bnational championships?\b", national_name)
        or re.search(r"irish (open|minor|schools|summer|national)", national_name)
        or "scottish national" in national_name
        or "mccullagh" in national_name
    )
    if looks_national and "non national" not in national_name and "non-national" not in national_name:
        keys.append("national")
        if label == "Unspecified" or str(label).lower().startswith("level"):
            label = "National"
    if "regional" in blob:
        keys.append("regional")
    for n in ("1", "2", "3", "4"):
        if re.search(rf"\blevel\s*{n}\b", blob) or re.search(rf"\b{n}[a-z]{{2}}\d", blob):
            keys.append(f"level-{n}")
            if not label.lower().startswith("level") and label in ("Unspecified", "National", "Regional"):
                label = f"Level {n}"
            elif label == "Unspecified":
                label = f"Level {n}"
    if re.search(r"county|club|development|gala|time trial|league|novice", blob):
        keys.append("county-club-development")
    if not keys:
        if "championship" in blob:
            keys.append("regional")
        else:
            keys.append("county-club-development")
    # Keep a readable primary label.
    if "national" in keys and "level-" not in "".join(keys):
        label = "National"
    elif label == "Unspecified" and keys:
        label = {
            "national": "National",
            "regional": "Regional",
            "level-1": "Level 1",
            "level-2": "Level 2",
            "level-3": "Level 3",
            "level-4": "Level 4",
            "county-club-development": "County / Club / Development",
        }.get(keys[0], label)
    # Unique, stable order
    order = ["national", "regional", "level-1", "level-2", "level-3", "level-4", "county-club-development"]
    keys = [key for key in order if key in keys]
    return label, keys


def meet_record(**kwargs) -> dict:
    start = kwargs["start"]
    end = kwargs.get("end") or start
    course, course_key = course_fields(kwargs.get("course") or "")
    if kwargs.get("course_key"):
        course_key = kwargs["course_key"]
        course = kwargs.get("course") or course
    level, level_keys = level_fields(
        kwargs.get("level") or "",
        kwargs.get("category") or "",
        kwargs.get("name") or "",
    )
    if kwargs.get("level_keys"):
        level_keys = kwargs["level_keys"]
    nation = kwargs["nation"]
    region = kwargs.get("region") or nation
    return {
        "id": kwargs["id"],
        "name": clean_text(kwargs["name"]),
        "start": start,
        "end": end,
        "venue": clean_text(kwargs.get("venue") or ""),
        "promoter": clean_text(kwargs.get("promoter") or ""),
        "nation": nation,
        "region": region,
        "region_key": REGION_KEYS.get(region, slug(region)),
        "level": level,
        "level_keys": level_keys,
        "course": course,
        "course_key": course_key,
        "discipline": kwargs.get("discipline") or "swimming",
        "license": clean_text(kwargs.get("license") or ""),
        "url": kwargs["url"],
        "source": kwargs["source"],
        "category": clean_text(kwargs.get("category") or ""),
    }


def parse_licensed_date(block: str) -> str | None:
    day = re.search(r'class="cl-date">(\d+)', block)
    month_year = re.search(r'class="cl-month-year">([^<]+)', block)
    if not day or not month_year:
        return None
    parts = month_year.group(1).split()
    if len(parts) != 2:
        return None
    month = month_number(parts[0])
    year = int(parts[1])
    return dt.date(year, month, int(day.group(1))).isoformat()


def parse_licensed_listing(page_html: str) -> tuple[list[dict], int, int]:
    rows = []
    for block in re.findall(r"<tr[^>]*>[\s\S]*?</tr>", page_html):
        link = re.search(r'href="meet\.php\?meet=(\d+)[^"]*"[^>]*>([^<]+)', block)
        if not link:
            continue
        start = parse_licensed_date(block)
        if not start:
            continue
        raw_name = clean_text(link.group(2))
        license_no = ""
        name = raw_name
        lic = re.search(r"\s+-\s+([0-9][A-Z]{2}\d+)\s*$", raw_name)
        if lic:
            license_no = lic.group(1)
            name = raw_name[: lic.start()].strip()
        type_html = re.search(r'class="cl-event-type">([\s\S]*?)</span>', block)
        bits = []
        if type_html:
            bits = [clean_text(part) for part in re.split(r"<br\s*/?>", type_html.group(1)) if clean_text(part)]
        region_label = bits[0] if bits else ""
        course_label = bits[1] if len(bits) > 1 else ""
        level_label = bits[2] if len(bits) > 2 else ""
        category = bits[3] if len(bits) > 3 else ""
        region = region_label.replace(" Region", "").replace("East Midland", "East Midlands")
        nation = "Wales" if region == "Wales" or license_no[1:3] == "WL" else "England"
        if region == "Scotland" or license_no[1:3] == "SS":
            nation = "Scotland"
        rows.append({
            "meet_id": link.group(1),
            "name": name,
            "start": start,
            "license": license_no,
            "region": region,
            "nation": nation,
            "course": course_label,
            "level": f"Level {level_label}" if level_label.isdigit() else level_label,
            "category": category,
        })
    page_info = re.search(r"Page\s+(\d+)\s+of\s+(\d+)", page_html)
    current = int(page_info.group(1)) if page_info else 1
    total = int(page_info.group(2)) if page_info else 1
    return rows, current, total


def parse_meet_detail(page_html: str) -> dict:
    dates = re.findall(
        r'class="cl-event-date[^"]*"[^>]*>[\s\S]*?class="cl-date">(\d+)[\s\S]*?class="cl-month-year">([^<]+)',
        page_html,
    )
    start = end = None
    if dates:
        def to_iso(pair):
            day, month_year = pair
            parts = month_year.split()
            return dt.date(int(parts[1]), month_number(parts[0]), int(day)).isoformat()
        start = to_iso(dates[0])
        end = to_iso(dates[-1])
    fields = dict(re.findall(r"<dt>([^<:]+):</dt>\s*<dd>([^<]*)</dd>", page_html))
    title = re.search(r"<h2>([^<]+)</h2>", page_html)
    return {
        "name": clean_text(title.group(1)) if title else "",
        "start": start,
        "end": end,
        "license": clean_text(fields.get("Number", "")),
        "region": clean_text(fields.get("Region", "")).replace("East Midland", "East Midlands"),
        "course": clean_text(fields.get("Course", "")),
        "venue": clean_text(fields.get("Town/City", "")),
        "level": clean_text(fields.get("Level", "")),
    }


def fetch_licensed_meets(status: dict) -> list[dict]:
    listing: list[dict] = []
    seen = set()

    def ingest_query(region: str) -> None:
        page = 1
        total_pages = 1
        while page <= total_pages and page <= 30:
            url = f"{LICENSED_LIST}?page={page}&region={region}&level=P&month=P&year=P"
            page_html = fetch_text(url)
            rows, current, total_pages = parse_licensed_listing(page_html)
            if current != page and page > 1:
                break
            added = 0
            for row in rows:
                if row["meet_id"] in seen:
                    continue
                seen.add(row["meet_id"])
                listing.append(row)
                added += 1
            log(f"Licensed meets region {region} page {page}/{total_pages}: {len(rows)} rows, {added} new")
            page += 1
            time.sleep(0.12)

    ingest_query("P")
    for region in list(ENGLAND_REGIONS) + ["WL"]:
        ingest_query(region)
    if not listing:
        raise FetchError("Licensed meets listing returned no rows")

    def load_detail(row: dict) -> dict:
        detail = {}
        try:
            detail = parse_meet_detail(fetch_text(LICENSED_MEET.format(meet_id=row["meet_id"]), timeout=30))
        except FetchError as exc:
            log(f"Detail failed for meet {row['meet_id']}: {exc}")
        start = detail.get("start") or row["start"]
        end = detail.get("end") or start
        region = detail.get("region") or row["region"]
        level_raw = detail.get("level") or row["level"]
        level = f"Level {level_raw}" if str(level_raw).isdigit() else (level_raw or row["level"])
        if row["category"] and row["category"].lower() == "national":
            level = "National"
        course = detail.get("course") or row["course"]
        name = detail.get("name") or row["name"]
        license_no = detail.get("license") or row["license"]
        nation = row["nation"]
        if region == "Wales":
            nation = "Wales"
        return meet_record(
            id=f"licensed-{row['meet_id']}",
            name=name,
            start=start,
            end=end,
            venue=detail.get("venue") or "",
            promoter="",
            nation=nation,
            region=region or nation,
            level=level,
            category=row["category"],
            course=course,
            license=license_no,
            url=LICENSED_MEET.format(meet_id=row["meet_id"]),
            source="England & Wales licensed meets",
        )

    meets = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for item in pool.map(load_detail, listing):
            meets.append(item)
    status["ok"] = True
    status["count"] = len(meets)
    status["detail"] = f"{len(meets)} licensed meets from swimmingresults.org"
    return meets


def find_ulster_pdf_url() -> str:
    page = fetch_text(ULSTER_COMPETITIONS)
    links = re.findall(r'href="(https://www\.swimulster\.com/wp-content/uploads/[^"]+Competition-Calendar[^"]+\.pdf)"', page, re.I)
    if not links:
        links = re.findall(r'href="([^"]+Competition-Calendar[^"]+\.pdf)"', page, re.I)
    if not links:
        raise FetchError("Swim Ulster competitions page did not list a calendar PDF")
    return urllib.parse.urljoin(ULSTER_COMPETITIONS, links[0])


def parse_ulster_pdf(pdf_path: Path) -> list[dict]:
    if not shutil.which("pdftotext") or not shutil.which("pdftoppm"):
        raise FetchError("pdftotext and pdftoppm are required to parse the Swim Ulster calendar PDF")
    try:
        from PIL import Image
    except ImportError as exc:
        raise FetchError("Pillow is required to parse the Swim Ulster calendar PDF") from exc

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        subprocess.check_call(["pdftotext", "-bbox", str(pdf_path), str(tmp_path / "bbox.html")])
        subprocess.check_call(["pdftoppm", "-png", "-r", "160", str(pdf_path), str(tmp_path / "page")])
        raw = (tmp_path / "bbox.html").read_text(encoding="utf-8", errors="replace")
        image_path = next(tmp_path.glob("page*.png"))
        words = []
        for match in re.finditer(
            r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>',
            raw,
        ):
            words.append({
                "x0": float(match.group(1)),
                "y0": float(match.group(2)),
                "x1": float(match.group(3)),
                "y1": float(match.group(4)),
                "t": html.unescape(match.group(5)),
            })
        page_box = re.search(r'<page width="([\d.]+)" height="([\d.]+)"', raw)
        if not page_box:
            raise FetchError("Could not read Swim Ulster PDF page size")
        page_w = float(page_box.group(1))
        page_h = float(page_box.group(2))
        image = Image.open(image_path).convert("RGB")
        width, height = image.size
        pix = image.load()
        scale_x = width / page_w
        scale_y = height / page_h

        sample_ys = list(range(int(430 * scale_y), min(height - 5, int(520 * scale_y)), 3))
        vline = []
        for x in range(int(300 * scale_x), width - 4):
            hits = 0
            for y in sample_ys:
                r, g, b = pix[x, y]
                if r < 200 and abs(r - g) < 12 and abs(g - b) < 12:
                    hits += 1
            if hits > 12:
                vline.append(x)
        if len(vline) < 20:
            raise FetchError("Could not detect the Swim Ulster calendar grid")
        columns = []
        start = prev = vline[0]
        for x in vline[1:]:
            if x <= prev + 2:
                prev = x
            else:
                columns.append((start + prev) // 2)
                start = prev = x
        columns.append((start + prev) // 2)

        headers = []
        for i, word in enumerate(words):
            if word["t"] in MONTH_NAMES and i + 1 < len(words) and words[i + 1]["t"] in ("2026", "2027"):
                if abs(words[i + 1]["y0"] - word["y0"]) < 2:
                    headers.append((MONTH_NAMES[word["t"]], int(words[i + 1]["t"]), word["y0"]))
        if len(headers) < 8:
            raise FetchError("Could not read month headers from the Swim Ulster PDF")

        def dates_for_month(header_y: float) -> dict[int, int]:
            mapping = {}
            for word in words:
                if word["x0"] > 300 and abs(word["y0"] - header_y) < 3 and word["t"].isdigit():
                    day = int(word["t"])
                    if not 1 <= day <= 31:
                        continue
                    cx = ((word["x0"] + word["x1"]) / 2) * scale_x
                    for col in range(len(columns) - 1):
                        if columns[col] <= cx <= columns[col + 1]:
                            mapping[col] = day
                            break
            return mapping

        def marked(col: int, y0: float, y1: float) -> bool:
            x0, x1 = columns[col], columns[col + 1]
            hits = 0
            for y in range(int(y0) + 1, max(int(y0) + 2, int(y1) - 1), 2):
                if y < 0 or y >= height:
                    continue
                for x in range(x0 + 2, x1 - 2, 2):
                    r, g, b = pix[x, y]
                    if r > 180 and g < 90 and b < 90:
                        hits += 1
                    elif r < 90 and g > 140 and b > 170:
                        hits += 1
                    elif r < 90 and g > 130 and b < 130:
                        hits += 1
                    elif r > 180 and g > 150 and b < 90:
                        hits += 1
                    elif 90 < r < 170 and b > 110 and g < 100:
                        hits += 1
            return hits > 6

        parsed = []
        for i, (month, year, header_y) in enumerate(headers):
            next_y = headers[i + 1][2] if i + 1 < len(headers) else page_h - 40
            mapping = dates_for_month(header_y)
            rows: dict[float, list] = {}
            for word in words:
                if word["x0"] < 300 and header_y + 10 < word["y0"] < next_y - 1:
                    placed = False
                    for key in list(rows):
                        if abs(key - word["y0"]) < 2.2:
                            rows[key].append(word)
                            placed = True
                            break
                    if not placed:
                        rows[word["y0"]] = [word]
            for y0 in sorted(rows):
                label = " ".join(item["t"] for item in sorted(rows[y0], key=lambda item: item["x0"]))
                days = []
                y_img0 = y0 * scale_y
                y_img1 = (y0 + 12.2) * scale_y
                for col, day in mapping.items():
                    if marked(col, y_img0, y_img1):
                        days.append(day)
                days = sorted(set(days))
                if not days:
                    continue
                parsed.append({
                    "name": label,
                    "year": year,
                    "month": month,
                    "days": days,
                })
        return merge_ulster_rows(parsed)


def merge_ulster_rows(rows: list[dict]) -> list[dict]:
    merged = []
    for row in rows:
        start = dt.date(row["year"], row["month"], row["days"][0])
        end = dt.date(row["year"], row["month"], row["days"][-1])
        if merged and merged[-1]["name"] == row["name"]:
            prev_end = parse_iso(merged[-1]["end"])
            if (start - prev_end).days <= 2:
                merged[-1]["end"] = end.isoformat()
                continue
        merged.append({
            "name": row["name"],
            "start": start.isoformat(),
            "end": end.isoformat(),
        })
    return merged


def venue_from_ulster_name(name: str) -> str:
    if " - " in name:
        return name.split(" - ", 1)[1].strip()
    if name.endswith(" Aurora") or " Aurora" in name:
        return "Aurora"
    return ""


def ulster_course(name: str) -> str:
    lower = f" {name.lower()} "
    if " lc " in lower or "long course" in lower or "(lc)" in lower or " lc meet" in lower:
        return "50m LCM"
    if " sc " in lower or "short course" in lower or "(sc)" in lower:
        return "25m SCM"
    return "Other"


def fetch_ulster(status: dict, pdf_override: Path | None) -> list[dict]:
    pdf_url = ""
    if pdf_override:
        pdf_path = pdf_override
    else:
        pdf_url = find_ulster_pdf_url()
        body, content_type = fetch(pdf_url, accept="application/pdf")
        if not body.startswith(b"%PDF"):
            raise FetchError(f"Swim Ulster calendar download was not a PDF ({content_type})")
        tmp = tempfile.NamedTemporaryFile(suffix=".pdf", delete=False)
        tmp.write(body)
        tmp.close()
        pdf_path = Path(tmp.name)
    rows = parse_ulster_pdf(pdf_path)
    meets = []
    for row in rows:
        name = row["name"]
        if SKIP_ULSTER.search(name):
            continue
        irish_national = bool(IRISH_NATIONAL_ON_ULSTER.search(name))
        nation = "Ireland" if irish_national else "Northern Ireland"
        region = "Ireland" if irish_national else "Northern Ireland"
        level = "National" if irish_national or "championship" in name.lower() else "County / Club / Development"
        keys = ["national"] if level == "National" else ["county-club-development"]
        if "masters" in name.lower():
            keys = ["county-club-development"]
            level = "County / Club / Development"
        if "championship" in name.lower() and not irish_national:
            level = "Regional"
            keys = ["regional"]
        meets.append(meet_record(
            id=f"ulster-{slug(name)}-{row['start']}",
            name=name,
            start=row["start"],
            end=row["end"],
            venue=venue_from_ulster_name(name),
            promoter="Swim Ulster" if not irish_national else "",
            nation=nation,
            region=region,
            level=level,
            level_keys=keys,
            course=ulster_course(name),
            url=pdf_url or ULSTER_HOME,
            source="Swim Ulster competition calendar",
        ))
    status["ok"] = True
    status["count"] = len(meets)
    status["detail"] = f"{len(meets)} Swim Ulster calendar meets"
    if pdf_url:
        status["url"] = pdf_url
    return meets


def ireland_cookie_warmup() -> None:
    try:
        fetch_text("https://swimireland.ie/")
        fetch_text(SWIM_IRELAND_CALENDAR)
    except FetchError as exc:
        log(f"Swim Ireland warmup: {exc}")


def download_pdf(url: str, dest: Path) -> None:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/pdf",
            "Referer": "https://swimireland.ie/competitions-events/calendar/",
        },
    )
    try:
        with HTTP.open(req, timeout=40) as resp:
            body = resp.read()
            content_type = resp.headers.get_content_type()
    except Exception as exc:  # noqa: BLE001
        raise FetchError(f"{url} failed: {exc}") from exc
    if not body.startswith(b"%PDF"):
        raise FetchError(f"{url} did not return a PDF ({content_type})")
    dest.write_bytes(body)


def pdf_text(path: Path) -> str:
    if not shutil.which("pdftotext"):
        raise FetchError("pdftotext is required to read Swim Ireland PDFs")
    proc = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, check=False)
    if proc.returncode != 0:
        raise FetchError(f"pdftotext failed for {path}")
    return proc.stdout.decode("utf-8", "replace")


def find_season_plan_url() -> str:
    page = fetch_text(SWIM_IRELAND_CALENDAR)
    links = re.findall(r'href="(https://swimireland\.ie/wp-content/uploads/[^"]+Season-Plan[^"]+\.pdf)"', page, re.I)
    if not links:
        raise FetchError("Swim Ireland calendar page did not list a season-plan PDF")
    return links[0]


def parse_irish_season_plan(text: str) -> list[dict]:
    """Collect domestic national competition day labels from the season plan."""
    events: dict[str, dict] = {}
    current_month = None
    current_year = None
    month_heads = {
        "jan": (1, None), "feb": (2, None), "mar": (3, None), "apr": (4, None),
        "may": (5, None), "jun": (6, None), "jul": (7, None), "aug": (8, None),
        "sep": (9, None), "oct": (10, None), "nov": (11, None), "dec": (12, None),
    }
    day_patterns = [
        (r"McCullagh International(?: Meet)?(?: \(Bangor\))? Day (\d+)", "McCullagh International Open Meet", "Bangor", "50m LCM", "https://swimireland.ie/mccullagh-international/"),
        (r"Irish Open Championships(?: \(50m\))?(?: \(Dublin\))? Day (\d+)", "Irish Open Championships", "Dublin", "50m LCM", SWIM_IRELAND_INFO),
        (r"Irish Minor Schools(?: \(Dublin\))?", "Irish Minor Schools Championships", "Dublin", "25m SCM", SWIM_IRELAND_INFO),
        (r"Irish Senior Schools Relays & Interpro(?: \(Dublin\))?", "Irish Schools Interprovincial Championships", "Dublin", "50m LCM", SWIM_IRELAND_INFO),
        (r"Masters LC International Open Meet(?: \(50m\))?", "Masters LC International Open Meet", "", "50m LCM", SWIM_IRELAND_INFO),
        (r"Irish Summer National Age Group Championships(?: \(Limerick\))? Day (\d+)", "Irish Summer National Age Group Championships", "Limerick", "50m LCM", SWIM_IRELAND_INFO),
        (r"Irish Summer National Youth & Senior Champs(?: \(Dublin\))? Day (\d+)", "Irish Summer National Youth & Senior Championships", "Dublin", "50m LCM", SWIM_IRELAND_INFO),
        (r"Irish National Open Water Championships", "Irish National Open Water Championships", "", "Open water", SWIM_IRELAND_INFO),
        (r"Irish National Winter Championships(?: \(25m\))?(?: \(Dublin\))? Day (\d+)", "Irish National Winter Championships", "Dublin", "25m SCM", SWIM_IRELAND_INFO),
    ]
    pending_day = None
    pending_has_event = False
    for raw_line in text.splitlines():
        line = clean_text(raw_line)
        head = re.match(r"(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})", line, re.I)
        if head:
            current_month = month_number(head.group(1))
            current_year = 2000 + int(head.group(2))
            continue
        day_match = re.search(r"(?:^|\||\s)(\d{1,2})\s*\|?\s*(?:M|T|W|TH|F|S)\b", line)
        if day_match and int(day_match.group(1)) <= 31:
            # A new dated row starts here. Event text on the following undated
            # line belongs to this day only when this row itself has no event.
            if pending_day is not None and not pending_has_event:
                pass
            pending_day = int(day_match.group(1))
            pending_has_event = False
        if current_month is None or current_year is None or pending_day is None:
            continue
        matched = False
        for pattern, name, venue, course, url in day_patterns:
            if re.search(pattern, line, re.I):
                matched = True
                day_number = pending_day
                # Some Day labels sit on the line above the next date number.
                if not day_match and re.search(r"\bDay\s+\d+\b", line):
                    day_number = pending_day + 1
                try:
                    when = dt.date(current_year, current_month, day_number)
                except ValueError:
                    continue
                item = events.setdefault(name, {
                    "name": name, "dates": [], "venue": venue, "course": course, "url": url,
                })
                item["dates"].append(when)
                pending_has_event = True
        if matched:
            for pattern, name, venue, course, url in day_patterns:
                if re.search(pattern, line, re.I) and name in events:
                    if "Limerick" in line:
                        events[name]["venue"] = "Limerick"
                    if "Dublin" in line and not events[name]["venue"]:
                        events[name]["venue"] = "Dublin"
                    if "Bangor" in line:
                        events[name]["venue"] = "Bangor"
    meets = []
    for item in events.values():
        dates = sorted(set(item["dates"]))
        if not dates:
            continue
        discipline = "open-water" if item["course"] == "Open water" else "swimming"
        meets.append(meet_record(
            id=f"ireland-{slug(item['name'])}-{dates[0].isoformat()}",
            name=item["name"],
            start=dates[0].isoformat(),
            end=dates[-1].isoformat(),
            venue=item["venue"] if item["venue"] else ("Venue TBC" if "Open Water" in item["name"] else ""),
            promoter="Swim Ireland",
            nation="Ireland",
            region="Ireland",
            level="National",
            level_keys=["national"],
            course=item["course"],
            discipline=discipline,
            url=item["url"],
            source="Swim Ireland",
        ))
    return meets


def fetch_swim_ireland(status: dict) -> list[dict]:
    ireland_cookie_warmup()
    info_html = fetch_text(SWIM_IRELAND_INFO)
    upcoming = []
    for match in re.finditer(
        r"<h3[^>]*>\s*(?:<span[^>]*>)*\s*(?:<span[^>]*>)?([^<]+)</span>[\s\S]{0,400}?<p>([^<]+)</p>",
        info_html,
    ):
        upcoming.append((clean_text(match.group(1)), clean_text(match.group(2))))
    season_url = find_season_plan_url()
    with tempfile.TemporaryDirectory() as tmp:
        season_path = Path(tmp) / "season.pdf"
        download_pdf(season_url, season_path)
        season_text = pdf_text(season_path)
        framework_note = ""
        try:
            framework_path = Path(tmp) / "framework.pdf"
            download_pdf(SWIM_IRELAND_FRAMEWORK, framework_path)
            framework_text = pdf_text(framework_path)
            if "2026-2027" in framework_text:
                framework_note = "framework PDF read"
        except FetchError as exc:
            framework_note = f"framework PDF unavailable ({exc})"
    meets = parse_irish_season_plan(season_text)
    # Prefer the live competition page dates for McCullagh when present.
    mccullagh_html = fetch_text("https://swimireland.ie/mccullagh-international/")
    mccullagh = re.search(
        r"competition takes place from Friday (\d+)(?:st|nd|rd|th) to Sunday (\d+)(?:st|nd|rd|th) February (202\d)",
        mccullagh_html,
        re.I,
    )
    if mccullagh:
        year = int(mccullagh.group(3))
        for meet in meets:
            if meet["name"].startswith("McCullagh"):
                meet["start"] = dt.date(year, 2, int(mccullagh.group(1))).isoformat()
                meet["end"] = dt.date(year, 2, int(mccullagh.group(2))).isoformat()
                meet["url"] = "https://swimireland.ie/mccullagh-international/"
                meet["venue"] = "Bangor Aurora Aquatic & Leisure Centre, Bangor"
    if not meets:
        raise FetchError("Swim Ireland season plan produced no national meets")
    status["ok"] = True
    status["count"] = len(meets)
    status["url"] = season_url
    status["detail"] = (
        f"{len(meets)} Swim Ireland national meets from the season plan"
        + (f"; {framework_note}" if framework_note else "")
        + (f"; competition page listed {len(upcoming)} upcoming item(s)" if upcoming else "")
    )
    return meets


def parse_justgo_events(page_html: str) -> list[dict]:
    links = re.findall(
        r'href="(/weblets/load/Events/[^"]+/details/[^"]+)"',
        page_html,
        re.I,
    )
    lines = visible_lines(page_html)
    events = []
    date_re = re.compile(
        r"^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day)?\s*[·.]?\s*(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})",
        re.I,
    )
    i = 0
    while i < len(lines):
        match = date_re.match(lines[i])
        if match and i + 1 < len(lines):
            day = int(match.group(1))
            month = month_number(match.group(2))
            year = int(match.group(3))
            name = lines[i + 1]
            if name.lower().startswith("session") or name.lower().startswith("loading"):
                i += 1
                continue
            venue = lines[i + 2] if i + 2 < len(lines) else ""
            if venue.endswith(","):
                venue = venue[:-1]
            promoter = lines[i - 1] if i else ""
            if promoter.startswith("£") or promoter in {"0", "MC", "NC", "RC"}:
                promoter = ""
            events.append({
                "name": name,
                "start": dt.date(year, month, day).isoformat(),
                "venue": venue,
                "promoter": promoter,
            })
            i += 2
            continue
        i += 1
    # Detail links follow card order. Accreditation cards are dropped later.
    for event, link in zip(events, links):
        event["url"] = urllib.parse.urljoin("https://swimwales.justgo.com", link)
    for event in events:
        event.setdefault("url", SWIM_WALES_EVENTS)
    return events


def fetch_swim_wales(status: dict) -> list[dict]:
    errors = []
    page_html = ""
    try:
        page_html = fetch_text(SWIM_WALES_EVENTS)
        if "Just a moment" in page_html or "cf-mitigated" in page_html.lower():
            raise FetchError("swimwales.org returned a Cloudflare challenge")
    except FetchError as exc:
        errors.append(str(exc))
        page_html = ""
    try:
        dumped = chrome_dump(SWIM_WALES_JUSTGO, timeout=40)
        events = parse_justgo_events(dumped)
    except FetchError as exc:
        errors.append(str(exc))
        events = []
    meets = []
    for event in events:
        name = event["name"]
        if re.search(r"accreditation|ticket", name, re.I):
            continue
        if not event.get("start"):
            continue
        lower = name.lower()
        discipline = "open-water" if "open water" in lower else "swimming"
        course = "Open water" if discipline == "open-water" else "Other"
        level = "National" if re.search(r"national|championship", lower) else "County / Club / Development"
        keys = ["national"] if level == "National" else ["county-club-development"]
        if "regional" in lower:
            level = "Regional"
            keys = ["regional"]
        if "masters" in lower:
            keys = ["national"] if "championship" in lower else keys
        meets.append(meet_record(
            id=f"wales-{slug(name)}-{event['start']}",
            name=name,
            start=event["start"],
            end=event["start"],
            venue=event.get("venue") or "",
            promoter=event.get("promoter") or "Swim Wales",
            nation="Wales",
            region="Wales",
            level=level,
            level_keys=keys,
            course=course,
            course_key="other" if course == "Open water" else "other",
            discipline=discipline,
            url=event.get("url") or SWIM_WALES_EVENTS,
            source="Swim Wales",
        ))
    if meets:
        status["ok"] = True
        status["count"] = len(meets)
        status["detail"] = f"{len(meets)} Swim Wales events from the JustGo listing"
        if errors:
            status["detail"] += "; swimwales.org HTML was blocked, JustGo listing used"
        return meets
    status["ok"] = False
    status["detail"] = "; ".join(errors) or "Swim Wales events could not be read"
    return []


def parse_snags_pdf(text: str) -> dict | None:
    flat = clean_text(text).replace("202 7", "2027").replace("2027-", "2027")
    if "Age Group" not in flat and "SNAGS" not in text:
        return None
    dates = re.search(r"14(?:th)?\s+April\s*[–-]\s*18(?:th)?\s+April\s+2027", flat, re.I)
    if not dates:
        dates = re.search(r"14(?:th)?\s+April.*?18(?:th)?\s+April\s+2027", flat, re.I)
    if not dates:
        return None
    venue = "Tollcross International Swimming Centre, Glasgow"
    if "Tollcross" not in flat:
        venue = ""
    return meet_record(
        id="scotland-snags-2027",
        name="Scottish National Age Group Swimming Championships",
        start="2027-04-14",
        end="2027-04-18",
        venue=venue,
        promoter="Scottish Swimming",
        nation="Scotland",
        region="Scotland",
        level="National",
        level_keys=["national"],
        course="50m LCM",
        course_key="lcm",
        url="https://www.scottishswimming.com/our-sports/swimming/events/scottish-national-age-group-championships",
        source="Scottish Swimming",
    )


def parse_scottish_event_page(page_text: str, meta: dict) -> dict | None:
    lines = [clean_text(line) for line in page_text.splitlines() if clean_text(line)]
    title = ""
    date_line = ""
    venue = ""
    for i, line in enumerate(lines):
        if re.search(r"scottish", line, re.I) and re.search(r"championship|meet|cup", line, re.I) and len(line) < 140 and not title:
            if "scottish swimming" != line.lower():
                title = line.lstrip("# ").strip()
        if re.search(r"\d{1,2}\s*[-–]\s*\d{1,2}\s+[A-Za-z]+\s+202\d", line) or re.search(r"\d{1,2}\s+[A-Za-z]+\s+202\d", line):
            date_line = line
            if i + 1 < len(lines) and not re.search(r"please note|download|©", lines[i + 1], re.I):
                venue = lines[i + 1].replace("Venue:", "").strip()
    if not title or not date_line:
        # flattened page text
        flat = clean_text(page_text)
        title_match = re.search(r"(Scottish [^.]{8,90}2027)", flat)
        date_match = re.search(r"(\d{1,2}\s*[-–]\s*\d{1,2}\s+[A-Za-z]+\s+202\d)", flat)
        venue_match = re.search(r"(Royal Commonwealth Pool[^.]{0,40}|Tollcross International Swimming Centre[^.]{0,40}|Aberdeen Sports Village)", flat)
        if title_match:
            title = title_match.group(1)
        if date_match:
            date_line = date_match.group(1)
        if venue_match:
            venue = venue_match.group(1)
    parsed = parse_human_date_range(date_line)
    if not title or not parsed:
        return None
    start, end = parsed
    return meet_record(
        id=f"scotland-{slug(title)}-{start}",
        name=title,
        start=start,
        end=end,
        venue=venue,
        promoter="Scottish Swimming",
        nation="Scotland",
        region="Scotland",
        level="National",
        level_keys=["national"],
        course=meta.get("course") or "Other",
        course_key=meta.get("course_key") or "other",
        discipline=meta.get("discipline") or "swimming",
        url=meta["url"],
        source="Scottish Swimming",
    )


def parse_human_date_range(text: str) -> tuple[str, str] | None:
    text = clean_text(text).replace("–", "-")
    match = re.search(
        r"(\d{1,2})\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(202\d)",
        text,
    )
    if match:
        month = month_number(match.group(3))
        year = int(match.group(4))
        return (
            dt.date(year, month, int(match.group(1))).isoformat(),
            dt.date(year, month, int(match.group(2))).isoformat(),
        )
    match = re.search(r"(\d{1,2})\s+([A-Za-z]+)\s+(202\d)", text)
    if match:
        month = month_number(match.group(2))
        year = int(match.group(3))
        day = dt.date(year, month, int(match.group(1))).isoformat()
        return day, day
    return None


def fetch_scottish(status: dict) -> list[dict]:
    meets = []
    notes = []
    for meta in SCOTTISH_PAGES:
        text = ""
        try:
            html_page = fetch_text(meta["url"])
            text = "\n".join(visible_lines(html_page))
            if "2027" not in text:
                raise FetchError("event details were not in the HTML shell")
        except FetchError:
            try:
                text = "\n".join(visible_lines(chrome_dump(meta["url"], timeout=30)))
            except FetchError as exc:
                notes.append(f"{meta['url']}: {exc}")
                continue
        parsed = parse_scottish_event_page(text, meta)
        if parsed:
            meets.append(parsed)
        else:
            notes.append(f"{meta['url']}: page loaded but dates were not readable")
    if not any("Age Group" in meet["name"] for meet in meets):
        try:
            with tempfile.TemporaryDirectory() as tmp:
                pdf_path = Path(tmp) / "snags.pdf"
                download_pdf(SCOTTISH_SNAGS_PDF, pdf_path)
                text = pdf_text(pdf_path)
            parsed = parse_snags_pdf(text)
            if parsed:
                meets.append(parsed)
            else:
                notes.append("Scottish National Age Group meet PDF did not yield dates")
        except FetchError as exc:
            notes.append(f"SNAGS PDF: {exc}")
    # Calendar SPA
    try:
        calendar_html = fetch_text(SCOTTISH_CALENDAR)
        calendar_text = "\n".join(visible_lines(calendar_html))
        if "2027" not in calendar_text:
            notes.append("Scottish Swimming events calendar is a JavaScript app and did not expose event titles in the HTML response")
    except FetchError as exc:
        notes.append(str(exc))
    status["ok"] = bool(meets)
    status["count"] = len(meets)
    status["detail"] = (
        f"{len(meets)} Scottish Swimming events read from official pages"
        if meets else "Scottish Swimming calendar pages did not yield readable event listings"
    )
    if notes:
        status["notes"] = notes
    return meets


def similar_name(a: str, b: str) -> bool:
    def tokens(value: str) -> set[str]:
        stop = {"2026", "2027", "the", "and", "meet", "open", "sc", "lc"}
        return {tok for tok in re.findall(r"[a-z0-9]+", value.lower()) if tok not in stop and len(tok) > 2}
    left, right = tokens(a), tokens(b)
    if not left or not right:
        return False
    return len(left & right) >= min(2, len(left), len(right))


def dates_overlap(a: dict, b: dict) -> bool:
    return not (a["end"] < b["start"] or b["end"] < a["start"])


def dedupe(meets: list[dict]) -> list[dict]:
    kept: list[dict] = []
    for meet in meets:
        duplicate = None
        for existing in kept:
            if meet.get("license") and existing.get("license") and meet["license"] != existing["license"]:
                continue
            if meet["source"] == existing["source"] and meet["source"] == "England & Wales licensed meets":
                continue
            if not dates_overlap(meet, existing):
                continue
            if similar_name(meet["name"], existing["name"]):
                duplicate = existing
                break
        if not duplicate:
            kept.append(meet)
            continue
        # Prefer the richer licensed-meet or Swim Ireland record.
        prefer_new = False
        if meet["source"] == "England & Wales licensed meets" and duplicate["source"] != "England & Wales licensed meets":
            prefer_new = True
        if meet["source"] == "Swim Ireland" and duplicate["source"] == "Swim Ulster competition calendar":
            prefer_new = True
        if prefer_new:
            kept[kept.index(duplicate)] = meet
            # Keep a venue from the other source if the preferred row has none.
            if not meet["venue"] and duplicate["venue"]:
                meet["venue"] = duplicate["venue"]
        else:
            if not duplicate["venue"] and meet["venue"]:
                duplicate["venue"] = meet["venue"]
            if not duplicate["promoter"] and meet["promoter"]:
                duplicate["promoter"] = meet["promoter"]
    return kept


def is_ireland_meet(meet: dict) -> bool:
    nation = meet.get("nation") or ""
    region_key = meet.get("region_key") or ""
    source = (meet.get("source") or "").lower()
    if nation in IRELAND_NATIONS or region_key in {"ireland", "northern-ireland"}:
        return True
    if meet.get("province") in PROVINCE_KEYS:
        return True
    return "ulster" in source or "ireland" in source or "leinster" in source or "munster" in source or "connacht" in source


def is_gb_meet(meet: dict) -> bool:
    return (meet.get("nation") in GB_NATIONS) and not is_ireland_meet(meet)


def ireland_province(meet: dict) -> str:
    if meet.get("province") in PROVINCE_KEYS:
        return meet["province"]
    blob = " ".join(
        str(meet.get(key) or "")
        for key in ("name", "region", "nation", "source", "promoter", "venue")
    ).lower()
    if meet.get("source") == "Swim Ireland" or meet.get("nation") == "Ireland":
        if "leinster" in blob:
            return "Leinster"
        if "munster" in blob:
            return "Munster"
        if "connacht" in blob:
            return "Connacht"
        if "ulster" in blob and "mccullagh" not in blob:
            return "Ulster"
        return "National"
    if (
        meet.get("nation") == "Northern Ireland"
        or meet.get("region_key") == "northern-ireland"
        or "ulster" in blob
    ):
        return "Ulster"
    if "leinster" in blob:
        return "Leinster"
    if "munster" in blob:
        return "Munster"
    if "connacht" in blob:
        return "Connacht"
    return "National"


def ireland_level_fields(meet: dict) -> tuple[str, list[str]]:
    explicit = (meet.get("level") or "").strip()
    blob = f"{meet.get('name') or ''} {explicit} {meet.get('category') or ''}".lower()
    keys: list[str] = []
    label = "Level 1"
    if explicit in {"Level 1", "Level 2", "Level 3"} and not re.search(
        r"future challenger|aspiring champion|championship", blob
    ):
        key = explicit.lower().replace(" ", "-")
        return explicit, [key]
    if re.search(r"future challenger", blob):
        keys.extend(["future-challenger", "level-2"])
        label = "Future Challenger"
    elif re.search(r"aspiring champion", blob):
        keys.extend(["aspiring-champions", "level-3"])
        label = "Aspiring Champions"
    elif re.search(
        r"championship|irish open|mccullagh|interprovincial|interpro|national winter|national age group|youth & senior|youth and senior|masters lc international|dsni",
        blob,
    ):
        keys.extend(["championships", "level-3"])
        label = "Championships"
    elif re.search(r"\blevel\s*3\b|\bl3\b|open lc|lc open|lc meet|schools|gerry ryan|connacht open|leinster open|ulster open|dolphin open", blob):
        keys.append("level-3")
        label = "Level 3"
    elif re.search(
        r"\blevel\s*2\b|\bl2\b|invitational|open meet|open gala|festival|racing opportunity|open splash",
        blob,
    ):
        keys.append("level-2")
        label = "Level 2"
    else:
        keys.append("level-1")
        label = "Level 1"
    keys = [key for key in IRELAND_LEVEL_ORDER if key in keys]
    return label, keys


def tag_ireland_meet(meet: dict) -> dict:
    tagged = dict(meet)
    province = ireland_province(tagged)
    label, keys = ireland_level_fields(tagged)
    tagged["province"] = province
    tagged["province_key"] = PROVINCE_KEYS[province]
    tagged["region"] = province
    tagged["region_key"] = PROVINCE_KEYS[province]
    tagged["level"] = label
    tagged["level_keys"] = keys
    if province == "Ulster":
        tagged["nation"] = "Northern Ireland"
    elif province == "National":
        tagged["nation"] = "Ireland"
    else:
        tagged["nation"] = "Ireland"
    return tagged


def load_ireland_regional_meets() -> list[dict]:
    if not IRELAND_REGIONAL_SEED.exists():
        return []
    payload = json.loads(IRELAND_REGIONAL_SEED.read_text(encoding="utf-8"))
    meets = []
    for item in payload.get("meets") or []:
        province = item["province"]
        meets.append(
            tag_ireland_meet(
                meet_record(
                    id=f"{PROVINCE_KEYS[province]}-{slug(item['name'])}-{item['start']}",
                    name=item["name"],
                    start=item["start"],
                    end=item.get("end") or item["start"],
                    venue=item.get("venue") or "",
                    promoter=item.get("source") or province,
                    nation="Ireland",
                    region=province,
                    level=item.get("level") or "",
                    course=item.get("course") or "25m SCM",
                    url=item.get("url") or "https://swimireland.ie/competitions-events/calendar/",
                    source=item.get("source") or f"{province} calendar",
                )
                | {"province": province}
            )
        )
    return meets


def dedupe_ireland(meets: list[dict]) -> list[dict]:
    kept: list[dict] = []
    for meet in meets:
        duplicate = None
        for existing in kept:
            if meet.get("province") != existing.get("province"):
                continue
            if not dates_overlap(meet, existing):
                continue
            if similar_name(meet["name"], existing["name"]):
                duplicate = existing
                break
        if not duplicate:
            kept.append(meet)
            continue
        prefer_new = meet.get("source") == "Swim Ireland" and duplicate.get("source") != "Swim Ireland"
        if prefer_new:
            kept[kept.index(duplicate)] = meet
            if not meet.get("venue") and duplicate.get("venue"):
                meet["venue"] = duplicate["venue"]
        else:
            if not duplicate.get("venue") and meet.get("venue"):
                duplicate["venue"] = meet["venue"]
            if not duplicate.get("promoter") and meet.get("promoter"):
                duplicate["promoter"] = meet["promoter"]
    return kept


def split_calendars(meets: list[dict], statuses: list[dict]) -> tuple[dict, dict]:
    today = dt.date.today()
    disclaimer = (
        "Schedules are compiled from governing-body calendars. "
        "Swimmers, parents and coaches should confirm dates, entry deadlines and licensing with the official host."
    )
    gb_meets = [meet for meet in meets if is_gb_meet(meet)]
    ireland_meets = [tag_ireland_meet(meet) for meet in meets if is_ireland_meet(meet)]
    ireland_meets.extend(load_ireland_regional_meets())
    ireland_meets = dedupe_ireland(ireland_meets)
    gb_meets.sort(key=lambda item: (item["start"], item["name"].lower()))
    ireland_meets.sort(key=lambda item: (item["start"], item["name"].lower()))
    gb_sources = [source for source in statuses if source.get("id") in {"licensed", "wales", "scotland"}]
    ireland_sources = [source for source in statuses if source.get("id") in {"ulster", "ireland"}]
    ireland_sources.append({
        "id": "regional",
        "name": "Leinster, Munster and Connacht regional calendars",
        "url": "https://swimireland.ie/competitions-events/calendar/",
        "ok": True,
        "count": sum(1 for meet in ireland_meets if meet.get("province") in {"Leinster", "Munster", "Connacht"}),
        "detail": "Regional pathway, championship and invitational meets from official provincial calendars",
    })
    gb_payload = {
        "updated": today.isoformat(),
        "updated_label": today.strftime("%-d %B %Y"),
        "scope": "Great Britain",
        "disclaimer": disclaimer,
        "sources": gb_sources,
        "counts": source_counts(gb_meets),
        "meets": gb_meets,
    }
    ireland_payload = {
        "updated": today.isoformat(),
        "updated_label": today.strftime("%-d %B %Y"),
        "scope": "Ireland",
        "disclaimer": disclaimer,
        "sources": ireland_sources,
        "counts": source_counts(ireland_meets),
        "meets": ireland_meets,
    }
    ireland_payload["counts"]["by_province"] = {}
    for meet in ireland_meets:
        province = meet.get("province") or "National"
        ireland_payload["counts"]["by_province"][province] = ireland_payload["counts"]["by_province"].get(province, 0) + 1
    return gb_payload, ireland_payload


def source_counts(meets: list[dict]) -> dict:
    counts: dict[str, int] = {}
    for meet in meets:
        counts[meet["source"]] = counts.get(meet["source"], 0) + 1
        counts[meet["nation"]] = counts.get(f"nation:{meet['nation']}", 0)
    nations: dict[str, int] = {}
    sources: dict[str, int] = {}
    for meet in meets:
        nations[meet["nation"]] = nations.get(meet["nation"], 0) + 1
        sources[meet["source"]] = sources.get(meet["source"], 0) + 1
    return {"by_nation": nations, "by_source": sources}


def build(args: argparse.Namespace) -> dict:
    statuses = []
    meets: list[dict] = []

    licensed_status = {"id": "licensed", "name": "England & Wales licensed meets", "url": LICENSED_LIST, "ok": False, "count": 0}
    try:
        meets.extend(fetch_licensed_meets(licensed_status))
    except FetchError as exc:
        licensed_status["detail"] = str(exc)
        log(f"Licensed meets failed: {exc}")
    statuses.append(licensed_status)

    ulster_status = {"id": "ulster", "name": "Swim Ulster", "url": ULSTER_HOME, "ok": False, "count": 0}
    try:
        meets.extend(fetch_ulster(ulster_status, Path(args.ulster_pdf) if args.ulster_pdf else None))
    except FetchError as exc:
        ulster_status["detail"] = str(exc)
        log(f"Swim Ulster failed: {exc}")
    statuses.append(ulster_status)

    ireland_status = {"id": "ireland", "name": "Swim Ireland", "url": SWIM_IRELAND_INFO, "ok": False, "count": 0}
    try:
        meets.extend(fetch_swim_ireland(ireland_status))
    except FetchError as exc:
        ireland_status["detail"] = str(exc)
        log(f"Swim Ireland failed: {exc}")
    statuses.append(ireland_status)

    wales_status = {"id": "wales", "name": "Swim Wales", "url": SWIM_WALES_EVENTS, "ok": False, "count": 0}
    try:
        meets.extend(fetch_swim_wales(wales_status))
    except FetchError as exc:
        wales_status["detail"] = str(exc)
        log(f"Swim Wales failed: {exc}")
    statuses.append(wales_status)

    scotland_status = {"id": "scotland", "name": "Scottish Swimming", "url": SCOTTISH_CALENDAR, "ok": False, "count": 0}
    try:
        meets.extend(fetch_scottish(scotland_status))
    except FetchError as exc:
        scotland_status["detail"] = str(exc)
        log(f"Scottish Swimming failed: {exc}")
    statuses.append(scotland_status)

    manual_path = ROOT / "calendar" / "manual-meets.json"
    if manual_path.exists():
        try:
            manual = json.loads(manual_path.read_text(encoding="utf-8")).get("meets", [])
            meets.extend(manual)
            log(f"Merged {len(manual)} hand-added meets from {manual_path.name}")
        except (OSError, ValueError) as exc:
            log(f"Could not read {manual_path.name}: {exc}")

    meets = dedupe(meets)
    gb_payload, ireland_payload = split_calendars(meets, statuses)
    return {"gb": gb_payload, "ireland": ireland_payload}


def write_payload(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    log(f"Wrote {len(payload['meets'])} meets to {path}")
    for source in payload["sources"]:
        flag = "ok" if source.get("ok") else "FAILED"
        log(f"  {source['name']}: {flag} ({source.get('count', 0)}) {source.get('detail', '')}")


def rebuild_from_existing(source: Path) -> dict:
    payload = json.loads(source.read_text(encoding="utf-8"))
    return dict(zip(("gb", "ireland"), split_calendars(payload.get("meets") or [], payload.get("sources") or [])))


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh the GB and Ireland meets calendar JSON files.")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="GB output JSON path")
    parser.add_argument("--ireland-out", default=str(IRELAND_OUT), help="Ireland output JSON path")
    parser.add_argument("--ulster-pdf", help="Optional local Swim Ulster calendar PDF")
    parser.add_argument(
        "--from-existing",
        help="Split and retag an existing combined meets.json instead of fetching live calendars",
    )
    args = parser.parse_args()
    if args.from_existing:
        payloads = rebuild_from_existing(Path(args.from_existing))
    else:
        payloads = build(args)
    write_payload(Path(args.out), payloads["gb"])
    write_payload(Path(args.ireland_out), payloads["ireland"])
    return 0 if payloads["gb"]["meets"] or payloads["ireland"]["meets"] else 1


if __name__ == "__main__":
    sys.exit(main())
