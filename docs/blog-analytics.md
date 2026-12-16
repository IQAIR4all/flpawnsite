# Blog performance tracking

Published pages use Vercel Web Analytics and the shared `/event-tracking.js` handler.
No per-post event names or registration list are needed.

## Events

| Event | Data | Meaning |
| --- | --- | --- |
| Blog Post Click | `blog` | An article link clicked from `/blog.html` (also `/blog`, and es/ht listing variants). Captures the destination post, including future cards, without per-card event tags. |
| Blog Post View | `blog` | One event per post page load, identified by the filename slug. Reloads count again; this is not a unique visitor count. |
| Blog Read Progress | `blog`, `percent` | 25, 50, 75, and 100, at most once each per page load after scrolling. Measures the portion of `main article` reached by the bottom of the viewport, not proof the visitor read the text. |
| Blog Link Click | `blog`, `destination` | Link from the post's main content. Internal destinations include only the pathname; external destinations include only the hostname. Excludes same-page anchors, phone/email links, and links already covered by CTA/directions events. |
| Phone Click | `blog` on blog posts | Existing phone-click event, now attributed to its source post. This is a click, not a completed call. |
| Directions Click | `location`, `blog` on blog posts | Existing directions event, now attributed to its source post. |
| CTA Click | `label`, `page` | Existing action-button event. `page` already identifies the source post. |

Open the project's **Analytics** page, scroll to **Events**, select an event, and use its `blog` property to compare articles (or `page` for CTA Click). With a `/blog.html` page filter, use **Blog Post Click** to compare which articles visitors open from the listing. Clear that page filter to see post views, reading progress, and contact events recorded on individual article pages. Standard pageviews/visitors remain available separately. These new events start collecting only after deployment; they do not backfill historical interactions. Blocked analytics may prevent collection.

## Future posts

Create future posts from a current published blog page in `flpawnsite/`, retaining:

- A `blog-<slug>.html` filename (extensionless URLs are also recognized; optional `es/` and `ht/` prefixes are supported).
- `<script defer src="/event-tracking.js"></script>` and the existing Vercel Analytics bootstrap/insights script, in their current order.
- A `<main><article>…</article></main>` content structure for reading progress.
- Existing `data-cta-label` or `data-directions-location` attributes for action buttons/directions links, as applicable.

The shared script automatically derives the post identifier, including for filenames not yet created. A page without the shared scripts cannot emit these events. The coverage tests check every published `blog-*.html` file so omitted script tags or article landmarks are caught.

Run: `node --test tests/blog-analytics.cjs tests/analytics.cjs`.

Reference: https://vercel.com/docs/analytics/custom-events
