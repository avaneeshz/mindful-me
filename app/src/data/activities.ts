import {
  Activity,
  Bath,
  BatteryLow,
  BatteryCharging,
  Bed,
  BedDouble,
  BedSingle,
  Bone,
  Brain,
  Briefcase,
  Building2,
  Church,
  CircleDashed,
  CircleSlash,
  Coffee,
  Droplet,
  Droplets,
  Dumbbell,
  EyeOff,
  Flame,
  Flower2,
  Footprints,
  FlaskConical,
  GraduationCap,
  Hand,
  HandHeart,
  HeartHandshake,
  HeartPulse,
  Headphones,
  HelpCircle,
  Home,
  Image,
  Leaf,
  Lightbulb,
  Magnet,
  Moon,
  MonitorPlay,
  Music4,
  PenLine,
  Pill,
  Repeat,
  Rocket,
  Scissors,
  Shield,
  ShieldPlus,
  ShoppingCart,
  Shuffle,
  Snowflake,
  Soup,
  Sparkle,
  Sparkles,
  Sprout,
  Sun,
  Syringe,
  Table2,
  Thermometer,
  Timer,
  TrainFront,
  Trees,
  TreePine,
  Tv,
  Users,
  Utensils,
  Video,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type {
  ActivityCard,
  ActivityQuality,
  Category,
  CategoryId,
  FlagId,
  Symptom,
} from '@/domain/types'

/* ------------------------------------------------------------------ *
 * Colour system — SUPERSEDED, kept as inert data only.
 *
 * Everything below (`Category.deep`/`light`/`onDeep`/`onDeepBoost` and
 * `ActivityCard.color`/`onColor`/`onColorBoost`/`hairline`) was the real,
 * measured-for-WCAG-contrast per-tile/per-item colour system the Tile
 * Redesign shipped. A later, explicitly confirmed product round replaced it
 * outright with a monochrome light/dark theme — "no colour anywhere,
 * no per-item palette, no per-category tile colours" — so none of these
 * fields are read by any component's render path any more (see
 * `TileRow.tsx`, `CategoryIconChip.tsx`, `Timeline.tsx`,
 * `DurationDragBlock.tsx`, all now purely `ink`/`surface`/`line`-based).
 *
 * These fields are kept, unread, rather than stripped from all 53 item
 * literals below — the same "kept but currently unused" treatment this file
 * already gave `onDeepBoost`/`onColorBoost` before the retheme (see
 * `.label-contrast-boost` in index.css). If per-item colour is ever
 * reintroduced, the measured values and methodology below are still valid
 * and don't need re-deriving from scratch. The original methodology notes
 * (measured against white/charcoal, nudged for 4.5:1 AA) are preserved
 * as historical record, not current behaviour.
 * ------------------------------------------------------------------ */

export const CATEGORIES: Record<CategoryId, Category> = {
  sleep: {
    id: 'sleep',
    label: 'Sleep & Rest',
    deep: 'var(--cat-sleep-deep)',
    light: 'var(--cat-sleep-light)',
    onDeep: 'text-white',
    icon: Moon,
  },
  food: {
    id: 'food',
    label: 'Food & Nourishment',
    deep: 'var(--cat-food-deep)',
    light: 'var(--cat-food-light)',
    onDeep: 'text-charcoal',
    icon: Utensils,
  },
  care: {
    id: 'care',
    label: 'Personal Care',
    deep: 'var(--cat-care-deep)',
    light: 'var(--cat-care-light)',
    onDeep: 'text-charcoal',
    icon: Droplet,
  },
  downtime: {
    id: 'downtime',
    label: 'Downtime & Errands',
    deep: 'var(--cat-downtime-deep)',
    light: 'var(--cat-downtime-light)',
    onDeep: 'text-charcoal',
    icon: Tv,
  },
  movement: {
    id: 'movement',
    label: 'Movement & Body Therapy',
    deep: 'var(--cat-movement-deep)',
    light: 'var(--cat-movement-light)',
    onDeep: 'text-white',
    icon: Footprints,
  },
  work: {
    id: 'work',
    label: 'Work & Projects',
    deep: 'var(--cat-work-deep)',
    light: 'var(--cat-work-light)',
    onDeep: 'text-white',
    icon: Rocket,
  },
  nature: {
    id: 'nature',
    label: 'Nature & Spirit',
    deep: 'var(--cat-nature-deep)',
    light: 'var(--cat-nature-light)',
    onDeep: 'text-charcoal',
    icon: Leaf,
  },
  growth: {
    id: 'growth',
    label: 'Growth & Connection',
    deep: 'var(--cat-growth-deep)',
    light: 'var(--cat-growth-light)',
    onDeep: 'text-white',
    icon: Sparkles,
  },
  home: {
    id: 'home',
    label: 'Home & Chores',
    deep: 'var(--cat-home-deep)',
    light: 'var(--cat-home-light)',
    onDeep: 'text-charcoal',
    icon: Home,
  },
}

/** In on-screen tile order (§2), the 9 tiles' own display order. */
export const CATEGORY_ORDER: CategoryId[] = [
  'sleep',
  'food',
  'care',
  'downtime',
  'movement',
  'work',
  'nature',
  'growth',
  'home',
]

/* ------------------------------------------------------------------ *
 * The authoritative 53-item taxonomy (Tile Redesign §3), grouped by tile in
 * on-screen order. This is CONTENT DATA — the client is expected to keep
 * iterating on it, so it must never be hardcoded into components.
 * ------------------------------------------------------------------ */

export const ACTIVITY_CARDS: ActivityCard[] = [
  // --- Tile 1: Sleep & Rest -------------------------------------------
  { name: 'Night Sleep', categoryId: 'sleep', icon: Moon, color: '#1F3A5F', onColor: 'text-white', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Day Sleep', categoryId: 'sleep', icon: BedDouble, color: '#E58E5B', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Bed Exercise', categoryId: 'sleep', icon: Dumbbell, color: '#DA8DA7', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 2 } },
  {
    name: 'Supplements',
    categoryId: 'sleep',
    icon: Pill,
    color: '#E8B93A',
    onColor: 'text-charcoal',
    disappear: { mode: 'manual' },
    sub: [
      'Zinc (post-breakfast)',
      'Omega (post-lunch)',
      'Magnesium (post-dinner)',
      'Ayurveda — skin healing',
      'Ayurveda — fibroid healing',
      'Ayurveda — varicose veins',
      'MultiVitamin (on Chums days)',
    ],
  },
  // The PDF gave no explicit rule for this item — defaulting to `manual`
  // like its column-mates in this tile. Flagged in the PR description;
  // cheap to change to an `auto:N` rule later if that turns out wrong.
  { name: 'Slow down', categoryId: 'sleep', icon: Wind, color: '#9CA4B4', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  // The Sleep header quick-log button's underlying catalog identity — a
  // genuinely new card (its 3-value type vocabulary doesn't match 'Night
  // Sleep'/'Day Sleep'/'Bed Exercise' above; see the migration's own
  // comment). Reachable from the tile picker too, same as every other
  // quick-log-eligible card (Vipassana, Sports or Exercise, Breathwork).
  {
    name: 'Sleep',
    categoryId: 'sleep',
    icon: Bed,
    color: '#5C6B8A',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    sub: ['Main sleep', 'Nap', 'Power Nap'],
  },

  // --- Tile 2: Food & Nourishment --------------------------------------
  { name: 'Soaking/Sprouting/Grinding', categoryId: 'food', icon: Sprout, color: '#E8DCC0', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 2 } },
  {
    name: 'Meal Prep',
    categoryId: 'food',
    icon: Utensils,
    color: '#8969A7',
    onColor: 'text-white',
    disappear: { mode: 'auto', limit: 4 },
    sub: ['Breakfast', 'Lunch', 'Early Dinner', 'Later Dinner'],
  },
  // PDF: "Rainbow colors" — a flat solid stand-in, not a literal gradient,
  // per CLAUDE.md's anti-gradient rule.
  { name: 'Eating', categoryId: 'food', icon: Soup, color: '#ED81B3', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 4 } },
  { name: 'Dish washing', categoryId: 'food', icon: Droplets, color: '#4FB3BF', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  {
    name: 'Liquids',
    categoryId: 'food',
    icon: Coffee,
    color: '#CFE0E8',
    onColor: 'text-charcoal',
    disappear: { mode: 'auto', limit: 3 },
    sub: [
      'Flower tea',
      'Leaves tea',
      'Roots tea',
      '100% Cocoa',
      'Seeds tea',
      'Coconut water',
      'Chia Basil',
      'Lassi',
      'Apple Cider Vinegar',
    ],
  },
  { name: 'Gut', categoryId: 'food', icon: Activity, color: '#996D50', onColor: 'text-white', disappear: { mode: 'auto', limit: 2 } },
  {
    name: 'Chums Support',
    categoryId: 'food',
    icon: HandHeart,
    color: '#C0447A',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    sub: ['Mishti Doi', 'Shrikhand', 'Yakult'],
  },

  // --- Tile 3: Personal Care --------------------------------------------
  { name: 'Oral Care', categoryId: 'care', icon: Sparkle, color: '#6FBF97', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 2 } },
  { name: 'Bath ritual', categoryId: 'care', icon: Bath, color: '#71A9DC', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 2 } },
  { name: 'Hair Care', categoryId: 'care', icon: Scissors, color: '#CB9D41', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  {
    // Folds the EXISTING "Body care" card's 3-level drill in verbatim
    // (Massage/Oiling/Mask -> Face/Body/Hair), renamed to match the PDF.
    // This stays the only 2-level (sub + third) card in the whole catalog —
    // every other item's "3rd screen" list below is a single flat `sub`.
    name: 'Body Care (self)',
    categoryId: 'care',
    icon: Droplet,
    color: '#EDE6D6',
    onColor: 'text-charcoal',
    disappear: { mode: 'auto', limit: 2 },
    sub: ['Massage', 'Oiling', 'Mask'],
    third: {
      Massage: ['Face', 'Body', 'Hair'],
      Oiling: ['Face', 'Body', 'Hair'],
      Mask: ['Face', 'Body', 'Hair'],
    },
  },
  { name: 'Body Care (outsourced)', categoryId: 'care', icon: HandHeart, color: '#D9A987', onColor: 'text-charcoal', disappear: { mode: 'manual' } },

  // --- Tile 4: Downtime & Errands ---------------------------------------
  // `Youtube` (the brand glyph) doesn't exist in lucide-react 1.x — brand/logo
  // icons were dropped from the core set. `MonitorPlay` (a screen with a play
  // control) is the closest generic equivalent for "watching video content."
  { name: 'Entertainment (YouTube)', categoryId: 'downtime', icon: MonitorPlay, color: '#E12E3C', onColor: 'text-white', disappear: { mode: 'manual' } },
  {
    name: 'Commuting',
    categoryId: 'downtime',
    icon: TrainFront,
    color: '#6B7280',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    sub: ['Metro', 'Train', 'Bus', 'Auto', 'Cab', 'Flight'],
  },
  { name: 'Doing Nothing', categoryId: 'downtime', icon: CircleDashed, color: '#D4A72C', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  { name: 'Errand time', categoryId: 'downtime', icon: ShoppingCart, color: '#F0A8BC', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  {
    name: 'Pomodoro Break',
    categoryId: 'downtime',
    icon: Timer,
    color: '#E88A8A',
    onColor: 'text-charcoal',
    disappear: { mode: 'manual' },
    sub: ['Eating leaves', 'CCTV Control Station', 'Stretching', 'Humor content'],
  },

  // --- Tile 5: Movement & Body Therapy ----------------------------------
  {
    // Existing sub-list reused verbatim, plus Swimming and Badminton per
    // the PDF (Dancing/HIIT/Skipping/Running/Swimming/Badminton).
    name: 'Sports or Exercise',
    categoryId: 'movement',
    icon: Footprints,
    color: '#7A2E3B',
    onColor: 'text-white',
    disappear: { mode: 'auto', limit: 2 },
    sub: ['Dance', 'Skipping', 'Running', 'HIIT', 'Suryanamaskar', 'Moonnamaskar', 'Swimming', 'Badminton'],
  },
  {
    name: 'Breathwork',
    categoryId: 'movement',
    icon: Wind,
    color: '#C7D3DC',
    onColor: 'text-charcoal',
    disappear: { mode: 'auto', limit: 2 },
    sub: ['Anulom Vilnulom', 'Sigh', 'Yawn', 'Slow', 'Deep', 'Hold', 'Pranayama', 'Omkaram', 'Brahmari'],
  },
  { name: 'Walking', categoryId: 'movement', icon: Footprints, color: '#D9C79E', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  { name: 'Vipassana', categoryId: 'movement', icon: Flower2, color: '#E4941F', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Acupressure', categoryId: 'movement', icon: Hand, color: '#7A1F3D', onColor: 'text-white', disappear: { mode: 'manual' } },
  { name: 'Acupuncture', categoryId: 'movement', icon: Syringe, color: '#B0B4B9', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  { name: 'Physio Injury Prevention', categoryId: 'movement', icon: ShieldPlus, color: '#E8E1D3', onColor: 'text-charcoal', disappear: { mode: 'manual' } },

  // --- Tile 6: Work & Projects -------------------------------------------
  // The old "GEOM / HOSS / HECOLL" card is split: GEOM stands alone here,
  // HOSS moves into Experiments' sub-list below.
  { name: 'GEOM', categoryId: 'work', icon: Building2, color: '#66ABDA', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  {
    name: 'Experiments',
    categoryId: 'work',
    icon: FlaskConical,
    color: '#5B3A5E',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    sub: [
      'Relational Field Experiments',
      'Survival Edge Experiment',
      'HOSS experiments',
      'Yoga',
      'Surya Namaskar',
      'Moon Namaskar',
    ],
  },
  {
    name: 'Work',
    categoryId: 'work',
    icon: Briefcase,
    color: '#F2884C',
    onColor: 'text-charcoal',
    disappear: { mode: 'manual' },
    sub: ['Deep', 'Shallow', 'Creative'],
  },
  {
    // The old "Gmeet / Zoom" card's Coach/Therapist sub-options are now their
    // own standalone items below (Therapy, Coaching); its remaining two
    // (Cofounder, Personal Board of Director) fold in here, plus "Other".
    name: 'Gmeet calls',
    categoryId: 'work',
    icon: Video,
    color: '#35B5B5',
    onColor: 'text-charcoal',
    disappear: { mode: 'manual' },
    sub: ['Cofounder', 'Personal Board of Director', 'Other'],
  },
  // Renamed from "Writing — author journey" to match the PDF.
  { name: 'Author writing', categoryId: 'work', icon: PenLine, color: '#A32357', onColor: 'text-white', disappear: { mode: 'auto', limit: 1 } },

  // --- Tile 7: Nature & Spirit --------------------------------------------
  {
    // Existing sub-list reused verbatim, with the missing entries added so
    // it reads exactly as the PDF's full list.
    name: 'Spiritual Care',
    categoryId: 'nature',
    icon: HeartHandshake,
    color: '#D9A62E',
    onColor: 'text-charcoal',
    disappear: { mode: 'auto', limit: 5 },
    sub: ['Singing / worship time', 'Prayer', 'Bible reading', 'Gratitude', 'Manifestation'],
  },
  // Prayer, Sermons and Worship were, until now, pure freeform-note header
  // pills (`domain/notes.ts`'s `NOTE_BUTTONS` — keys `prayer`/`summons`/
  // `worship`) that never blocked real time on the Timeline. A confirmed
  // product round promotes all three to genuinely new top-level catalog
  // cards — reachable from the tile picker too, same as every other
  // quick-log-eligible card (Vipassana, Sports or Exercise, Breathwork,
  // Sleep) — so their header buttons move to `DISPLAY_BUTTONS` instead (see
  // `domain/displayButtons.ts`) and each Save now creates a real
  // `ScheduledActivity`. `Spiritual Care`'s own sub-list above is untouched —
  // these are separate, standalone activities, not a reclassification of it.
  {
    name: 'Prayer',
    categoryId: 'nature',
    icon: Hand,
    color: '#C1793D',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    // Mirrors the old `prayer` note button's own type vocabulary
    // (`PRAYER_TYPES` in `domain/notes.ts`) verbatim, duplicated here as
    // plain string literals per this file's existing convention (every
    // sub-list here is inline, never a shared/imported constant).
    sub: [
      'Adoration',
      'Thanksgiving',
      'Repentance',
      'Seeking forgiveness',
      'Petition/Supplication',
      'Intercession',
      'Contemplation',
    ],
  },
  { name: 'Sermons', categoryId: 'nature', icon: Church, color: '#8B5E3C', onColor: 'text-white', disappear: { mode: 'manual' } },
  // No `sub` list — Worship's quick-log popover uses a "Start time + number
  // of songs" entry mode instead of a type selector (see
  // `domain/displayButtons.ts`'s `WORSHIP_MINUTES_PER_SONG`).
  { name: 'Worship', categoryId: 'nature', icon: Music4, color: '#A5678E', onColor: 'text-white', disappear: { mode: 'manual' } },
  // The old "Nature connect" wrapper (sub: Sunlight/Breathwork/Star
  // sleeping) is dissolved — these were three independent items per the
  // PDF. Breathwork moved into Movement & Body Therapy above; Sunlight and
  // Star sleeping are promoted to their own top-level items here.
  { name: 'Daily Sunlight', categoryId: 'nature', icon: Sun, color: '#E8D24A', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Ocean Contact', categoryId: 'nature', icon: Waves, color: '#1D6FA5', onColor: 'text-white', disappear: { mode: 'manual' } },
  { name: 'Forest walk', categoryId: 'nature', icon: TreePine, color: '#2E5E3E', onColor: 'text-white', disappear: { mode: 'manual' } },
  { name: 'Star sleeping', categoryId: 'nature', icon: BedSingle, color: '#3B3B6D', onColor: 'text-white', disappear: { mode: 'manual' } },
  { name: 'Nursery visit', categoryId: 'nature', icon: Sprout, color: '#90AB86', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Gardening', categoryId: 'nature', icon: Trees, color: '#4C7A4C', onColor: 'text-white', disappear: { mode: 'auto', limit: 1 } },

  // --- Tile 8: Growth & Connection -----------------------------------------
  {
    name: 'Building & Rebuilding',
    categoryId: 'growth',
    icon: Headphones,
    color: '#2C5F9E',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    sub: ['Podcasts', 'Audiobook'],
  },
  { name: 'Human Connection', categoryId: 'growth', icon: Users, color: '#7B5CA5', onColor: 'text-white', disappear: { mode: 'manual' } },
  // Promoted from a "Gmeet / Zoom" sub-option to its own top-level item.
  { name: 'Therapy', categoryId: 'growth', icon: HandHeart, color: '#94AE30', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  // Promoted from "Gmeet / Zoom" -> "Coach".
  { name: 'Coaching', categoryId: 'growth', icon: GraduationCap, color: '#D54127', onColor: 'text-white', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Homework', categoryId: 'growth', icon: Table2, color: '#5E7A4C', onColor: 'text-white', disappear: { mode: 'manual' } },
  { name: 'Image Generation', categoryId: 'growth', icon: Image, color: '#E8C23A', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  {
    name: 'Learning',
    categoryId: 'growth',
    icon: Lightbulb,
    color: '#B0348F',
    onColor: 'text-white',
    disappear: { mode: 'manual' },
    sub: ['New Skills', 'New competency', 'New capacity'],
  },

  // --- Tile 9: Home & Chores ------------------------------------------------
  {
    name: 'Mopping/Brooming',
    categoryId: 'home',
    icon: Sparkles,
    color: '#F2F0EA',
    onColor: 'text-charcoal',
    hairline: true,
    disappear: { mode: 'auto', limit: 1 },
  },
  { name: 'Study table clean', categoryId: 'home', icon: Table2, color: '#E986A1', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  // PDF: "Mixed Pastel color" — a flat solid stand-in, not a gradient.
  { name: 'Clothes maintenance', categoryId: 'home', icon: Zap, color: '#C9B8DE', onColor: 'text-charcoal', disappear: { mode: 'auto', limit: 1 } },
  { name: 'Star Bazar visit', categoryId: 'home', icon: ShoppingCart, color: '#EDE3D0', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
  { name: 'Clean Toilets', categoryId: 'home', icon: Droplets, color: '#D8EEF0', onColor: 'text-charcoal', disappear: { mode: 'manual' } },
]

/**
 * Converts the legacy `sub`/`third` shape (max 2 levels, hand-authored on
 * each literal above) into the generalized, arbitrary-depth `children` tree
 * `domain/boardReducer.ts`'s `isStagingComplete`/`stagingOptions` actually
 * walk (PICKER-CUSTOM-1) — done ONCE here, at module load, so none of the
 * 53 literals above had to be hand-rewritten. A sub-option with no
 * corresponding `third` entry is a leaf (`children: undefined`), exactly
 * matching every drill-down's previous depth.
 */
function synthesizeChildren(card: Pick<ActivityCard, 'sub' | 'third'>): ActivityCard['children'] {
  if (!card.sub) return undefined
  return card.sub.map((subName) => ({
    name: subName,
    // A synthesized sub/third node is never itself rendered as a top-level
    // tile item — `categoryId`/`icon`/`color`/`onColor`/`disappear` are
    // structurally required by `ActivityCard` but never read for a
    // non-top-level node (`domain/disappear.ts` only ever evaluates a
    // TOP-LEVEL `ActivityCard`, and no component reads a child node's own
    // icon/colour — only its `name`). Placeholder values, deliberately
    // inert.
    categoryId: '',
    icon: CircleDashed,
    color: '',
    onColor: 'text-charcoal',
    disappear: { mode: 'manual' },
    children: card.third?.[subName]?.map((thirdName) => ({
      name: thirdName,
      categoryId: '',
      icon: CircleDashed,
      color: '',
      onColor: 'text-charcoal',
      disappear: { mode: 'manual' },
    })),
  })) as ActivityCard['children']
}

for (const card of ACTIVITY_CARDS) {
  card.children = synthesizeChildren(card)
}

// ---------------------------------------------------------------------- *
// Live registry (PICKER-CUSTOM-1) — every lookup below defaults to the
// static content above, exactly as it always has, UNLESS a real user's own
// tile/activity data has been loaded from the server. `state/
// useLiveActivityCatalogSync.ts` is the one caller of `setLiveActivityCatalog`
// — it only ever calls it once Supabase is configured AND that data has
// actually loaded, so local-only mode (rule 6) and every existing test in
// this codebase (none of which call the setter) see the exact same static
// catalog they always have, byte for byte.
// ---------------------------------------------------------------------- */
let liveCategories: Record<CategoryId, Category> | null = null
let liveCategoryOrder: CategoryId[] | null = null
let liveCards: ActivityCard[] | null = null
let liveCardsByName: Map<string, ActivityCard> | null = null

export function setLiveActivityCatalog(
  categories: Record<CategoryId, Category>,
  order: CategoryId[],
  cards: ActivityCard[],
): void {
  liveCategories = categories
  liveCategoryOrder = order
  liveCards = cards
  liveCardsByName = new Map(cards.map((card) => [card.name, card]))
  catalogChanged()
}

let catalogVersion = 0
const catalogListeners = new Set<() => void>()
function catalogChanged(): void {
  catalogVersion += 1
  catalogListeners.forEach((listener) => listener())
}

/** For `useSyncExternalStore`: the catalog is a plain registry, so a screen that lists it must be told when it changes. */
export function subscribeActivityCatalog(listener: () => void): () => void {
  catalogListeners.add(listener)
  return () => catalogListeners.delete(listener)
}
export function activityCatalogVersion(): number {
  return catalogVersion
}

/** Test-only (mirrors `api/catalog.ts`'s own `resetCatalogCache`) — drops any live catalog so the next lookup falls back to the static one. */
export function resetLiveActivityCatalog(): void {
  liveCategories = null
  liveCategoryOrder = null
  liveCards = null
  liveCardsByName = null
  catalogChanged()
}

/** The tiles to actually render — a signed-in user's own live set once loaded, else the static 9-tile default. */
export function effectiveCategories(): Record<CategoryId, Category> {
  return liveCategories ?? CATEGORIES
}

/** Same fallback as `effectiveCategories`, for on-screen tile order. */
export function effectiveCategoryOrder(): CategoryId[] {
  return liveCategoryOrder ?? CATEGORY_ORDER
}

export function findCard(name: string): ActivityCard | undefined {
  return (liveCardsByName ?? CARDS_BY_NAME).get(name)
}

/**
 * The first-level drill-down option NAMES for a card — e.g. the "type"
 * dropdown `HeaderButtonEditor`/`DisplayValueButton` build for an
 * activity-category quick-log button. Reads `card.children` (the
 * canonical, arbitrary-depth shape both the static and live catalogs
 * populate — see `ActivityCard.children`'s own doc comment), never the
 * legacy `card.sub` directly: a LIVE card (`domain/pickerHierarchy.ts`'s
 * `activityNodeToCard`) only ever sets `children`, so a call site still
 * reading `.sub` would silently see an empty list the moment a signed-in
 * user's own catalog loads (found in review — PICKER-CUSTOM-1's live-picker
 * rewiring missed these two call sites originally).
 */
export function firstLevelOptionNames(card: ActivityCard | undefined): string[] {
  return card?.children?.map((child) => child.name) ?? []
}

/** Every top-level activity in the current catalog — the signed-in user's own live set once loaded (including ones they created), else the static default. */
export function allActivityCards(): ActivityCard[] {
  return liveCards ?? ACTIVITY_CARDS
}

/** Every item belonging to one tile, in on-screen order — never re-sorted. */
export function cardsForCategory(categoryId: CategoryId): ActivityCard[] {
  return (liveCards ?? ACTIVITY_CARDS).filter((card) => card.categoryId === categoryId)
}

export function categoryOf(name: string): Category {
  const card = findCard(name)
  const categories = effectiveCategories()
  if (!card && import.meta.env.DEV) {
    // The taxonomy is content the client keeps renaming (PRODUCT-HANDOFF §10),
    // and a rename that misses a call site would otherwise show up only as a
    // tile quietly wearing the wrong category colour. Dev-only: never a
    // user-facing failure, and the first known category's fallback still renders.
    console.warn(
      `[activities] Unknown activity "${name}" — no card by that name in the current catalog. ` +
        `Falling back to a default category colour. Check for a taxonomy rename.`,
    )
  }
  const fallbackId = card?.categoryId ?? effectiveCategoryOrder()[0]
  return categories[fallbackId] ?? CATEGORIES.sleep
}

/**
 * The colour a real activity's timeline-strip segment fills with — the
 * item's own `color` (Tile Redesign §4), falling back to its tile's `light`
 * pastel only for a name with no current catalog entry (a stale/renamed
 * taxonomy reference — `categoryOf` above already logs that case in dev).
 */
export function itemFillColor(name: string | null): string {
  const card = findCard(name ?? '')
  return card?.color ?? categoryOf(name ?? '').light
}

const CARDS_BY_NAME = new Map(ACTIVITY_CARDS.map((card) => [card.name, card]))

/* ------------------------------------------------------------------ *
 * Flags — whole-slot markers. NOT timed activities, no duration, no capacity
 * cost. SCRUM-15 replaced the original 4-value "Protective response" option
 * set outright with this 14-value one, and dropped icons from the picker
 * (text-only, smaller — see `FlagPicker.tsx`) — every label here is already
 * a self-contained short phrase, so there's no separate abbreviated
 * "shortLabel" the way the old 4-value set needed one.
 * ------------------------------------------------------------------ */

export interface FlagDefinition {
  id: FlagId
}

export const FLAGS: FlagDefinition[] = [
  { id: 'Trauma Activation' },
  { id: 'Triggered' },
  { id: 'Attack' },
  { id: 'Anger' },
  { id: 'Procrastinated' },
  { id: 'Shut Down' },
  { id: 'Collapse' },
  { id: 'Over Accommodating' },
  { id: 'Hyper Responsibility' },
  { id: 'Over Function' },
  { id: 'Intellectualization' },
  { id: 'Optimization' },
  { id: 'Hyper Vigilance' },
  { id: 'Problem Solving' },
]

/* ------------------------------------------------------------------ *
 * "Activity quality" (formerly "How did it feel?") — a multi-select,
 * optional reflection on a logged activity. SCRUM-10 replaced the old
 * 5-value single-select vocabulary entirely with this 18-value multi-select
 * one (see `ActivityQuality` in domain/types.ts) — `Nourishing` and
 * `Draining` keep their old icons since the labels happen to survive into
 * the new list; every other icon choice is a fresh judgement call (none
 * were prescribed) — flagged in the PR description, cheap to swap later.
 * ------------------------------------------------------------------ */

export interface QualityDefinition {
  id: ActivityQuality
  icon: LucideIcon
}

export const QUALITIES: QualityDefinition[] = [
  { id: 'Resonance', icon: Waves },
  { id: 'Flow', icon: Wind },
  { id: 'Scattered', icon: Shuffle },
  { id: 'Overstimulated', icon: Zap },
  { id: 'Zone out', icon: CircleDashed },
  { id: 'Numb', icon: CircleSlash },
  { id: 'Engaged', icon: Sparkles },
  { id: 'Bored', icon: Timer },
  { id: 'Resistant', icon: Shield },
  { id: 'Frozen', icon: Snowflake },
  { id: 'Avoiding', icon: EyeOff },
  { id: 'Confusion', icon: HelpCircle },
  { id: 'Compulsive persistent', icon: Repeat },
  { id: 'Interoceptive Override', icon: Activity },
  { id: 'Addictive', icon: Magnet },
  { id: 'Nourishing', icon: HeartPulse },
  { id: 'Draining', icon: BatteryLow },
  { id: 'Energizing', icon: BatteryCharging },
]

/* ------------------------------------------------------------------ *
 * "Chronic Symptoms" — a multi-select, optional set of symptoms noticed
 * around a logged activity. Unlike quality/flags, any number of these can
 * be selected at once (see `ScheduledActivity.symptoms`). Icon choices are
 * a judgement call (none were prescribed), same as quality's — cheap to
 * swap later.
 * ------------------------------------------------------------------ */

export interface SymptomDefinition {
  id: Symptom
  icon: LucideIcon
}

export const SYMPTOMS: SymptomDefinition[] = [
  { id: 'Pitta', icon: Flame },
  { id: 'Inflammation', icon: Thermometer },
  { id: 'Right knee pain', icon: Bone },
  { id: 'Calves pain', icon: Footprints },
  { id: 'Temporal pain', icon: Brain },
  { id: 'Dryness', icon: Sun },
]

/* ------------------------------------------------------------------ *
 * "How was your sleep?" used to live here as a hardcoded, Sleep-only
 * vocabulary (`SLEEP_QUALITIES`/`SleepQualityId`). It's now an ordinary
 * `'multiselect'`-kind `header_button_note_fields` row like any other
 * button can configure — see `domain/headerButtons.ts`'s
 * `HeaderButtonNoteField` and `20260921060000_dynamic_note_fields.sql`.
 * Sleep's 11 default option labels live in `domain/headerButtons.ts`'s
 * `DEFAULT_HEADER_BUTTONS` (mirroring the DB seed) — this file no longer
 * carries a sleep-specific vocabulary or icon set at all.
 * ------------------------------------------------------------------ */
