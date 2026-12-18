# Server-only writes — inventory and plan

Status: **built** on `claude/gifted-galileo-si2avs` (2026-12-18). First written as a proposal in answer to: "remove the local-first approach; every change goes straight to the server, and if it fails the user sees a failure message for that operation."

## What was built

- **One helper for every write:** `state/serverWrite.ts`. Each change is sent once. On success it stays. On failure the screen goes back to how it was, and a notice (`state/writeFailures.ts`, drawn by `components/WriteFailureNotices.tsx` in Classic and by the toaster in Lumen) says what didn't save and why, with **Retry**. A server refusal, such as a duplicate name or an overlap, shows the server's reason and has no Retry. Offline gets its own message.
- **Changes show immediately and roll back on failure.** This differs from the "wait for the server" idea under *Target behaviour* below, because drags and the timeline would feel broken with a 100–300 ms wait. Notes, new state tiles, important days, custom icons and new header buttons still wait for the server. Changes to the same record are sent in order; if one fails, the later ones aren't sent and are undone too.
- **Nothing is stored on the device when signed in.** Board windows, notes, checklist ticks, display values, header buttons, state tiles, state-tile notes, frame names and day offs are read from the server only. At start, a signed-in device with nothing waiting to send deletes every former copy (`domain/storageRetention.ts`). Device settings and the sign-in stay.
- **Saving indicator:** the status pill (Classic) and sync status (Lumen) show "Saving…" while changes are in flight, and "All your changes are saved to your account" otherwise.
- **Every row in the table** goes through `serverWrite`. The exceptions are the Google Health rows (66–68). Those are connection actions that already go straight to the server and show their own error on screen.

### Kept for this release (expand–contract)

- **Final drain.** The old queue (`sync.ts`, `syncQueue*`, `useSyncQueue`) and the outboxes in `useDayOffs` and `useFrameNames` still send changes that older versions left waiting on a device. No new change is ever added to them. "See what's waiting" and Needs attention appear only while such changes exist. Remove this code, with `pendingWrites*`, `NeedsAttention*` and `StorageNotice`, in the next release.
- **No-backend preview.** With no Supabase configured, the app still keeps its data on the device so UI work needs no `.env`.
- **Settings → Activity log** is an existing on-device diagnostic. It keeps 3 days of entries such as "Saved: Rename tile …". It holds no note text.

## How writes work today

Today a change can take one of four paths:

| Path | What happens | Where it lives |
|---|---|---|
| **A. Board sync queue** | The screen changes first. The change is saved to `localStorage`, then sent in the background. A failure is retried with backoff and kept on the device indefinitely. | `state/sync.ts`, `state/syncQueue.ts`, `state/syncQueueStorage.ts`, `state/useSyncQueue.ts`, `state/BoardContext.tsx`, `state/localPersistence.ts` |
| **B. Pending-writes ledger** | The same pattern for everything that isn't a timeline activity. It's logged as "Saved on device", then retried every 15 s, when the network comes back, and after a reload. | `state/pendingWrites.ts`, `pendingWritesQueue.ts`, `pendingWritesStorage.ts`, `pendingOverlay.ts`, `pendingWritesView.ts` |
| **C. Direct call + device outbox** | The change goes to the server. If that fails, it's kept in a small per-feature `localStorage` outbox and the user is told "Saved on this device — will sync". | `useDayOffs.ts`, `useFrameNames.ts` |
| **D. Direct call** | The change goes to the server, and a failure is returned to the screen. This is already the behaviour you want. | deletes, state tiles, important days, custom icons, health |

Apart from those four paths, plaintext copies of user data are cached in `localStorage` for an instant first paint: the board per day, notes, checklists, display values, header buttons, state-tile names, images and notes, and frame names. Sensitive fields are in those copies too, for example flags, symptoms and notes.

Paths **A**, **B** and **C** and the caches are the local-first parts. They are what this proposal removes.

## Every write operation

"Today" is the path from the table above. Every row's target is the same: **send to the server, wait for its answer, and update the screen only on success. On failure, keep the screen as it was and show an error naming the operation.**

### Timeline / scheduled activities (`BoardContext` → `sync.ts`)

| # | Operation | User action | API | Today |
|---|---|---|---|---|
| 1 | Log an activity | Pick a tile/activity and commit | `apiCreateScheduledActivity` | A |
| 2 | Quick-log an activity | One-tap log | `apiCreateScheduledActivity` | A |
| 3 | Edit an activity: time, duration, quality, symptoms, notes | Edit the block and save | `apiRescheduleScheduledActivity` | A |
| 4 | Change an activity's flag | Edit the flag | `apiSetScheduledActivityFlags` | A |
| 5 | Set custom field values on an activity | Fill in fields while logging or editing | `apiSetFieldValues` | A |
| 6 | Mark complete / incomplete | Completion toggle | `apiSetScheduledActivityStatus` | A |
| 7 | Delete an activity | Remove | `apiSoftDeleteScheduledActivity` | A |
| 8 | Undo a delete | Undo | `apiRestoreScheduledActivity` | A |
| 9 | Map a state tile to an activity | Attach a reflection/state tile | `apiAddScheduledActivityReflection` | A |
| 10 | Unmap a state tile | Detach it | `apiRemoveScheduledActivityReflection` | A |

