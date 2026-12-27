# Copy, paste, move and drag: browser checks

These drive the real app (production build, real migrations) in Chromium. They cover each way of doing each thing: mouse, touch and keyboard, on the everyday screen and in Edit mode.

They never touch Supabase: the database is a local Postgres, and `gateway.mjs` stands in for sign-in.

You need Postgres 16+ with `btree_gist` and `pgcrypto`, the [PostgREST](https://github.com/PostgREST/postgrest/releases) binary, and Playwright with Chromium.

1. Start a throwaway Postgres on port 5499, then run `e2e/setup.sh`. It drops and rebuilds a database called `app`.
   `20260912050000_fix_missing_quality_multiselect_functions.sql` is expected not to apply (its function already exists).
2. `postgrest e2e/postgrest.conf`
3. `node e2e/gateway.mjs serve`
4. `VITE_SUPABASE_URL=http://127.0.0.1:3398 VITE_SUPABASE_PUBLISHABLE_KEY=local npx vite build --outDir /tmp/e2e-dist`, then `npx vite preview --outDir /tmp/e2e-dist --port 5199 --host 127.0.0.1`
5. `e2e/run.sh`

| File | Covers |
| --- | --- |
| `activities.mjs [touch]` | Activities and main tiles on the everyday screen (`PHONE=1` for a phone-sized screen) |
| `edit-mode.mjs [touch]` | The main row and a tile's window in Edit mode |
| `keyboard.mjs` | Ctrl/Cmd + C and V |
| `header.mjs [touch]` | Header buttons and state tiles |
| `rules.mjs` | What the server allows, and that logged history follows a move |

Not covered: Safari, and a physical iPad.
