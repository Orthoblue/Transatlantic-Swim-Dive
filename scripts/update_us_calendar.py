#!/usr/bin/env python3
"""
update_us_calendar.py
Repeatable pipeline to build and update the US Swimming & Diving Calendar
broken down by state across all levels (National/Pro, NCAA/College,
Sectionals/Futures/Zones, LSC/Club/Age-Group, High School, Diving,
and Masters/Open Water).
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import html
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
AUBURN_FIXTURES_PATH = DATA_DIR / "auburn-2026-27-fixtures.json"
OUT_JSON = ROOT / "us-calendar" / "us-calendar.json"
OUT_SUMMARY = BASE_DIR / "us-calendar-summary.md"

USER_AGENT = "Mozilla/5.0 (compatible; TransatlanticSwimDive-USCalendar/1.0)"
TIMEOUT = 20

US_STATES: dict[str, str] = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas",
    "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware",
    "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii",
    "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa",
    "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine",
    "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska",
    "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico",
    "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio",
    "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island",
    "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas",
    "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington",
    "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
}
STATE_NAME_TO_CODE: dict[str, str] = {v.lower(): k for k, v in US_STATES.items()}
STATE_NAME_TO_CODE["washington, d.c."] = "DC"
STATE_NAME_TO_CODE["dist. of columbia"] = "DC"

MONTH_MAP: dict[str, int] = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def fetch_url(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        return raw.decode(charset, errors="replace")


def clean_html(text: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = text.replace("\xa0", " ").replace("\u00a0", " ")
    return re.sub(r"\s+", " ", text).strip()


def normalize_state(raw: str) -> str:
    s = (raw or "").strip().rstrip(".")
    if not s:
        return "TBD"
    up = s.upper()
    if up in US_STATES:
        return up
    low = s.lower()
    if low in STATE_NAME_TO_CODE:
        return STATE_NAME_TO_CODE[low]
    return "TBD"


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:64] or "meet"


def make_status(end_date: str, today: dt.date) -> str:
    try:
        ed = dt.date.fromisoformat(end_date)
        return "completed" if ed < today else "upcoming"
    except ValueError:
        return "upcoming"


def parse_mdy(s: str) -> str | None:
    m = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})", s.strip())
    if not m:
        return None
    mo, da, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return dt.date(yr, mo, da).isoformat()
    except ValueError:
        return None


def parse_usms_dates(date_text: str) -> tuple[str, str] | None:
    t = re.sub(r"\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s*", "", date_text, flags=re.I)
    t = t.replace("\u2013", "-").replace("\u2014", "-").strip()

    m = re.match(
        r"([A-Za-z]+)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\s*-\s*([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4})",
        t,
    )
    if m:
        m1, d1, y1, m2, d2, y2 = m.groups()
        mo1 = MONTH_MAP.get(m1.lower()[:3])
        mo2 = MONTH_MAP.get(m2.lower()[:3])
        yr2 = int(y2)
        yr1 = int(y1) if y1 else yr2
        if mo1 and mo2:
            return dt.date(yr1, mo1, int(d1)).isoformat(), dt.date(yr2, mo2, int(d2)).isoformat()

    m = re.match(r"([A-Za-z]+)\.?\s+(\d{1,2})\s*-\s*(\d{1,2}),\s*(\d{4})", t)
    if m:
        m1, d1, d2, y = m.groups()
        mo = MONTH_MAP.get(m1.lower()[:3])
        if mo:
            return dt.date(int(y), mo, int(d1)).isoformat(), dt.date(int(y), mo, int(d2)).isoformat()

    m = re.match(r"([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4})", t)
    if m:
        m1, d1, y = m.groups()
        mo = MONTH_MAP.get(m1.lower()[:3])
        if mo:
            d = dt.date(int(y), mo, int(d1)).isoformat()
            return d, d

    return None


def fetch_usa_swimming() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    url = "https://www.usaswimming.org/events"
    meets: list[dict[str, Any]] = []
    try:
        body = fetch_url(url)
    except Exception as exc:
        return [], {"name": "USA Swimming Events", "url": url, "status": "error", "error": str(exc), "count": 0}

    for tr in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", body, flags=re.I):
        tds = [clean_html(x) for x in re.findall(r"<td[^>]*>([\s\S]*?)</td>", tr, flags=re.I)]
        if len(tds) < 6:
            continue
        name, ev_type, date_str, course, city, state_raw = tds[:6]
        if not any(k in ev_type for k in ("Meet", "Championship", "Open Water")):
            continue
        parts = [p.strip() for p in date_str.split("-")]
        sd = parse_mdy(parts[0])
        ed = parse_mdy(parts[1]) if len(parts) > 1 else sd
        if not sd or not ed:
            continue
        state = normalize_state(state_raw)
        if city.lower() == "multi-site":
            state = "TBD"

        href_m = re.search(r'href="([^"]+)"', tr, flags=re.I)
        item_url = url
        if href_m:
            h = href_m.group(1)
            item_url = h if h.startswith("http") else f"https://www.usaswimming.org{h}"

        lname = name.lower()
        if any(k in lname for k in ("sectional", "zone", "futures")):
            level = "Sectionals / Futures / Zones"
        elif ev_type == "National Meet" or any(k in lname for k in ("national", "pro swim", "u.s. open", "olympic", "road to indy")):
            level = "National / Pro"
        else:
            level = "Sectionals / Futures / Zones"

        meets.append({
            "name": name,
            "start_date": sd,
            "end_date": ed,
            "state": state,
            "city": city,
            "venue": "",
            "level": level,
            "lsc_or_org": "USA Swimming",
            "course": course or "TBD",
            "source": "USA Swimming",
            "url": item_url,
            "priority": 10,
        })

    return meets, {"name": "USA Swimming Events", "url": url, "status": "ok", "count": len(meets)}


def fetch_usms() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    base = "https://www.usms.org/events"
    meets: list[dict[str, Any]] = []
    pages_fetched = 0
    try:
        for page in range(1, 21):
            body = fetch_url(f"{base}?page={page}&range=max")
            items = re.findall(
                r'<div class="results-list__item"[\s\S]*?<div class="results-list__item-footer">[\s\S]*?</div>',
                body,
                flags=re.I,
            )
            if not items:
                break
            pages_fetched += 1
            for block in items:
                title_m = re.search(
                    r'<h3 class="results-list__item-title"[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>',
                    block,
                    flags=re.I,
                )
                date_m = re.search(r'<div class="results-list__item-date"[^>]*>([\s\S]*?)</div>', block, flags=re.I)
                loc_m = re.search(r'<p class="results-list__item-location"[^>]*>([\s\S]*?)</p>', block, flags=re.I)
                course_m = re.search(r'class="results-list__item-type[^"]*"[^>]*>([\s\S]*?)</div>', block, flags=re.I)
                if not title_m or not date_m:
                    continue
                href, raw_title = title_m.group(1), title_m.group(2)
                name = clean_html(raw_title)
                parsed_dates = parse_usms_dates(clean_html(date_m.group(1)))
                if not parsed_dates:
                    continue
                sd, ed = parsed_dates
                course = clean_html(course_m.group(1)) if course_m else "SCY"
                if course.upper() in ("OW", "OPEN WATER"):
                    course = "Open Water"

                venue, city, state = "", "", "TBD"
                if loc_m:
                    loc_parts = re.split(r"<br\s*/?>", loc_m.group(1), flags=re.I)
                    if len(loc_parts) >= 2:
                        venue = clean_html(loc_parts[0])
                        addr = clean_html(loc_parts[-1])
                    else:
                        addr = clean_html(loc_parts[0])
                    st_m = re.search(r",\s*([^,]+),\s*([A-Z]{2})\s+\d{5}", addr)
                    if st_m:
                        city = st_m.group(1).strip()
                        state = normalize_state(st_m.group(2))
                    else:
                        st_m2 = re.search(r"([^,]+),\s*([A-Z]{2})(?:\s+\d{5}|\s*$)", addr)
                        if st_m2:
                            city = st_m2.group(1).strip()
                            state = normalize_state(st_m2.group(2))

                item_url = href if href.startswith("http") else f"https://www.usms.org{href}"
                meets.append({
                    "name": name,
                    "start_date": sd,
                    "end_date": ed,
                    "state": state,
                    "city": city,
                    "venue": venue,
                    "level": "Masters / Open Water",
                    "lsc_or_org": "U.S. Masters Swimming",
                    "course": course,
                    "source": "U.S. Masters Swimming",
                    "url": item_url,
                    "priority": 8,
                })
    except Exception as exc:
        if not meets:
            return [], {"name": "U.S. Masters Swimming", "url": base, "status": "error", "error": str(exc), "count": 0}

    return meets, {
        "name": "U.S. Masters Swimming",
        "url": base,
        "status": "ok",
        "pages": pages_fetched,
        "count": len(meets),
    }


def fetch_rays_open_water() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    regions = [
        "New England", "Middle Atlantic", "South Atlantic",
        "East North Central", "West North Central", "East South Central",
        "Mountain", "Pacific", "Arkansas", "Oklahoma", "Texas",
    ]
    base = "https://raysnotebook.info/ows/schedules/"
    meets: list[dict[str, Any]] = []
    ok_pages = 0

    def _fetch_region(reg: str) -> list[dict[str, Any]]:
        url = base + urllib.parse.quote(f"{reg}.html")
        body = fetch_url(url)
        year_m = re.search(r"Open Water Swims\s+(202\d)", body)
        year = int(year_m.group(1)) if year_m else 2027
        out: list[dict[str, Any]] = []
        for tr in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", body, flags=re.I):
            tds = re.findall(r"<td[^>]*>([\s\S]*?)</td>", tr, flags=re.I)
            if len(tds) < 3:
                continue
            date_raw = clean_html(tds[0])
            if "?" in date_raw or not date_raw:
                continue
            dm = re.match(r"([A-Za-z]{3})\s+(\d{1,2})(?:\s*[-\u2013]\s*(\d{1,2}))?", date_raw)
            if not dm:
                continue
            mo = MONTH_MAP.get(dm.group(1).lower())
            if not mo:
                continue
            d1 = int(dm.group(2))
            d2 = int(dm.group(3)) if dm.group(3) else d1
            try:
                sd = dt.date(year, mo, d1).isoformat()
                ed = dt.date(year, mo, d2).isoformat()
            except ValueError:
                continue

            loc_raw = clean_html(tds[1])
            loc_m = re.search(r"^([^,\u2026]+),\s*([A-Z]{2})\b", loc_raw)
            if not loc_m:
                continue
            city = loc_m.group(1).strip()
            state = normalize_state(loc_m.group(2))
            if state not in US_STATES:
                continue
            venue = ""
            if "\u2026" in loc_raw:
                after = loc_raw.split("\u2026", 1)[1].split("{", 1)[0].strip()
                v_part = after.split(",")[0].strip()
                if v_part and v_part.lower() != city.lower():
                    venue = v_part

            name_cell = tds[2]
            name = clean_html(name_cell)
            if not name:
                continue
            href_m = re.search(r'href="(https?://[^"]+)"', name_cell, flags=re.I)
            item_url = href_m.group(1) if href_m else url

            out.append({
                "name": name,
                "start_date": sd,
                "end_date": ed,
                "state": state,
                "city": city,
                "venue": venue,
                "level": "Masters / Open Water",
                "lsc_or_org": "Open Water (US)",
                "course": "Open Water",
                "source": "Ray's Notebook Open Water Swims",
                "url": item_url,
                "priority": 6,
            })
        return out

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(_fetch_region, r): r for r in regions}
        for fut in concurrent.futures.as_completed(futs):
            try:
                res = fut.result()
                ok_pages += 1
                meets.extend(res)
            except Exception:
                pass

    return meets, {
        "name": "Ray's Notebook 2027 Open Water Swims (confirmed dates only)",
        "url": base,
        "status": "ok" if ok_pages else "error",
        "regions_fetched": ok_pages,
        "count": len(meets),
    }


def fetch_pacific_swimming() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    url = "https://www.pacswim.org/bay-area-swim-meets"
    meets: list[dict[str, Any]] = []
    try:
        body = fetch_url(url)
    except Exception as exc:
        return [], {"name": "Pacific Swimming LSC", "url": url, "status": "error", "error": str(exc), "count": 0}

    for tr in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", body, flags=re.I):
        tds = [clean_html(x) for x in re.findall(r"<td[^>]*>([\s\S]*?)</td>", tr, flags=re.I)]
        if len(tds) < 6:
            continue
        date_idx = -1
        for i, cell in enumerate(tds[:4]):
            if re.match(r"^[A-Za-z]{3,4}\.?\s+\d{1,2}", cell):
                date_idx = i
                break
        if date_idx == -1 or date_idx + 5 >= len(tds):
            continue

        date_str = tds[date_idx]
        course = tds[date_idx + 2]
        org = tds[date_idx + 3]
        name = re.sub(r"\s*(?:Meet Sheet|Online Entries|Results \(HTML\)|SD3 \(zipped\)|\u22c5).*$", "", tds[date_idx + 4]).strip()
        loc = tds[date_idx + 5]
        if not name or len(name) < 4:
            continue

        yr_m = re.search(r"\b(202[6-8])\b", name)
        year = int(yr_m.group(1)) if yr_m else 2027

        dm = re.match(
            r"([A-Za-z]+)\.?\s+(\d{1,2})(?:\s*-\s*(?:([A-Za-z]+)\.?\s+)?(\d{1,2}))?",
            date_str,
        )
        if not dm:
            continue
        mo1 = MONTH_MAP.get(dm.group(1).lower()[:3])
        mo2 = MONTH_MAP.get(dm.group(3).lower()[:3]) if dm.group(3) else mo1
        if not mo1 or not mo2:
            continue
        try:
            sd = dt.date(year, mo1, int(dm.group(2))).isoformat()
            ed = dt.date(year, mo2, int(dm.group(4) or dm.group(2))).isoformat()
        except ValueError:
            continue

        city, state = "", "CA"
        loc_m = re.search(r"^([^,]+),\s*([A-Z]{2})\b", loc)
        if loc_m:
            city = loc_m.group(1).strip()
            state = normalize_state(loc_m.group(2))
        elif loc:
            city = loc

        lname = name.lower()
        if any(k in lname for k in ("national", "u.s. open", "olympic")):
            level = "National / Pro"
        elif any(k in lname for k in ("sectional", "futures", "zone", "far western")):
            level = "Sectionals / Futures / Zones"
        else:
            level = "LSC / Club / Age-Group"

        meets.append({
            "name": name,
            "start_date": sd,
            "end_date": ed,
            "state": state,
            "city": city,
            "venue": "",
            "level": level,
            "lsc_or_org": "Pacific Swimming LSC" if org != "USAS" else "USA Swimming / Pacific Swimming",
            "course": course if course in ("SCY", "LCM", "SCM") else "SCY",
            "source": "Pacific Swimming LSC",
            "url": url,
            "priority": 7,
        })

    return meets, {"name": "Pacific Swimming LSC", "url": url, "status": "ok", "count": len(meets)}


def fetch_snake_river_lsc() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    url = "https://www.gomotionapp.com/team/wzsrslsc/page/events/2027-swim-meet-schedule"
    meets: list[dict[str, Any]] = []
    try:
        body = fetch_url(url)
    except Exception as exc:
        return [], {"name": "Snake River Swimming LSC", "url": url, "status": "error", "error": str(exc), "count": 0}

    current_month: int | None = None
    idaho_cities = {
        "boise", "twin falls", "caldwell", "nampa", "meridian", "idaho falls",
        "pocatello", "coeur d'alene", "moscow", "lewiston", "rexburg", "sun valley", "hailey",
    }

    for tr in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", body, flags=re.I):
        tds = [clean_html(x) for x in re.findall(r"<td[^>]*>([\s\S]*?)</td>", tr, flags=re.I)]
        if len(tds) < 5:
            continue
        col0 = tds[0].strip()
        if col0.lower() in MONTH_MAP:
            current_month = MONTH_MAP[col0.lower()]
        if not current_month:
            continue

        day_str = tds[1].strip()
        dm = re.match(r"^(\d{1,2})(?:\s*[-\u2013]\s*(\d{1,2}))?$", day_str)
        if not dm:
            continue
        d1 = int(dm.group(1))
        d2 = int(dm.group(2)) if dm.group(2) else d1
        if d2 < d1:
            next_mo = current_month + 1 if current_month < 12 else 1
            next_yr = 2027 if current_month < 12 else 2028
            try:
                sd = dt.date(2027, current_month, d1).isoformat()
                ed = dt.date(next_yr, next_mo, d2).isoformat()
            except ValueError:
                continue
        else:
            try:
                sd = dt.date(2027, current_month, d1).isoformat()
                ed = dt.date(2027, current_month, d2).isoformat()
            except ValueError:
                continue

        name = tds[2].strip()
        venue = tds[3].strip() if len(tds) > 3 else ""
        loc = tds[4].strip() if len(tds) > 4 else ""
        mtype = tds[6].strip() if len(tds) > 6 else ""
        if not name or name.lower() == "meet" or any(k in name.lower() for k in ("hod", "meeting", "clinic")):
            continue

        city, state = loc, "TBD"
        lm = re.search(r"^([^,]+),\s*([A-Z]{2})\b", loc)
        if lm:
            city = lm.group(1).strip()
            state = normalize_state(lm.group(2))
        elif loc.lower() in idaho_cities:
            city = loc
            state = "ID"
        elif loc.lower() == "sacramento":
            city = "Sacramento"
            state = "CA"

        lname = (name + " " + mtype).lower()
        if any(k in lname for k in ("sectional", "zone", "futures")):
            level = "Sectionals / Futures / Zones"
        else:
            level = "LSC / Club / Age-Group"

        course = "LCM" if current_month in (5, 6, 7, 8) or "lc" in lname else "SCY"
        meets.append({
            "name": name,
            "start_date": sd,
            "end_date": ed,
            "state": state,
            "city": city,
            "venue": venue,
            "level": level,
            "lsc_or_org": "Snake River Swimming LSC",
            "course": course,
            "source": "Snake River Swimming LSC",
            "url": url,
            "priority": 7,
        })

    return meets, {"name": "Snake River Swimming LSC", "url": url, "status": "ok", "count": len(meets)}


def fetch_gwu_schedule() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    url = "https://gwsports.com/sports/mens-swimming-and-diving/schedule/text"
    meets: list[dict[str, Any]] = []
    try:
        body = fetch_url(url)
    except Exception as exc:
        return [], {"name": "George Washington University Athletics", "url": url, "status": "error", "error": str(exc), "count": 0}

    for tr in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", body, flags=re.I):
        tds = [clean_html(x) for x in re.findall(r"<td[^>]*>([\s\S]*?)</td>", tr, flags=re.I)]
        if len(tds) < 5:
            continue
        date_str = tds[0]
        dm = re.match(r"([A-Za-z]{3})\s+(\d{1,2})", date_str)
        if not dm:
            continue
        mo = MONTH_MAP.get(dm.group(1).lower())
        if not mo:
            continue
        day = int(dm.group(2))
        year = 2026 if mo >= 8 else 2027
        sd = dt.date(year, mo, day).isoformat()

        ha = tds[2] if len(tds) > 2 else ""
        opp = tds[3] if len(tds) > 3 else ""
        loc = tds[4] if len(tds) > 4 else ""
        if not opp or not loc or re.search(r"\bDay\s+[1-4]\b", opp, flags=re.I):
            continue

        loc_m = re.search(r"^([^,(]+),\s*([A-Z]{2})\b(?:\s*\(([^)]+)\))?", loc)
        if not loc_m:
            continue
        city = loc_m.group(1).strip()
        state = normalize_state(loc_m.group(2))
        venue = (loc_m.group(3) or "").strip()

        if "championship" in opp.lower():
            name = f"{opp} (Atlantic 10)" if "atlantic 10" not in opp.lower() else opp
            ed = (dt.date(year, mo, day) + dt.timedelta(days=3)).isoformat() if "atlantic 10" in opp.lower() else sd
        else:
            name = f"George Washington vs. {opp}" if ha.lower() == "home" else f"George Washington at {opp}"
            ed = sd

        meets.append({
            "name": name,
            "start_date": sd,
            "end_date": ed,
            "state": state,
            "city": city,
            "venue": venue,
            "level": "NCAA / College",
            "lsc_or_org": "NCAA Division I / Atlantic 10",
            "course": "SCY",
            "source": "George Washington University Athletics",
            "url": url,
            "priority": 8,
        })

    return meets, {"name": "George Washington University Athletics", "url": url, "status": "ok", "count": len(meets)}


def fetch_usa_diving_webpoint() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    url = "https://usadiving.webpoint.us/wp15/Events2/Events-wp.php?evt_CategoryID=11"
    meets: list[dict[str, Any]] = []
    try:
        body = fetch_url(url)
    except Exception as exc:
        return [], {"name": "USA Diving WebPoint", "url": url, "status": "error", "error": str(exc), "count": 0}

    for tr in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", body, flags=re.I):
        text = clean_html(tr)
        dm = re.search(r"(\d{1,2}/\d{1,2}/\d{4})\s*-\s*(\d{1,2}/\d{1,2}/\d{4})", text)
        if not dm:
            continue
        sd = parse_mdy(dm.group(1))
        ed = parse_mdy(dm.group(2))
        if not sd or not ed:
            continue
        loc_m = re.search(r"\(([^,]+),\s*([A-Z]{2})\)", text)
        city = loc_m.group(1).strip() if loc_m else ""
        state = normalize_state(loc_m.group(2)) if loc_m else "TBD"
        href_m = re.search(r'href="([^"]*ViewEvt[^"]*)"', tr, flags=re.I)
        item_url = f"https://usadiving.webpoint.us{href_m.group(1)}" if href_m else url

        name_part = text[: dm.start()].strip()
        name_part = re.sub(r"^[A-Z]\s+", "", name_part).strip()
        if not name_part:
            continue
        meets.append({
            "name": f"USA Diving: {name_part}",
            "start_date": sd,
            "end_date": ed,
            "state": state,
            "city": city,
            "venue": "",
            "level": "Diving",
            "lsc_or_org": "USA Diving",
            "course": "Diving",
            "source": "USA Diving WebPoint",
            "url": item_url,
            "priority": 7,
        })

    return meets, {"name": "USA Diving WebPoint", "url": url, "status": "ok", "count": len(meets)}


def load_auburn_fixtures() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if not AUBURN_FIXTURES_PATH.exists():
        return [], {"name": "Auburn University Official Schedule", "url": str(AUBURN_FIXTURES_PATH), "status": "missing", "count": 0}
    raw = json.loads(AUBURN_FIXTURES_PATH.read_text(encoding="utf-8"))
    meets: list[dict[str, Any]] = []
    for item in raw.get("meets", []):
        loc = item.get("location", "")
        city, state = "", "TBD"
        lm = re.search(r"^([^,]+),\s*([A-Z]{2})\b", loc)
        if lm:
            city = lm.group(1).strip()
            state = normalize_state(lm.group(2))
        name = item["name"]
        disc = item.get("discipline", "")
        lname = name.lower()
        if disc.strip().lower() == "diving" or "diving" in lname:
            level = "Diving"
            course = "Diving"
        elif any(k in lname for k in ("pro swim", "u.s. open", "us open")):
            level = "National / Pro"
            course = "LCM"
        else:
            level = "NCAA / College"
            course = "LCM" if "long course" in lname else "SCY"

        meets.append({
            "name": name,
            "start_date": item["start_date"],
            "end_date": item["end_date"],
            "state": state,
            "city": city,
            "venue": item.get("venue", ""),
            "level": level,
            "lsc_or_org": "Auburn University / SEC",
            "course": course,
            "source": "Auburn Athletics Official Schedule",
            "url": item.get("source_url", raw.get("source", "")),
            "priority": 9,
        })

    return meets, {
        "name": "Auburn University Official 2026-27 Schedule",
        "url": raw.get("source", ""),
        "status": "ok",
        "count": len(meets),
    }


def load_verified_json(path: Path, label: str, source_url: str, priority: int) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if not path.exists():
        return [], {"name": label, "url": source_url, "status": "missing", "count": 0}
    items = json.loads(path.read_text(encoding="utf-8"))
    for it in items:
        it["priority"] = priority
    return items, {"name": label, "url": source_url, "status": "ok", "count": len(items)}


def canonical_key(m: dict[str, Any]) -> str:
    n = m["name"].lower()
    n = re.sub(r"^202[6-8]\s+", "", n)
    n = re.sub(r"\b(mens?|men's|womens?|women's)\b", lambda x: "men" if x.group(0).startswith("m") else "women", n)
    if "tyr pro swim series" in n:
        return f"tyr-pro|{m['start_date']}|{m['state']}"
    if "speedo sectionals" in n or "spring sectionals" in n or "summer sectionals" in n:
        return f"sectionals|{m['start_date']}|{m['state']}|{m['city'].lower()}"
    if "toyota national championships" in n:
        return f"toyota-nationals|{m['start_date']}|{m['state']}"
    if "speedo junior national" in n:
        return f"junior-nationals|{m['start_date']}|{m['state']}"
    if "toyota u.s. open" in n or "toyota us open" in n or n.strip() == "u.s. open":
        return f"us-open|{m['start_date']}|{m['state']}"
    if "sec championships" in n or "sec swimming" in n:
        return f"sec-champs|{m['start_date']}|{m['state']}"
    if "ncaa" in n and "women" in n and ("division i" in n or "ncaa women" in n):
        return f"ncaa-d1-w|{m['start_date']}|{m['state']}"
    if "ncaa" in n and "men" in n and ("division i" in n or "ncaa men" in n):
        return f"ncaa-d1-m|{m['start_date']}|{m['state']}"
    if "futures" in n and "championship" in n:
        c = "multi" if m["state"] == "TBD" else m["city"].lower()
        return f"futures|{m['start_date']}|{m['state']}|{c}"
    if "western zone age group" in n:
        return f"wz-ag|{m['start_date']}|{m['state']}"

    core = re.sub(r"[^a-z0-9]+", "", n)[:40]
    return f"{m['start_date']}|{m['state']}|{core}"


def normalize_and_dedupe(raw_meets: list[dict[str, Any]], today: dt.date) -> list[dict[str, Any]]:
    by_key: dict[str, dict[str, Any]] = {}
    for m in raw_meets:
        sd = m.get("start_date", "")
        ed = m.get("end_date", "") or sd
        try:
            d1 = dt.date.fromisoformat(sd)
            d2 = dt.date.fromisoformat(ed)
            if d2 < d1:
                ed = sd
        except ValueError:
            continue

        state = normalize_state(m.get("state", "TBD"))
        state_name = US_STATES.get(state, "TBD / Multi-Site")
        name = (m.get("name") or "").strip()
        if not name:
            continue

        rec = {
            "name": name,
            "start_date": sd,
            "end_date": ed,
            "state": state,
            "state_name": state_name,
            "city": (m.get("city") or "").strip(),
            "venue": (m.get("venue") or "").strip(),
            "level": m.get("level") or "LSC / Club / Age-Group",
            "lsc_or_org": (m.get("lsc_or_org") or "").strip(),
            "course": (m.get("course") or "TBD").strip(),
            "status": make_status(ed, today),
            "source": (m.get("source") or "").strip(),
            "url": (m.get("url") or "").strip(),
            "_priority": int(m.get("priority", 5)),
        }

        key = canonical_key(rec)
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = rec
        else:
            if rec["_priority"] > existing["_priority"]:
                if not rec["venue"] and existing["venue"]:
                    rec["venue"] = existing["venue"]
                if not rec["city"] and existing["city"]:
                    rec["city"] = existing["city"]
                if rec["course"] == "TBD" and existing["course"] != "TBD":
                    rec["course"] = existing["course"]
                by_key[key] = rec
            else:
                if not existing["venue"] and rec["venue"]:
                    existing["venue"] = rec["venue"]
                if not existing["city"] and rec["city"]:
                    existing["city"] = rec["city"]
                if existing["course"] == "TBD" and rec["course"] != "TBD":
                    existing["course"] = rec["course"]

    final_list = sorted(by_key.values(), key=lambda x: (x["start_date"], x["end_date"], x["state"], x["name"]))
    seen_ids: set[str] = set()
    cleaned: list[dict[str, Any]] = []
    for rec in final_list:
        rec.pop("_priority", None)
        base_id = f"us-{rec['start_date']}-{rec['state'].lower()}-{slugify(rec['name'])}"
        uid = base_id
        n = 2
        while uid in seen_ids:
            uid = f"{base_id}-{n}"
            n += 1
        seen_ids.add(uid)
        cleaned.append({"id": uid, **rec})

    return cleaned


def validate_meets(meets: list[dict[str, Any]]) -> None:
    required = [
        "id", "name", "start_date", "end_date", "state", "state_name",
        "city", "venue", "level", "lsc_or_org", "course", "status", "source", "url",
    ]
    for i, m in enumerate(meets):
        for k in required:
            if k not in m:
                raise ValueError(f"Meet #{i} missing field {k}")
        d1 = dt.date.fromisoformat(m["start_date"])
        d2 = dt.date.fromisoformat(m["end_date"])
        if d2 < d1:
            raise ValueError(f"Meet {m['id']} has end_date < start_date")
        if m["state"] != "TBD" and m["state"] not in US_STATES:
            raise ValueError(f"Meet {m['id']} has invalid state {m['state']}")
        if m["status"] not in ("upcoming", "completed"):
            raise ValueError(f"Meet {m['id']} has invalid status {m['status']}")


def write_summary(payload: dict[str, Any]) -> None:
    lines = [
        "# US Swimming & Diving Calendar — Summary",
        "",
        f"- **Updated:** {payload['updated_at']}",
        f"- **Total meets:** {payload['total_meets']} ({payload['upcoming_meets']} upcoming, {payload['completed_meets']} completed)",
        f"- **States covered:** {payload['states_covered']} of 51 (50 states + DC)",
        f"- **States with 0 meets:** {', '.join(payload['states_missing']) if payload['states_missing'] else 'None (all 50 states + DC covered!)'}",
        "",
        "## Breakdown by Level",
        "",
        "| Level | Meets |",
        "| --- | ---: |",
    ]
    for lvl, cnt in sorted(payload["counts_by_level"].items(), key=lambda x: (-x[1], x[0])):
        lines.append(f"| {lvl} | {cnt} |")

    lines.extend([
        "",
        "## Breakdown by State",
        "",
        "| State | Code | Meets |",
        "| --- | --- | ---: |",
    ])
    for code, name in sorted(US_STATES.items(), key=lambda x: x[1]):
        cnt = payload["counts_by_state"].get(code, 0)
        lines.append(f"| {name} | {code} | {cnt} |")
    if payload["counts_by_state"].get("TBD", 0):
        lines.append(f"| TBD / Multi-Site | TBD | {payload['counts_by_state']['TBD']} |")

    lines.extend([
        "",
        "## Sources",
        "",
        "| Source | Status | Raw Records | URL |",
        "| --- | --- | ---: | --- |",
    ])
    for s in payload["sources"]:
        lines.append(f"| {s['name']} | {s['status']} | {s['count']} | {s['url']} |")

    OUT_SUMMARY.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    today = dt.date.today()
    live_tasks = [
        fetch_usa_swimming,
        fetch_usms,
        fetch_rays_open_water,
        fetch_pacific_swimming,
        fetch_snake_river_lsc,
        fetch_gwu_schedule,
        fetch_usa_diving_webpoint,
    ]

    all_raw: list[dict[str, Any]] = []
    sources: list[dict[str, Any]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=7) as ex:
        futs = [ex.submit(fn) for fn in live_tasks]
        for fut in futs:
            m_list, s_meta = fut.result()
            all_raw.extend(m_list)
            sources.append(s_meta)

    for m_list, s_meta in [
        load_auburn_fixtures(),
        load_verified_json(
            DATA_DIR / "verified_ncaa_championships_2027.json",
            "NCAA & Conference Championships (Verified Official Dates)",
            "https://www.ncaa.com/news/ncaa/article/2026-12-21/2027-ncaa-winter-sports-championship-schedule",
            10,
        ),
        load_verified_json(
            DATA_DIR / "verified_high_school_2026_27.json",
            "2026-27 US High School State Championships (SwimSwam)",
            "https://swimswam.com/schedule-dates-of-all-u-s-high-school-state-swim-meets-in-2026-27-school-year/",
            8,
        ),
    ]:
        all_raw.extend(m_list)
        sources.append(s_meta)

    meets = normalize_and_dedupe(all_raw, today)
    validate_meets(meets)

    counts_by_state = dict(sorted(Counter(m["state"] for m in meets).items()))
    counts_by_level = dict(sorted(Counter(m["level"] for m in meets).items()))
    covered_codes = sorted(c for c in counts_by_state if c in US_STATES)
    missing_codes = sorted(c for c in US_STATES if c not in counts_by_state)

    payload = {
        "updated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "calendar_scope": "United States Swimming & Diving (50 States + DC)",
        "total_meets": len(meets),
        "upcoming_meets": sum(1 for m in meets if m["status"] == "upcoming"),
        "completed_meets": sum(1 for m in meets if m["status"] == "completed"),
        "states_covered": len(covered_codes),
        "states_missing": missing_codes,
        "counts_by_state": counts_by_state,
        "counts_by_level": counts_by_level,
        "sources": sources,
        "meets": meets,
    }

    OUT_JSON.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    write_summary(payload)

    print(
        f"OK: wrote {payload['total_meets']} meets "
        f"({payload['upcoming_meets']} upcoming, {payload['completed_meets']} completed) "
        f"covering {payload['states_covered']}/51 states+DC -> {OUT_JSON}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