### Header buttons and categories (`useHeaderButtons.ts`)

| # | Operation | API | Today |
|---|---|---|---|
| 11 | Add a header button | `apiCreateHeaderButton` | B |
| 12 | Edit a header button (label, icon, kind, items) | `apiUpdateHeaderButton` | B |
| 13 | Hide or restore a header button | `apiSetHeaderButtonHidden` | B |
| 14 | Delete a header button | `apiDeleteHeaderButton` | D |
| 15 | Reorder header buttons | `apiReorderHeaderButtons` | B |
| 16 | Move buttons between categories (drag) | `apiArrangeHeaderButtons` | B |
| 17 | Add a category | `apiCreateHeaderButtonGroup` | B |
| 18 | Rename a category | `apiRenameHeaderButtonGroup` | B |
| 19 | Delete a category, moving its buttons | `apiDeleteHeaderButtonGroup` | B |
| 20 | Reorder categories | `apiReorderHeaderButtonGroups` | B |

### Header-button data (what the buttons record)

| # | Operation | Hook | API | Today |
|---|---|---|---|---|
| 21 | Add a note entry | `useNoteEntries` | `apiCreateNoteEntry` | B + local copy |
| 22 | Edit a note entry | `useNoteEntries` | `apiUpdateNoteEntry` | B + local copy |
| 23 | Delete a note entry | `useNoteEntries` | `apiDeleteNoteEntry` | B + local copy |
| 24 | Tick or untick a checklist item (supplements and others) | `useSupplementCompletions` | `apiSetSupplementCompletion` | B + local copy |
| 25 | Set a display value for a day (steps and similar) | `useDailyValue` | `apiSetDailyValue` | B + local copy |

### State tiles / reflection cards (`useReflectionCards`, `useReflectionCardNotes`)

| # | Operation | API | Today |
|---|---|---|---|
| 26 | Rename a state tile | `apiSetReflectionCardName` | D + local cache |
| 27 | Set or clear a tile picture | `apiSetReflectionCardImage` | D + local cache |
| 28 | Create a custom state tile | `apiCreateReflectionCustomCard` | D + local cache |
| 29 | Hide or restore a state tile | `apiSetReflectionCardHidden` | D + local cache |
| 30 | Reorder tiles and categories, move a tile between categories | `apiSetReflectionCardLayout` | D + local cache |
| 31 | Add a note on a state tile | `apiCreateReflectionCardNote` | D + local cache |
| 32 | Edit a state-tile note | `apiUpdateReflectionCardNote` | D + local cache |

### Activity tiles and the activity library (`useTiles`, `useActivityHierarchy`)

| # | Operation | API | Today |
|---|---|---|---|
| 33 | Add a tile | `apiCreateTile` | B |
| 34 | Edit a tile (label, icon) | `apiUpdateTile` | B |
| 35 | Set a tile colour | `apiSetTileColor` | B |
| 36 | Hide or restore a tile | `apiSetTileHidden` | B |
| 37 | Reorder tiles | `apiReorderTiles` | B |
| 38 | Delete a tile | `apiDeleteTile` | D |
| 39 | Add an activity | `apiCreateActivity` | B |
| 40 | Rename an activity or change its icon | `apiUpdateActivity` | B |
| 41 | Set an activity colour | `apiSetActivityColor` | B |
| 42 | Hide or restore an activity | `apiSetActivityHidden` | B |
| 43 | Set an activity's note titles | `apiSetActivityNoteLabels` | B |
| 44 | Reorder activities | `apiReorderActivities` | B |
| 45 | Delete an activity | `apiDeleteActivity` | D |

### Custom fields (`useActivityFields`)

| # | Operation | API | Today |
|---|---|---|---|
| 46 | Add a field | `apiCreateActivityField` | B |
| 47 | Rename a field | `apiRenameActivityField` | B |
| 48 | Hide or restore a field | `apiSetActivityFieldHidden` | B |
| 49 | Reorder fields | `apiReorderActivityFields` | B |
| 50 | Add a field option | `apiCreateActivityFieldOption` | B |
| 51 | Rename a field option | `apiRenameActivityFieldOption` | B |
| 52 | Hide or restore a field option | `apiSetActivityFieldOptionHidden` | B |
| 53 | Reorder field options | `apiReorderActivityFieldOptions` | B |

### Quality / symptom / flag options (`useParameterVocabulary`, `useActivityParameterSelections`)

| # | Operation | API | Today |
|---|---|---|---|
| 54 | Add an option | `apiCreateParameterOption` | B |
| 55 | Delete an option | `apiDeleteParameterOption` | D |
| 56 | Tick or untick an option for an activity | `apiSetActivityParameterSelection` | B |
| 57 | Reset an activity's options to inherited | `apiResetActivityParameterSelectionToInherited` | D |

