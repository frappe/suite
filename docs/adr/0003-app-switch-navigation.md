---
status: accepted
date: 2026-12-05
ticket: NAV-01
---

# Navigate first on app switches, with a pending-area quick win first

Suite moves to navigate-first routing for area switches (`NAV-08`), and ships an immediate pending-area highlight in the shell (`NAV-04`) first as a quick win while the router refactor is built.

## Context

Clicking an app in the rail (Drive, Mail, Calendar, Meet, People, Admin, Home) currently waits until the full guard chain and lazy route chunks finish before `currentRoute` updates:

- `frontend/src/router/index.ts` awaits `ensureAreaRoutesLoaded(areaId)` inside `router.beforeEach`, dynamically registers the area routes, removes the placeholder, and returns `to.fullPath`, which restarts the navigation.
- Area data guards (such as `mailGuard` and `calendarGuard`) and lazy layout/page chunks also resolve before `currentRoute` changes.
- Because `RailItem.vue` derives its active state from `route.matched` and `ShellLayout.vue` / `App.vue` derive `activeArea` from `route.meta`, the rail highlight and app frame stay frozen on the previous app until everything finishes.
- `wayfinder/unified-frontend/unified-frontend-spec.md` (§3.4) expects an area switch to show the sidebar skeleton for a moment while the page chunk loads. The current router makes `RouteLoading` unreachable for signed-in users.
- `frontend/src/composition/DocumentHost.vue` already proves the navigate-first pattern inside Suite: the route lands first, paints a skeleton header, and loads the document session and editor surface asynchronously.

## Decision

Adopt **Option A (navigate first, load area after)** for the router, rolled out in two steps:

1. **Quick win (`NAV-04`):** Track a `pendingArea` on rail/nav activation so the rail highlight and shell frame update on the click frame, reverting if navigation fails or is cancelled.
2. **Router refactor (`NAV-08`) and skeletons (`NAV-09`):** Register area route groups at boot with lazy children (or allow the area route to land immediately without `return to.fullPath` restarts) so `currentRoute` updates on click and the app frame renders its sidebar and pane skeletons while chunks and data load.

Prefetching available area chunks on hover, focus, and idle (`NAV-05`) complements both steps and ships independently.

## Considered Options

- **Option A1 (Chosen): Navigate first (`NAV-08`), with `NAV-04` shipped first as a quick win.** Delivers instant visual feedback immediately via `NAV-04`, then removes navigation restarts and unlocks true per-app frame skeletons in `NAV-08` and `NAV-09`.
- **Option A2: Navigate first (`NAV-08`) directly without `NAV-04`.** Avoids temporary pending-area state, but delays any user-visible switch improvement until the full size-L router refactor lands.
- **Option B: Keep guarded navigation and cover the wait with `NAV-04`, `NAV-05`, `NAV-06`, and `NAV-07`.** Lower router risk and avoids `NAV-08`, but cold un-prefetched clicks still freeze the content pane on the previous app and cannot show the §3.4 frame skeleton during chunk loads.

## Consequences

- `NAV-04` is unblocked and moves to `Ready`.
- `NAV-08` remains a launch gate (blocked on `NAV-04`), followed by `NAV-09` for per-app sidebar and pane skeletons.
- Deep links, guest routes, onboarding redirects, admin capability checks, `redirectOldPath`, and `takeLinkFragment` must be preserved by `NAV-08`.
- Once `NAV-08` lands, `currentRoute` itself updates immediately on click and any temporary `pendingArea` shim from `NAV-04` can be simplified or removed.

## Implementation note (`NAV-08`)

- A signed-in switch to an area whose code has not loaded lands on that area's placeholder route at once. The router loads the area's routes after landing, then replaces the landed location with the same URL so the real route, its guards and its page take over. The replace adds no history entry, and it is skipped when a later navigation has started.
- The first navigation of a page load and every guest navigation still load the area before landing. Nothing is on screen yet during the first navigation, and the real route decides the frame (a meeting or a mail message opens without the shell). Guest access depends on the real route's `allowGuest`, which the placeholder does not know.
- While the area's code loads behind the landed placeholder route, the content pane shows the area's frame skeleton (`NAV-09`).
- Area guards now run during the replace, after the user has already landed. Today every area entry guard redirects; none returns `false`. Future area guards should also redirect rather than cancel, because a cancelled replace leaves the user on the loading view instead of returning them to the previous app.

## Implementation note (`NAV-09`)

- Each `AreaDefinition` declares its frame shape as `skeleton`: the area sidebar title, if the area draws a sidebar, and the pane kind (`list`, `calendar`, or `page`). The shell renders that shape in `AreaFrameSkeleton.vue` with no product branch.
- The placeholder route imports the skeleton synchronously, so a cold click draws the frame on the first render with no network wait. The skeleton is about 1 KiB and is built only from components the shell already loads.
- The skeleton draws the platform `AreaSidebar` in its loading state, so the sidebar width and borders do not move when the page replaces it. The rail is not part of the route and never moves.
- On desktop, list and page panes draw the frappe-ui `PageHeader`, as the real list and page views do. Below the `sm` breakpoint, the skeleton draws a 56px header in place of the root view's phone title header. Calendar panes get it from `pane: 'calendar'`; other areas, such as Mail, opt in with `phoneHeader`. The calendar pane drops its padding and grid border below `sm`, as the mobile calendar does.
- An area whose route owns the phone chrome (`phoneChrome: 'page'`) can declare `shellPhoneChrome(path)`. While the skeleton is shown on a phone at a path where the real layout keeps the shell bottom navigation, the skeleton requests it too, so the navigation stays visible and the pane does not resize when the page mounts. Mail declares it for its list views and not for a single message.
