# Transatlantic Swim Dive

Swimming and diving news from both sides of the Atlantic, covering **senior athletes (18+), plus swimmers 16 and over at national championships and regional meets**.

This is an unofficial fan site, independent of any university, club or national swimming federation.

The public site is [https://transatlanticswimdive.co.uk/](https://transatlanticswimdive.co.uk/).

## Age rule

Only publish an article if every athlete it names is 18 or over, with one exception: an article reporting a **national championship or a regional meet** may also name swimmers aged **16 and over**, because they already appear in the published national and regional results (rule set by Sean Hamilton, 14 Dec 2026). The U.S. Open counts as a national championship. Nobody under 16 is ever named. Otherwise, every athlete named must be 18 or over: college swimmers and divers, senior internationals, senior national meets, para seniors and masters. Outside national championships and regional meets, do not publish age-group, junior, youth, development or novice meets, or any article that names someone who is, or plausibly is, under 18. At national championships and regional meets, leave out anyone who is, or plausibly is, under 16. Age means age on the day of the meet, confirmed from the official results. Where results list age at 31 December, only ages of 17 and over are treated as confirmed 16-plus at the meet. When unsure, leave it out. An article that names someone who does not meet the rule may be rewritten to drop that name (refer to them generically, for example "a 14-year-old from X club"), but only if the article still stands without them. Otherwise leave the whole article out.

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
- `region`, `clubs` and `swimmers` feed the filters on the Swimming page. List only athletes who meet the age rule above (18 or over, or 16 or over at national championships and regional meets). The region filter uses, in this order, `UK`, `USA`, `Ireland`, `Northern Ireland`, `England`, `Scotland`, and `Wales`. Aliases such as `US` or `South West England` are mapped at build time; see [`_data/regions.yml`](_data/regions.yml). Comma-separated values are allowed when a story covers more than one region.
- An article in `articles/` with no region is treated as region `USA` and club `Auburn University`.
- Tags for an existing file can also go in [`_data/article_tags.yml`](_data/article_tags.yml), keyed by filename without `.md`.
- Keep the opening `#` headline. Quote any value that contains a colon.

## Pages

| Page | URL |
| --- | --- |
| News | `/` |
| Swimming | `/swimming/` |
| Articles (same list as Swimming) | `/articles/` |
| Diving | `/diving/` |
| Links | `/links/` |
| About | `/about/` |

The News page mixes swimming and diving headlines, newest first. A ticker at the top of that page scrolls the latest lines, with world records first (a WR badge). Set `world_record: true` in an article’s front matter, or mention “world record” in the title, summary or tags. Extra ticker lines can go in [`_data/ticker.yml`](_data/ticker.yml).

## GitHub Pages

Deploys are built by [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main`. In the repository settings, **Pages → Build and deployment → Source** must be **GitHub Actions**.

## Preview locally

```bash
gem install jekyll -v 3.10.0
jekyll serve --baseurl ""
```

The live site is served at the domain root (baseurl is empty).
