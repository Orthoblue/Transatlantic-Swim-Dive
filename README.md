# Transatlantic Swim Dive

Swimming and diving news from both sides of the Atlantic, covering **swimmers and divers aged 16 and over**.

This is an unofficial fan site, independent of any university, club or national swimming federation.

The public site is [https://www.transatlanticswimdive.co.uk/](https://www.transatlanticswimdive.co.uk/).

## Age rule

Swimmers and divers aged **16 or over** are named in full, in any kind of article: national, regional, international, para, college, squad announcements and masters (rule set by Sean Hamilton, 14 Dec 2026, for swimmers and later the same day for divers; it widened an earlier national/regional-only exception). Swimmers and divers **under 16**, and any swimmer born in 2010 whose exact date of birth confirming they were 16 or over on the day of the meet is not confirmed, may be named by **surname only**: no first name anywhere, including the headline, summary, prose, tables and the front matter `swimmers:` list (change made by Sean Hamilton, 19 Dec 2026; previously nobody under 16 was named). Do not publish age-group, development or novice meets. Age means age on the day of the meet, confirmed from the official results or another reliable source. Where results list age at 31 December, only ages of 17 and over are treated as confirmed 16-plus at the meet. When unsure, leave it out. Where an under-16 swimmer's surname cannot be confirmed from an official source, refer to them generically (for example "a 14-year-old from X club").

The results dashboards are not on this site because they include junior and age-group athletes.

A daily sync at 9 AM US Central now publishes eligible articles from the family site to this site, after the age check above (set up at Sean Hamilton's request, 14 Dec 2026).

## Add an article

Commit a Markdown file to `articles/` (or `diving/articles/` for diving) on `main`. The home page and the archive list it automatically.

**Path:** `articles/YYYY-MM-DD-meet-slug.md`

```markdown
---
title: "Headline"
date: 2026-11-21
meet: "Meet name"
location: "City"
region: "USA"
clubs:
  - Auburn University
swimmers:
  - Zoey Zeller
summary: "One or two sentences for the home page."
---

# Headline

The story, then results tables, then a Sources list of URLs.
```

- `date` is an unquoted `YYYY-MM-DD`, the meet's final day. It orders the lists, newest first.
- `author` is optional: the writer's name, for example `author: "First Last"`. When set, the article header and the headline cards show "By First Last", and the page's structured data names that person as the author. Leave it out and nothing changes.
- Audio reports in [`_data/audio_reports.yml`](_data/audio_reports.yml) can carry optional `presenter` and `producer` fields. When either is set, the latest-audio card on the News page and the `/audio/` list show "Presented by X · Produced by Y".
- `region`, `clubs` and `swimmers` feed the Swimming page search and filters. Keyword search also matches title, summary and meet name. The page filters by region, club, category and month. Athletes aged 16 or over are listed by full name; under-16s and unconfirmed 2010-born swimmers are listed by surname only, per the age rule above. The region filter uses, in this order, `UK`, `USA`, `Ireland`, `Northern Ireland`, `England`, `Scotland`, and `Wales`. Aliases such as `US` or `South West England` are mapped at build time; see [`_data/regions.yml`](_data/regions.yml). Comma-separated values are allowed when a story covers more than one region. Category is derived at build time from the filename, `kicker` and `meet`.
- The Club dropdown lists a club under its home region from [`_data/club_regions.yml`](_data/club_regions.yml), not under every region tagged on a multi-region recap. `UK` includes England, Scotland, Wales and Northern Ireland clubs; `Ireland` includes Republic of Ireland and Northern Ireland clubs; US and NCAA clubs appear only under `USA`. Add a new club to that file when it is first tagged. If a tagged club is missing, the page infers a home region from single-region recaps; if that is unclear, the club is listed only when Region is All.
- An article in `articles/` with no region is treated as region `USA` and club `Auburn University`.
- Tags for an existing file can also go in [`_data/article_tags.yml`](_data/article_tags.yml), keyed by filename without `.md`.
- Keep the opening `#` headline. Quote any value that contains a colon.

## Pages

| Page | URL |
| --- | --- |
| News | `/` |
| Swimming | `/swimming/` |
| Articles (same list as Swimming) | `/articles/` |
| Calendar (GB) | `/calendar/` |
| Ireland calendar | `/ireland-calendar/` |
| USA calendar | `/us-calendar/` |
| Diving | `/diving/` |
| Audio reports | `/audio/` |
| Podcast | `/podcast/` |
| Links | `/links/` |
| About | `/about/` |

The [Calendar](calendar/index.html) link in the main navigation opens `/calendar/`, the GB meets calendar for England, Wales and Scotland. Sibling pages at `/ireland-calendar/` and `/us-calendar/` use the same GB | Ireland | USA switcher. Refresh GB and Ireland data with `python3 scripts/update_calendar.py`. The script can also take a local Swim Ulster PDF with `--ulster-pdf`, or retag an existing combined file with `--from-existing`. Refresh the USA calendar with `python3 scripts/update_us_calendar.py`. Schedules change, so confirm dates, entry deadlines and licensing with the official host.

The News page mixes swimming and diving headlines, newest first. A ticker at the top of that page scrolls the latest lines, with world records first (a WR badge). Set `world_record: true` in an article’s front matter, or mention “world record” in the title, summary or tags. Extra ticker lines can go in [`_data/ticker.yml`](_data/ticker.yml).

## Podcast

The Transatlantic Swim Dive Podcast is hosted on an external podcast host (Spotify for Creators, which distributes to Spotify, Apple Podcasts and the other apps). The [Podcast page](podcast.html) at `/podcast/` sits alongside Audio reports and shows the latest episode plus the other recent episodes: one audio player for the latest, titles and dates, the cover art, and buttons to Apple Podcasts and Spotify. The full archive lives on those hosts.

Settings, the latest episode and the recent list are in [`_data/podcast.yml`](_data/podcast.yml). Until the show exists, `show.host_url` holds a `PLACEHOLDER` value and the page says "coming soon" instead of showing a link; set the real URL to switch the button on. Each week, replace `latest:` (and `recent:` when needed) and swap the MP3: add `podcast-src/episodes/<file>.mp3.NN` (base64 chunks of 600000 characters, `.00`, `.01`, ...) and delete the previous episode's chunks; the "Decode podcast media" step in the Pages workflow joins them into `podcast/episodes/<file>.mp3`, like the audio reports. Every episode must follow the age rule above.

The site also publishes [`/feed.xml`](feed.xml), [`/sitemap.xml`](sitemap.xml) and [`/robots.txt`](robots.txt). Canonical URLs use `https://www.transatlanticswimdive.co.uk`.

## GitHub Pages

Deploys are built by [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main`. In the repository settings, **Pages → Build and deployment → Source** must be **GitHub Actions**.

## Preview locally

```bash
gem install jekyll -v 3.10.0
jekyll serve --baseurl ""
```

The live site is served at the domain root (baseurl is empty).
