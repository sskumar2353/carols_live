# Christmas Carols — Live Group Coordination UI/UX Design System

## 1. Product Ethos & Visual Identity
- **Positioning:** *“Google Maps + live group coordination + simple community board + Christmas Carol schedule.”*
- **Tone:** Warm, modern, calm, and trustworthy church/community coordination dashboard — subtle festive dignity without childish or retail-shopping aesthetics.
- **Core UX Principle:** Within 3 seconds of opening the site, any late joiner can answer:
  1. *Where are the carols now?* (`📍 WE ARE HERE`)
  2. *How do I get there?* (`NAVIGATE TO CURRENT HOUSE`)
  3. *Which house is next & what is completed?*
  4. *What is tomorrow's schedule?*
  5. *Is anyone requesting pickup?*
  6. *Are there any important announcements?*

---

## 2. Color Palette & Semantic Tokens

| Token | Hex | Usage |
|---|---|---|
| `--bg-canvas` | `#FAF7F2` | Warm cream primary page background |
| `--bg-surface` | `#FFFFFF` | Soft elevated cards & modals |
| `--bg-subtle` | `#F2ECE2` | Secondary pills, table headers, input fills |
| `--pine-900` | `#0B2E22` | Deep evergreen headers & dark hero contrast |
| `--pine-800` | `#0F3D2E` | Primary brand pine green (buttons, active nav, LIVE card) |
| `--pine-700` | `#175742` | Hover states & secondary accents |
| `--pine-100` | `#E4EFEA` | Soft emerald status tint |
| `--crimson-600` | `#B8322E` | Warm festive red (`LIVE NOW` pulse, urgent pickup badge, alerts) |
| `--crimson-100` | `#FBEAE9` | Soft red tint for pickup & live badges |
| `--gold-500` | `#C9962D` | Burnished gold highlights (NEXT house ring, pinned announcements, star) |
| `--gold-100` | `#FBF3DF` | Warm gold surface tint |
| `--ink-900` | `#18211D` | Primary readable body & headings |
| `--ink-600` | `#4E5D56` | Secondary metadata & addresses |
| `--ink-400` | `#809188` | Timestamps & muted labels |
| `--border-soft` | `#E6DFD3` | Subtle warm borders |

### Status Semantics
- `AT HOUSE`: Deep Pine `#0F3D2E` + Crimson `LIVE` dot (`#B8322E`)
- `MOVING`: Burnished Gold `#C9962D`
- `BREAK`: Warm Amber `#D97706`
- `COMPLETED FOR TODAY`: Slate Emerald `#2E6F56`

---

## 3. Typography & Spacing Scale
- **Display Serif:** `Fraunces` (600, 700) — Church title, Current House headline, hero warmth
- **UI Sans:** `Plus Jakarta Sans` (400, 500, 600, 700) — Navigation, cards, buttons, community feed
- **Telemetry Mono:** `JetBrains Mono` (500) — Coordinates, live timestamps, countdowns
- **Radii:** `20px` (Hero/Primary cards), `14px` (Sub-cards), `10px` (Inputs/Buttons), `999px` (Status pills)
- **Shadows:** Soft warm elevation `0 8px 30px rgba(15, 61, 46, 0.07)`

---

## 4. Responsive Architecture

### Mobile (`< 1024px`) — Mobile-First Priority
- Sticky compact top header (`Christmas Carols`, Live WS indicator, quick `Join` / `Pickup` action)
- Single-column stacked cards prioritizing `"WHERE ARE THE CAROLS NOW?"`
- Fixed **5-tab Bottom Navigation Bar**:
  - `Home` | `Current` | `Schedule` | `Community` | `Profile`
- Role-aware floating/header shortcut to **Coordinator** or **Admin** dashboard when authorized.

### Desktop (`>= 1024px`) — 3-Zone Coordination Dashboard
- **Left Sidebar (248px):** Brand + Role badge + Navigation (`Home`, `Current Location`, `Map`, `Schedule`, `Completed Houses`, `Upcoming Houses`, `Community`, `Pickup Requests`, `Announcements`, `Profile`, plus `Coordinator Dashboard` / `Admin Dashboard` by role)
- **Main Content (Flexible center):** Active view (`Home` shows Current House + Map + Next House + Today's Schedule + Community preview)
- **Right Rail (340px):** `NEXT HOUSE` spotlight card, Pinned Announcements, Active Pickup Requests, Live Activity Timeline

---

## 5. Complete 20-Screen Map

1. **Login** (`/login` view) — Simple mobile number login for regular users; mobile + passcode for Coordinator/Admin (structured for future OTP verification).
2. **Registration** (`/register` view) — Name + Mobile Number only (`role` locked to `user` server-side).
3. **Home** (`/home`) — Centered on `"WHERE ARE THE CAROLS NOW?"`, `WHERE ARE THE CAROLS?` & `JOIN THE CAROLS` CTAs, Live Current House card, Map preview, Navigate button, Next House, Today's Progress, Upcoming, Pickup Requests, Announcements, Community Feed.
4. **Current Location** (`/current`) — Focused `📍 WE ARE HERE` view, status badge, coordinator & timestamp, map, 1-tap `NAVIGATE TO CURRENT HOUSE`, and `JOIN CAROLS` live sheet.
5. **Map** (`/map`) — Full interactive Leaflet map with Current House pulsing marker, Upcoming pins, Completed pins, opt-in User GPS location, and direct Maps navigation.
6. **Schedule** (`/schedule`) — Date tabs (`Today` grouped by `COMPLETED`, `CURRENTLY VISITING`, `UP NEXT`; `Tomorrow`; `Upcoming Days`) with status badges (`Scheduled`, `Current`, `Completed`, `Skipped`, `Rescheduled`).
7. **Completed Houses** (`/completed`) — Chronological list of visited homes with completion times, addresses, and map links.
8. **Upcoming Houses** (`/upcoming`) — Prominent `NEXT` house card followed by `Then:` sequence.
9. **Community** (`/community`) — Public Global Community Feed (no 1-on-1 chat), optional location links, pickup tags, author delete & moderator delete.
10. **Create Post** (Composer modal/drawer on Community & Home) — Short public update + optional one-tap GPS share.
11. **Pickup Request** (`NEED A PICKUP?` modal + `/pickups` view) — Message, people count, explicit opt-in GPS share, `VIEW LOCATION` on map, coordinator/helper resolution.
12. **Announcements** (`/announcements`) — Official coordinator/admin updates with `PINNED` support.
13. **User Profile** (`/profile`) — User name, mobile, role, active carol join status, sign-in/register/logout, and testing credentials reference.
14. **Coordinator Dashboard** (`/coordinator`) — Mobile-speed action grid: `UPDATE CURRENT HOUSE`, `MARK COMPLETED`, `MOVE TO NEXT HOUSE`, `VIEW SCHEDULE`, `POST ANNOUNCEMENT`, `VIEW REQUESTS`.
15. **Update Current House** (Coordinator modal/panel) — Pick scheduled house OR add new house, address, interactive click-on-map picker, `"Use Current GPS"`, status selector.
16. **Admin Dashboard** (`/admin`) — Live summary & management hub.
17. **Manage Houses** (Admin tab) — Add, Edit, Delete houses, coordinates, host contact.
18. **Manage Schedule** (Admin tab) — Create, edit, reorder sequence, reschedule dates, mark statuses.
19. **Manage Users & 5 Coordinators** (Admin tab) — Search users, activate/deactivate, view registration dates, manage the **exact 5 authorized coordinator slots**.
20. **Activity Logs** (Admin/Coordinator tab) — Auditable timeline of every coordinator house update and status change.
