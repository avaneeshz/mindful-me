# Decisions — mindful-me

Product decisions that change or make an exception to a standing rule. Newest first.

## 2026-12-27 — One way to copy, paste and move

- **Edit mode only.** The everyday screen logs, and nothing else: no dragging, selecting, copying or pasting of tiles and activities there. This is the rule the header buttons and State Tiles already had. The cost is one extra tap on Edit.
- **The same gestures everywhere** (header buttons, a state tile's buttons, State Tiles, main tiles, activities in a tile):
  - Tap selects. The pencil opens.
  - Right-click, or hold with a finger, opens one menu: Copy, Paste, Move to…, Copy to…, always in that order. What can't be done is greyed out, not missing.
  - Right-click or hold empty space (or the "Add" control at its end) offers Paste here.
  - Ctrl/Cmd + C copies the selection. Ctrl/Cmd + V pastes into the place last clicked, which is highlighted. Pointing at something is not enough.
- **Dragging moves straight away**, without a "Move or copy?" question. Holding Ctrl (Option on a Mac) copies instead; a finger uses Copy to… in the menu. A line shows where it will land; nothing shifts out of the way.
- **Undo replaces the question.** Every outcome is one message in one place with Undo (also Ctrl/Cmd + Z). Undoing a move puts things back exactly, including a form tile's name, icon and colour, and its place. A copy that has been logged since is kept.
- **One question stays:** dropping onto, or pasting into, a tile that opens a form turns it into a list, so the app asks first. In "Move to…" those tiles are marked Form with a note instead.
- **Log data is never pasted by accident.** "Paste with log data" is a separate menu choice, for header buttons and State Tiles only.
- **One Edit switch** covers the State Tiles and the window inside each of them.
- **Subtypes work the same way**, inside the window of their activity, at any depth:
  - A subtype can move or be copied into another activity, into a tile (it becomes an activity there) or onto the main row (it becomes a form tile). Move to… looks into one tile or activity at a time instead of showing one long list.
  - A subtype has no form of its own; it is logged with its activity's. When it becomes an activity it gets that same form.
  - Past logs stay under the activity they were logged with.
  - An activity goes inside another only as a copy (Copy, then Paste). Moving it in would leave its logs and form without an activity. A copy pasted inside another uses that activity's form.
  - Nothing goes inside itself, and a subtype cannot move to where its name is already taken.

## 2026-11-19 — Voice dictation

- **What:** a mic button on free-text note fields. Tap to start, tap to stop; the speech is transcribed and inserted at the cursor. Classic and Lumen share one hook (`useDictationField`) and differ only in look.
- **Engine: Whisper via Groq's free API** (`whisper-large-v3-turbo`; `whisper-large-v3` selectable with the `TRANSCRIBE_MODEL` secret, better for Hindi/Hinglish). Chosen for accuracy close to ChatGPT dictation at zero cost, and because the browser's built-in speech recognition is inconsistent across browsers and weak on mixed Hindi/English. Language is auto-detected.
- **The Groq key lives only as the `GROQ_API_KEY` Supabase edge-function secret.** The `transcribe` edge function is the only thing that talks to Groq.
- **Tap-to-toggle, not hold-to-talk**, so it works on touch and with a keyboard. Transcription happens after stop (no live streaming).
- **No audio and no transcript is stored or logged**, on the device or the server. Only a usage row (user, time, seconds) is kept for limits. Edge-function traffic is already logged by name and status only.
- **Limits live in Postgres** (`reserve_transcription_quota`): 60 requests per rolling hour and 3600 audio seconds per 24 hours per user. They keep the shared free tier from being used up by one account or one bug.
- **Privacy:** audio goes to a third party (Groq). There is **no first-use pop-up** (product decision, 2026-11-19): the mic just works. Settings has an on/off switch that states plainly that audio is sent to Groq and not stored (`lib/dictationPrefs.ts`, through the storage adapter). `VOICE_DICTATION_ENABLED` in `lib/featureFlags.ts` is the developer kill switch.
- **Engine behind the hook:** swapping in an on-device model later changes the `useDictation` deps, not the UI.
- **Fields that get a mic:** reflection notes (State Tile notes and card notes), header note buttons, checklist item notes, display-value (sleep) notes, log-activity notes (primary and secondary), note edit rows and the reflection-mapping note, in both interfaces. **No mic** on short names and identifiers (important-day name, day-off reason, button/activity names), auth, search, numbers, times, or icon fields.

## 2026-10-06 — Edit-mode round (#10, #11, #14, #15, #16, #17)

- **Edit mode locks every logging surface (#17).** Timeline (including the Sun/Moon caps), State Tiles, Slot Details actions and Non-Negotiable Buttons can't create or change entries while editing. A tap shows "Finish editing to log". Entering Edit mode cancels a half-staged log.
- **Sun/Moon totals (#11)** are one total per icon for the viewed day, always in plain minutes (`80m`, never `1h 20m`), hidden when zero. Only "Sun Exposure" / "Moon Exposure" entries count.
- **Section names (#14)** are fixed product vocabulary: Non-Negotiable Buttons, Timeline, Slot Details, Tile/Activities, State Tiles (formerly "Reflection"). Shown in Edit mode as name + one line. Source of truth: `app/src/domain/appLanguage.ts` and `APP-LANGUAGE.md`.
- **Header-button reorder is drag-only (#16)**, within its own group, Edit mode only, synced across devices. This is an approved exception to CLAUDE.md rule 5 (tap equivalent for every drag); see `MOBILE-READINESS.md` MR-9.
- **Uploaded icons (#15)** for tiles and activities: PNG or SVG, square, at least 128×128 px (PNG), up to 200 KB. A plain background is removed in the browser (no new library); the result is a single-colour silhouette tinted to the theme, previewed and approved before saving. Stored server-side (`custom_icons`), signed-in only, so every device sees it. An icon still in use can't be deleted.
- **Calendar (#10)** shows Indian national holidays and festivals of all major faiths (not observance days) from Google's public "Holidays in India" calendar via the `india-holidays` edge function (secret `GOOGLE_CALENDAR_API_KEY`), plus the user's own important days, which always repeat yearly and sync to the account. Names are written inside each date cell. Feb 29 personal days show on Feb 28 in non-leap years.
- **Classic only.** None of this applies to Lumen.