### Calendar, frames, icons, health

| # | Operation | Hook | API | Today |
|---|---|---|---|---|
| 58 | Mark a day off | `useDayOffs` | `apiSetDayOff` | C |
| 59 | Clear a day off | `useDayOffs` | `apiClearDayOff` | C |
| 60 | Add an important day | `useCalendarMarkers` | `apiCreateImportantDay` | D |
| 61 | Edit an important day | `useCalendarMarkers` | `apiUpdateImportantDay` | D |
| 62 | Delete an important day | `useCalendarMarkers` | `apiDeleteImportantDay` | D |
| 63 | Rename a frame | `useFrameNames` | `apiSetFrameName` | C + local cache |
| 64 | Upload a custom icon | `useCustomIcons` | `apiCreateCustomIcon` | D |
| 65 | Delete a custom icon | `useCustomIcons` | `apiDeleteCustomIcon` | D |
| 66 | Connect Google Health (OAuth exchange) | `useHealthOAuthCallback` | `apiExchangeHealthOAuthCode` | D |
| 67 | Disconnect / restore Google Health | `useHealthConnection` | `apiDisconnectHealthConnection` / `apiRestoreHealthConnection` | D |
| 68 | Run a health sync | `healthSyncRunner` | `apiTriggerHealthSync` | D |

### First-run provisioning (automatic, not a user action)

| # | Operation | API | Today |
|---|---|---|---|
| 69 | Create default tiles, activities, options and header buttons | `apiProvision*` | D. On failure the local defaults are shown instead. |

### Not changing: device preferences

These are settings for one device, not user data. They stay in `localStorage`: theme, interface mode, dictation preferences, the selected frame, dismissed suggestions and the auth session.

## Target behaviour

**One shared write helper** replaces `pendingWrites.ts` and `syncQueue.ts`, for example `state/serverWrite.ts`:

1. Mark the control as saving: disable it and show a small spinner.
2. Call the API once.
3. **Success:** apply the server's result to the screen and show a short confirmation where the action isn't already obvious.
4. **Failure:** leave the screen as it was, re-enable the control and show a toast such as **"Couldn't log Running — check your connection and try again"** with a **Retry** button. Every operation in the table has its own message.
5. A server refusal, such as a duplicate name or an overlap, shows the server's reason instead of the connection message.

The UI **does not show a change before the server confirms it.** On a good connection that's about 100–300 ms. Every control gets a visible saving state so a tap never feels ignored.

**Offline:** a banner says "You're offline — changes can't be saved", and write controls are disabled. Reading what's already on screen keeps working.

## What gets deleted

- `state/sync.ts`, `syncQueue.ts`, `syncQueueStorage.ts`, `useSyncQueue.ts`, `reconcileServerActivities.ts`
- `state/pendingWrites*.ts`, `pendingOverlay.ts`, `usePendingWrites.ts`, `lib/syncLock.ts`
- `state/localPersistence.ts` and `lib/{noteEntries,supplements,displayValues,headerButtons}LocalStore.ts`, `lib/reflectionCardsStore.ts`, `lib/reflectionCardNotesStore.ts`, and the outboxes and caches in `useDayOffs` and `useFrameNames`
- UI built for the queue: `SyncStatusPill`, `NeedsAttentionPanel` and the Needs-attention route, the Lumen `sync-status`, and the "Saved on device" activity-log entries
- A one-time cleanup that removes the old `mindful-me:*` data keys from each device after the release

## Decisions this changes, and risks

1. **This reverses a written project rule.** `full-stack-engineer.md` non-negotiable rule 6 says "every write lands locally first", and `WORKFLOW.md` says local dev needs no backend. Both have to be rewritten, and local UI work will then need the test Supabase project.
2. **Unsent changes on real devices.** A user may have queued changes that aren't on the server yet. The release has to try to send them one last time, or show them to the user, before the queue code is removed. Otherwise that data is silently lost.
3. **Feel.** Every tap now waits on the network, and with no connection the app is read-only. That's the trade for having a single source of truth.
4. **Drag reorder.** Reordering header buttons, tiles, fields and categories would snap back if the save fails. The item shows as saving while the request is in flight.

## Suggested order of work

Work on a `feature/` branch from `develop`, per `WORKFLOW.md`:

1. Add `serverWrite` and a toast component, if one isn't already in `components/ui`.
2. Move path B (rows 11–13, 15–25, 33–37, 39–44, 46–54, 56) onto `serverWrite`.
3. Move path A, the timeline (rows 1–10), onto `serverWrite`, and make `BoardContext` load from the server only.
4. Move path C (rows 58, 59, 63) and remove the caches.
5. Give the path D rows (14, 26–32, 38, 45, 55, 57, 60–68) the same toast and Retry pattern so every error looks the same.
6. Add the final-drain step for old queued changes, the device cleanup, the doc updates and the tests.
