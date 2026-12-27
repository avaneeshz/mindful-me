# Copy, paste, move and drag-and-drop — what was built, and where

This is a handover for a fresh investigation. It records everything built for copy, paste, move,
drag-and-drop and "make a main tile", exactly as it is in the code on `develop`/`main`
(release PR #206, merge commit `8d2622b`), plus what was tested, what was not, and what is known
to be thin. It was written from the code, not from memory. Where something is a guess, it says so.

The user reports that copy/paste "is not working as expected in many places". No specific failing
steps were captured before this handover, so the first job of the next session is to reproduce the
failures on the real preview (signed in, real backend) and list them. Nothing below has been
verified against the real backend through the UI; see **What was and was not tested**.

---

## 1. The product rules that were agreed

These came from the user over several rounds. They are the intended behaviour; anything that
differs is a bug or a gap.

**Activities (the items inside a tile's list)**
- Copy / paste / move with multi-select, Ctrl/Cmd+C and Ctrl/Cmd+V, a long-press menu, and
  drag-and-drop from an open tile onto another tile, with a **Move to / Copy to** choice.
- Copy-paste works **across frames**. Drag-and-drop works **only within a frame**.
- A **copy takes forms only** (fields, options, colour, icon, note titles, hidden flag, disappear
  rule, selected parameter options, sub-activities) and **never the logged history**.
- A **move carries the history** along (history references the activity id, which doesn't change).
- A copy is independent of the original.

**Main-row tiles ("direct tiles")**
- Any top-level activity can become a main tile that opens its form directly (no list).
- The user chooses **Move** or **Keep original (copy)**.
- A main tile can go back to being a normal activity with **Remove from main row…**, into a tile
  the user picks.
- A normal (list) tile can never become a main tile, and a main tile holds exactly one activity.

**Header buttons**
- Copy everything inside a button: fields and their options, note types, checklist items.
- Offered as **forms only** or **with log data**.
- Paste into another category or another frame.
- **No drag-to-copy** (explicitly cancelled). Copy is Ctrl/Cmd+C or the long-press / right-click
  menu. Dragging a button between categories only **moves** it (that drag already existed).

**State tiles**
- Copy/paste including the header buttons inside them, across frames and categories.
- **No drag-to-copy.**

**Naming of pasted copies**
- A " (n)" suffix is added **only** when the same name already exists in the destination.
- "(1)", "(2)" ... are not stacked ("Yoga (1)" copies to "Yoga (2)", never "Yoga (1) (1)").
- Scope of the check differs by item (see the table in section 3).

**Errors**
- If the server refuses or fails, the user must see a message and the screen must match what is
  saved (the optimistic change is rolled back).

**Explicitly dropped** (do not rebuild without asking the user)
- Database-enforced unique names for header buttons and state tiles across a frame (migration
  `20261206`). Production already has same-name buttons in one frame (459 groups, 7 users), so
  that rule was removed from the repo, the test project and the app. Existing names are untouched.
- Dragging a header button or state tile to copy it.
- Lumen (the second interface) was left as it was.

---

## 2. Architecture in one picture

```
UI (components)  ->  hooks (state/)  ->  API (api/)  ->  Postgres RPC (supabase/migrations)
                          |
                  domain/ (pure rules)      lib/ (clipboard stores, browser storage)
```

- The copy buffer holds **only ids** (plus the frame they were copied in). It lives in browser
  storage, so a copy survives switching frames (a frame switch reloads the app).
- **Paste, copy-to, move and convert are server-side RPCs.** They need a connection. There is no
  offline path and no local-only fallback; without a backend (`supabaseConfigured` false) the
  whole feature is switched off and the buttons do not appear. This is why feature-branch
  previews (no Supabase variables) show none of it.
- The server picks the destination frame from the `x-frame` request header
  (`internal.current_frame()`), so a paste lands in the frame on screen, and the source can be in
  any of the user's frames. `copy_*` functions set `app.any_frame = 1` so they can read the
  source in another frame.

---

## 3. What exists, by area

### 3.1 Database (Supabase) — all applied to test and production

Files in `supabase/migrations/`:

| Migration | Adds |
|---|---|
| `20261202060000_copy_and_move_activities.sql` | `public.copy_activity`, `public.move_activity`, `internal.copy_name_free`, `internal.unique_copy_name`, `internal.copy_activity_node` |
| `20261203060000_direct_tiles.sql` | `tiles.direct boolean`, trigger `activities_direct_tile_single`, `internal.unique_tile_label`, `public.convert_activity_to_tile`, `public.convert_tile_to_activity` (SECURITY DEFINER); redefines `copy_activity`/`move_activity` to refuse direct tiles |
| `20261204060000_copy_header_buttons.sql` | `internal.unique_button_label` (category-scoped), `public.copy_header_button` |
| `20261205060000_copy_state_tiles.sql` | `internal.unique_state_tile_name` (frame-scoped), `public.copy_state_tile` (SECURITY DEFINER) |

Behaviour of each RPC:

- **`copy_activity(p_source_id, p_tile_id, p_parent_id, p_new_id)`**: exactly one of tile or
  parent is required. Deep-copies the activity, its fields and field options (deleting the
  fields the insert trigger seeds first), the parameter options it selected (matched in another
  frame by type + label; skipped if the destination frame has none), and all sub-activities.
  Never copies history. Retried paste is safe: if `p_new_id` already exists it returns it.
  Refuses direct tiles as a destination, refuses copying under itself.
- **`move_activity(p_id, p_tile_id)`**: top-level activities only; same frame only; target must
  be a normal (not direct) tile; appends at the end of the tile. A `unique_violation` becomes
  `duplicate_top_level_name`.
- **`convert_activity_to_tile(p_activity_id, p_copy, p_tile_id)`**: creates a direct tile named
  after the activity (`unique_tile_label` adds "(n)"), with its icon and colour; `p_copy = false`
  moves the activity into it (history follows), `true` copies forms only.
- **`convert_tile_to_activity(p_tile_id, p_target_tile_id)`**: moves the tile's activity into a
  normal tile of the same frame and **deletes the (now empty) direct tile**. This is the only
  `DELETE` in the set and it only runs on a direct tile owned by the caller.
- **`copy_header_button(p_source_id, p_group_id, p_tile_card, p_with_log, p_new_id)`**: copies
  the button with a fresh key (so it never shares logged data), its note fields + options, note
  types and checklist items. `p_with_log = true` also copies logged data: note entries
  (notes buttons), daily values (day-value buttons), ticked checklist items (checklist buttons).
  A quick-log ("activity") button points at an activity; in another frame it is matched **by
  name**, and if that frame has no such activity the copy is refused
  (`activity_missing_in_frame`). Label gets " (n)" only if the **destination category** already
  has it.
- **`copy_state_tile(p_source_card, p_source_frame, p_group_id, p_with_log)`**: creates a **new
  custom card** (number 19+), with the source's name (override or built-in title) and its own
  uploaded image. **A built-in tile's artwork ships with the app, so a copy of a built-in tile
  starts without an image** (known gap). Joins the chosen group in the frame's layout. Recreates
  every header-button group inside the source tile and copies each button through
  `copy_header_button`. `p_with_log` also copies the tile's notes. Name gets " (n)" if any tile
  of that frame already has it (case-insensitive; built-in titles count). Limit 498 cards.

Ownership is enforced inside every function with `auth.uid()`.

### 3.2 API layer (`app/src/api/`)

- `activityHierarchy.ts`: `apiCopyActivity(sourceId, tileId, newId)` and `apiMoveActivity(id, tileId)`.
  **Note: `apiCopyActivity` only passes a tile id. The `p_parent_id` mode of `copy_activity`
  (copy under another activity = copy a sub-activity) exists in the database but has no UI.**
- `tiles.ts`: `apiConvertActivityToTile`, `apiConvertTileToActivity`.
- `structureCopy.ts`: `apiCopyHeaderButton`, `apiCopyStateTile`, `copyFailureMessage` (maps
  server errors to sentences; permanent Postgres rejections become a visible message).
- `domain/serverRejection.ts`: `isPermanentRejection` (SQLSTATE 22*/23*/P0*/42*) and
  `rejectionMessage`. It still contains text for `duplicate_state_tile_name` and the button-name
  index error from the dropped migration; those can no longer be produced by the server (dead
  but harmless).

### 3.3 Domain (pure) and stores

- `domain/activityClipboard.ts`: `ActivityClipboard { kind:'activities', frame, ids[] }`,
  parse/make helpers, result sentences.
- `domain/structureClipboard.ts`: `StructureClipboard` = header buttons (ids) or state tiles
  (card numbers), same helpers.
- `lib/clipboardStore.ts` (key `mindful-me:clipboard:activities`) and
  `lib/structureClipboardStore.ts`: browser-storage-backed external stores, subscribed with
  `useSyncExternalStore`. **There are two separate buffers**: copying an activity does not
  replace a copied header button, and vice versa.

### 3.4 Hooks (`app/src/state/`)

- `useActivityTransfer.ts`: `copy`, `paste`, `copyTo`, `moveTo`, `makeMainTiles`,
  `unmakeMainTile`, plus `busy` / `message`. Resolves activities **by name inside the open tile**
  (`activityId(tileId, name)`), not by id, because the tile row works with names.
- `useActivityHierarchy.ts`: `copyActivities` / `moveActivities` loop over ids **one at a time and
  stop at the first failure**, then reload.
- `useStructureTransfer.ts`: `copyButtons`, `copyTiles`, `pasteButtons(groupId, tileCard, withLog)`,
  `pasteTiles(groupId, withLog)`; loops one at a time, stops at the first failure, reloads once.
- `useHeaderButtons.ts` / `useReflectionCards.ts` / `useTiles.ts` (plus `pendingWrites.ts`):
  rollback-and-message when the server refuses an ordinary create/rename/update.

### 3.5 UI

**Activities — `components/editor/TileRow.tsx` + `ActivityTransferUI.tsx`**
- **Select mode**: a "Select" button on the toolbar; tap chips to tick.
- **Toolbar**: Paste (shown when the buffer has activities), and while selecting: Copy, Move to…,
  Copy to…, Make a main tile.
- **Chip menu** (the chip's own popover): Copy, Move to…, Copy to…, Make a main tile, Select. It
  opens from the chip's trigger and also on a **mouse long-press** (added later).
- **Tile chooser** (`TileChooser`): the tap path for Move to… / Copy to….
- **Drag and drop**: chips are `draggable` when not locked. `dragstart` puts the names (JSON) on
  the drag payload under `application/x-mindful-activities`. While dragging, `DropTargets` shows
  a "Main row — make it a main tile" zone and every other tile as a drop target. Dropping on a
  tile shows `DropChoice` (Copy / Move / Cancel). Dropping on the main-row zone shows
  `MainTileChoice` (Move / Keep original / Cancel). **Uses native HTML5 drag events, not the
  pointer-drag used elsewhere, so it does not work with touch** (mobile was out of scope).
- **Keyboard**: a window `keydown` listener, active while a tile is open: Ctrl/Cmd+C copies the
  ticked set, else the focused chip (`data-activity-name`); Ctrl/Cmd+V pastes into the open tile.
  It ignores inputs, textareas, selects and contentEditable. (First version listened on the chip
  row and only worked after focusing a chip; fixed in `b0094f3`.)
- **Direct (main) tiles**: `pickDirect` opens the form directly; `TileEditPanel` shows "Remove
  from main row…" for a direct tile and calls `unmakeMainTile`.
- Status line: `transfer.message` ("Copied 2 activities to Work.").

**Header buttons — `components/HeaderButtonBoard.tsx`, `HeaderBar.tsx`, `TileButtonsPanel.tsx`,
`StructureTransferBar.tsx`**
- Only in **Edit mode** (`editMode && transfer.enabled`).
- Selection reuses the existing select-and-drag (`useSelectableReorder`): tap to select, tap more
  in the same lane, drag moves the selection **between categories** (existing behaviour, a move).
- **Bar** (`StructureTransferBar`): "Copy N buttons"; once something is copied: a category
  select, "Paste … (forms only)" and "Paste with log data". The bar is tagged
  `data-reorder-item` + `data-reorder-ignore` so pressing it does not clear the selection (this
  was a real bug fixed in `b18ad0c`).
- **Long-press / right-click menu** (`useLongPressMenu`, 500 ms, 8 px movement tolerance, ignores
  controls marked `data-reorder-ignore`): Copy (the whole selection if the pressed button is in
  it), Paste here (forms only / with log data) into the pressed button's category.
- **Keyboard**: window listener in Edit mode: Ctrl/Cmd+C copies the selection; Ctrl/Cmd+V pastes
  forms-only into the selection's category (or the first category). **Keyboard paste never
  includes log data.**
- Header buttons inside a state tile use the same board with `tileCard` set.

**State tiles — `components/ReflectionSection.tsx`**
- Same pattern: bar, long-press/right-click menu, Ctrl/Cmd+C/V in Edit mode; paste reloads cards
  and header buttons so the copy appears without a reload. `useListReorder` reorders categories.

**Existing drag (pre-existing, not part of this work but part of "drag and drop")**
- `usePointerReorder` / `useSelectableReorder` / `useListReorder`: pointer-based drag (works with
  mouse and finger) for: header buttons within/between categories, state tiles within/between
  categories, tiles in the main row (`EditableTileRow`), activities in a tile
  (`ActivityCardGrid`), sub-activity rows (`ActivityRows`), categories.
- **So the app has two unrelated drag systems**: pointer-based reorder (above) and native HTML5
  drag for activity → tile transfer (new). They do not share code or behaviour. This is the most
  likely source of "inconsistent" feel and a strong candidate for restructuring.

**Shared small pieces**: `ui/MenuItem.tsx`, `ui/InlineAlert.tsx` (error line for header-button and
tile-button failures), `ui/useLongPressMenu.ts`.

### 3.6 Naming rules actually in force

| Item | "(n)" is checked against | Case-insensitive? |
|---|---|---|
| Activity copy | other top-level activities in the destination frame (or siblings if a sub-activity) | no (`a.name = p_name`) |
| Main tile created from an activity | tiles of the frame | no |
| Header button copy | buttons in the **destination category** | no |
| State tile copy | all tiles (built-in + custom) of the frame | yes |

Existing database uniqueness (unchanged): top-level activity names are unique per frame/user
(`activities_unique_top_level_name_per_user`). A move that would clash returns
`duplicate_top_level_name`.

---

## 4. What was and was not tested

**Done**
- Typecheck, `npm run build` and the unit suite (116 files / 1403 tests at merge time) pass.
- SQL tests on the test project in rolled-back transactions (copy naming, cross-frame copy,
  copy with log, direct-tile functions, errors).
- A headless-Chromium run (Playwright) against a **mock Supabase** server I wrote: 48 of 49 checks
  passed on the final run (the 1 failure was a timing flake that passed on rerun). It covered the
  menu Copy/Paste, keyboard copy/paste, multi-select copy/move, drag onto a tile with the
  Move/Copy choice, making and removing main tiles, header-button and state-tile copy/paste with
  forms-only and with-log, long-press and right-click menus, and the server-refusal message. It
  found and fixed two bugs: the bar's Copy button copied nothing with a mouse (`b18ad0c`), and
  Ctrl+V needed a focused chip (`b0094f3`).

**Not done — the likely places the user is seeing problems**
- **Nothing was run signed in against the real backend through the UI.** I could not sign in to
  the real preview (Vercel auth + app login) and an attempt to create a throwaway test user was
  blocked. The mock does its own naming ("Name (1)"), so it proves the screen calls the right
  RPC, **not** that the real server returns what the screen expects.
- Copy/paste of buttons **inside a state tile** was not driven in the UI.
- The on-screen error for renaming an activity/tile to a used name.
- Real PDF output with real data.
- Touch devices (native HTML5 drag does not fire on touch).
- Browsers other than Chromium (Safari/Firefox drag-and-drop and Ctrl/Cmd+V differences).
- Interaction with the **server-only writes** work that landed in the same release (PR #204/#205:
  changes go straight to the server, no device copy, failure notices). The copy/paste code
  predates that work and was merged with it; nobody re-tested the combination end to end.

---

## 5. Known gaps and weak spots (found while writing this)

1. **Two drag systems** (pointer reorder vs native HTML5 drag) with different capabilities and no
   shared selection model. Activity drag-to-tile does not work on touch.
2. **Sub-activity copy/move has no UI.** The database can copy under a parent (`p_parent_id`);
   `move_activity` refuses sub-activities; the UI only offers top-level activities in a tile.
3. **No way to copy or move a normal tile** (the list tile itself, with its activities), and no
   copy of a main-row tile as a tile (copying "its activity" is the only route).
4. **Activities are addressed by name inside a tile** in `useActivityTransfer`. If two entries
   share a name or the list is stale, the wrong id can be copied or none at all.
5. **Bulk operations stop at the first failure** and report "Copied 1 of 3". Earlier ones stay
   done; there is no undo and no retry of the rest.
6. **Keyboard paste on header buttons/state tiles is forms-only**; with-log needs the bar or menu.
7. **Two separate copy buffers** (activities vs header buttons/state tiles): copying a header
   button then Ctrl+V in an open tile does nothing, by design but not obvious.
8. **State tile copy of a built-in tile has no image.**
9. **Header-button copy of a quick-log button into a frame without that activity is refused**
   with a message; the user is told to copy the activity first, which is a manual two-step.
10. **Copy and paste only appear in Edit mode** (header buttons, state tiles) and only after a
    tile is opened (activities). Nothing tells the user that if they are looking for it.
11. **Hover/long-press discoverability**: the long-press menu has no visible affordance; the
    "Select" mode for activities is separate from Edit mode, which differs from the other two.
12. **Server-refusal wording** for a clashing name now comes from generic code mappings; with the
    unique rule dropped, a clash can't be refused for buttons/state tiles at all (by the user's
    decision, but it means a manual rename to a used name is allowed).
13. **Dead code**: error-mapping text for the dropped unique-name rules in `serverRejection.ts` and
    `reflectionCardOverrides.ts`.
14. `MOBILE-READINESS.md` rules: native HTML5 drag and `window` keydown listeners live in
    components, not behind an adapter. Not a new violation of an existing entry, but worth noting.

---

## 6. Suggested way to start the next session

1. Sign in on the `develop` preview (test project, real backend) and list every failing step:
   what was clicked, what happened, any message, and the Network tab response for the failing
   `supabase` RPC call (`copy_activity`, `move_activity`, `convert_*`, `copy_header_button`,
   `copy_state_tile`).
2. Decide whether to keep two drag systems or unify them (one gesture model for select / drag /
   drop / copy-vs-move, working on touch too).
3. Decide the missing features in section 5 (sub-activity copy/move, tile copy, ids instead of
   names, undo/partial-failure handling).
4. Keep the safety constraints: no destructive or data-changing operation without asking; test
   project only until a release; never touch production from a feature branch; migrations go to
   production before the code that needs them (`WORKFLOW.md`).

## 7. Where to look (quick index)

| Topic | Files |
|---|---|
| Activity copy/move UI | `components/editor/TileRow.tsx`, `components/editor/ActivityTransferUI.tsx`, `components/editor/TileEditPanel.tsx` |
| Activity hooks | `state/useActivityTransfer.ts`, `state/useActivityHierarchy.ts` |
| Header buttons | `components/HeaderButtonBoard.tsx`, `components/HeaderBar.tsx`, `components/TileButtonsPanel.tsx`, `components/StructureTransferBar.tsx`, `state/useStructureTransfer.ts`, `state/useHeaderButtons.ts` |
| State tiles | `components/ReflectionSection.tsx`, `state/useReflectionCards.ts` |
| Copy buffer | `domain/activityClipboard.ts`, `domain/structureClipboard.ts`, `lib/clipboardStore.ts`, `lib/structureClipboardStore.ts` |
| Server calls | `api/activityHierarchy.ts`, `api/tiles.ts`, `api/structureCopy.ts`, `domain/serverRejection.ts` |
| Existing drag | `components/ui/usePointerReorder.ts`, `useSelectableReorder.ts`, `useListReorder.ts`, `DragHandle.tsx`, `components/editor/EditableTileRow.tsx`, `ActivityCardGrid.tsx`, `ActivityRows.tsx` |
| Menus/errors | `components/ui/useLongPressMenu.ts`, `MenuItem.tsx`, `InlineAlert.tsx` |
| Database | `supabase/migrations/2026120{2,3,4,5}*.sql` |
