# Legacy v1 Implementation (Archived)

This directory holds the original v1 static-JSON Carol Tracker implementation that previously lived at the project root (`server.js` and `public/`):

- `server.js` — Legacy single-file Express server backed by `data/carol-state.json`
- `public/` — Legacy vanilla HTML/CSS/JS frontend (`index.html`, `app.js`, `styles.css`)

**Why it is retained:** Kept strictly as historical reference from early iteration #1.

**Production status:** Disabled and isolated. No `package.json` script or production entrypoint imports or runs anything in `legacy/`. The production application runs exclusively via `server/index.js`, `server/app.js`, `client/`, and MySQL (`database/home_carols.sql`).
