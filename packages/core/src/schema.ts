// Content schema. YAML files under content/ are validated against these on every build.
import { z } from 'zod';
import { parseDate, parseSpan } from './dates.ts';

/** P1 landmark … P5 archive (not drawn). See docs/PLAN.md §3. */
export const Prominence = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
export type Prominence = z.infer<typeof Prominence>;

export const Confidence = z.enum(['attested', 'probable', 'disputed', 'legendary']);
/** How we know a lane exists — drives its texture (texts: plain, archaeology: lighter, legend: lighter still).
 *  `people`: a people or language family rather than a state, drawn as a line of dots (decision 52). */
export const Basis = z.enum(['texts', 'archaeology', 'legend', 'people']);

const DateText = z.string().refine((s) => { try { parseDate(s); return true; } catch { return false; } }, 'unparseable date');
const SpanText = z.string().refine((s) => { try { parseSpan(s); return true; } catch { return false; } }, 'unparseable span');

/** Where a fact comes from: `wikipedia:<Title>`, `britannica:<Topic>` or a web address. A title with a comma
 *  must be quoted in a `[…]` list, or YAML splits it in two; the half without a prefix fails here. */
const Source = z.string().regex(/^(wikipedia|britannica|https?):\S+$/, 'a source needs a prefix (wikipedia:Title) and no spaces; quote titles that contain a comma');

export const Endonym = z.object({
  text: z.string(),
  script: z.string(),
  translit: z.string().optional(),
});

export const Segment = z.object({
  name: z.string(),
  span: SpanText,
  /** Relative width step 1–6 (overrides the lane default). */
  weight: z.number().int().min(1).max(6).optional(),
  style: z.enum(['normal', 'interregnum']).default('normal'),
});

export const RelationType = z.enum(['succeeds', 'becomes', 'splits-into', 'merges-into', 'conquers', 'influences']);
export const Relation = z.object({
  type: RelationType,
  lane: z.string().optional(),
  lanes: z.array(z.string()).optional(),
  at: DateText,
  /** A few words drawn along a conquest / influence / merge arrow ("Rome destroys Carthage"). */
  label: z.string().max(60).optional(),
});

export const Event = z.object({
  id: z.string(),
  date: DateText,
  label: z.string().max(90),
  prominence: Prominence,
  confidence: Confidence.default('attested'),
  themes: z.array(z.string()).default([]),
  thread: z.string().optional(),
  /** Further threads this event is a stop on (an event can sit on several). */
  threads: z.array(z.string()).default([]),
  sources: z.array(Source).min(1, 'every event needs a source'),
  /** People who took part: the build checks they were alive at the date. */
  people: z.array(z.string()).default([]),
});

export const LaneImage = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** met:<objectID> (Met Open Access) or commons:File:<name> (Wikimedia Commons). */
  source: z.string().regex(/^(met:\d+|commons:File:.+)$/),
  /** Where on the time axis the image belongs. */
  date: DateText,
  prominence: Prominence,
  /** cutout: object lifted from its photo with a soft shadow; plate: framed rectangle (paintings, scenes);
   *  backdrop: printed into the paper (multiplied), unframed — the era maps; coin: a coin lifted from its
   *  photo as an embossed roundel (struck in the ruler's lifetime). */
  treatment: z.enum(['cutout', 'plate', 'backdrop', 'coin']),
  caption: z.string().max(80),
  /** Made in the era it illustrates (vs. a later depiction). */
  ofItsTime: z.boolean().default(true),
  /** Backdrops only: print light as ink (photographs of Earth against black space). */
  invert: z.boolean().default(false),
  /** Backdrops only: lift the object off its photo's background (Apple Vision) before printing. */
  lift: z.boolean().default(false),
});
export type LaneImage = z.infer<typeof LaneImage>;

export const Lane = z.object({
  id: z.string(),
  name: z.string(),
  endonym: Endonym.optional(),
  wikidata: z.string().regex(/^Q\d+$/).optional(),
  region: z.string(),
  sphere: z.string(),
  prominence: Prominence,
  basis: Basis.default('texts'),
  span: SpanText,
  /** Sub-region the lane belongs to (e.g. china, korea); groups are laid out in the order the sheet lists them. */
  group: z.string().optional(),
  /** Optional hand pin: fixed track position within the group. Normally the layout engine decides. */
  column: z.number().int().min(0).optional(),
  segments: z.array(Segment).default([]),
  relations: z.array(Relation).default([]),
  events: z.array(Event).default([]),
  images: z.array(LaneImage).default([]),
  /** Cliopatria polity names to show for this lane in the Atlas, when Wikidata/name matching misses. */
  cliopatria: z.array(z.string()).default([]),
  sources: z.array(Source).default([]),
});
/** Our own words on the landmarks (content/notes.yaml), keyed by lane or event id: the first thing the Folio says. */
export const NotesFile = z.object({
  lanes: z.record(z.string(), z.string().max(420)).default({}),
  events: z.record(z.string(), z.string().max(340)).default({}),
});
export type Lane = z.infer<typeof Lane>;
export type Event = z.infer<typeof Event>;

export const LaneFile = z.object({ lanes: z.array(Lane) });

export const Era = z.object({
  id: z.string(),
  name: z.string(),
  span: SpanText,
  forces: z.array(z.enum(['climate', 'migration', 'disease', 'war', 'technology', 'ideas'])).default([]),
  /** `title` is what the band across the chart says (a few words); `label` is the fuller Folio line. */
  turningPoint: z.object({ title: z.string().max(32).optional(), label: z.string(), span: SpanText }).optional(),
  /** "The world as they saw it": a map made in (or about) this era, printed into the left margin. */
  map: LaneImage.optional(),
  /** The engraving that stands for the age where it has no map of its own. */
  plate: z.string().optional(),
  /** Paper tint for the era's substrate band (very faint). */
  tint: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  /** The age's own colour in the index, where its paper tint is too pale or its neighbour's. */
  ink: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  /** A few sentences for the Folio. */
  note: z.string().optional(),
  sources: z.array(Source).default([]),
});
export type Era = z.infer<typeof Era>;

export const Region = z.object({
  id: z.string(),
  name: z.string(),
  /** Used in the frozen header when the full name doesn't fit. */
  short: z.string().optional(),
  /** Sub-regions, west to east. Lanes without a group use the region id. */
  groups: z.array(z.string()).default([]),
});
export type Region = z.infer<typeof Region>;

export const Sheet = z.object({
  title: z.string(),
  subtitle: z.string(),
  window: SpanText,
  /** Compressed stretches (e.g. the Neolithic prologue): `factor` 5 = a fifth of the normal space per year. */
  /** Piecewise time scale: space per year relative to the main scale (0.2 = compressed fivefold, 2 = doubled).
   *  Stretches not listed use the main scale. Each label is printed just below where its stretch begins. */
  scale: z.array(z.object({ span: SpanText, factor: z.number().min(0.05).max(10), label: z.string().optional() })).default([]),
  /** Draw the population curve and climate ribbons in the right margin. */
  margins: z.boolean().default(false),
  regions: z.array(Region),
  eras: z.array(Era),
});
export type Sheet = z.infer<typeof Sheet>;

export const Thread = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  /** One line on what the thread follows. */
  note: z.string().optional(),
  /** The engraving that stands for it in the index (content/atmosphere.yaml). */
  plate: z.string().optional(),
});
export const ClimateEpisode = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  span: SpanText,
  kind: z.enum(['warm', 'cold', 'dry', 'wet']),
  note: z.string(),
  sources: z.array(Source).min(1),
});
export type ClimateEpisode = z.infer<typeof ClimateEpisode>;

export const MarginsFile = z.object({
  population: z.object({
    note: z.string(),
    sources: z.array(Source).min(1),
    /** [date, millions of people] */
    points: z.array(z.tuple([DateText, z.number().positive()])).min(2),
    callouts: z.array(z.object({ year: DateText, label: z.string() })).default([]),
  }),
  climate: z.array(ClimateEpisode),
});
export type MarginsFile = z.infer<typeof MarginsFile>;

export const ThreadFile = z.object({ threads: z.array(Thread) });

/** What fills the open field between the lanes (decisions 52, 60; content/field.yaml). */
const FieldItem = {
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().max(34),
  span: SpanText,
  /** The lanes it touched: they say where on the sheet it belongs. */
  lanes: z.array(z.string()).min(1),
  themes: z.array(z.string()).default([]),
  note: z.string().max(420),
  sources: z.array(Source).min(1),
};
/** A current that crosses many lanes ("The Axial Age"): spaced capitals in the open paper. */
export const Movement = z.object({ ...FieldItem, prominence: z.union([z.literal(1), z.literal(2), z.literal(3)]) });
export type Movement = z.infer<typeof Movement>;
/** A region-period ("Greek Dark Ages"): a pale box behind its lanes. */
export const Zone = z.object(FieldItem);
export type Zone = z.infer<typeof Zone>;
export const FieldFile = z.object({ movements: z.array(Movement).default([]), zones: z.array(Zone).default([]) });

/** Atmosphere: a faint ink-printed engraving in the open paper of an era × region (decisions 30–31).
 *  Decoration, not information: no prominence, never clickable, credited like every image. */
export const Engraving = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  source: z.string().regex(/^(met:\d+|commons:File:.+)$/),
  region: z.string(),
  /** The stretch of time it may sit in; the layout picks the emptiest spot inside it. */
  span: SpanText,
  /** What it shows, for the credits. */
  caption: z.string().max(80),
  /** s / m / l: how much open paper it wants. */
  size: z.enum(['s', 'm', 'l']).default('m'),
  /** Made in the era it decorates (vs. a later depiction). */
  ofItsTime: z.boolean().default(false),
  invert: z.boolean().default(false),
  lift: z.boolean().default(false),
  /** Keep only this part of the scan, as fractions [left, top, right, bottom] (drops plate frames and captions). */
  crop: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  /** States whose page opens with it. */
  lanes: z.array(z.string()).default([]),
});
export type Engraving = z.infer<typeof Engraving>;
/** A plate: an engraving for the interface only (a lens, a thread, a page of the index, a state's page). */
export const Plate = Engraving.omit({ region: true, span: true, size: true });
export type Plate = z.infer<typeof Plate>;
export const AtmosphereFile = z.object({
  engravings: z.array(Engraving),
  plates: z.array(Plate).default([]),
  /** Engravings for the title page, one a day: the part of each that fills its wide window, and a voice to go with it. */
  covers: z.array(z.object({ plate: z.string(), crop: z.tuple([z.number(), z.number(), z.number(), z.number()]), voice: z.string() })).default([]),
  /** What stands on each page of the index before anything is pointed at. */
  pages: z.object({ lenses: z.string(), threads: z.string(), time: z.string() }).partial().default({}),
});
export type Thread = z.infer<typeof Thread>;

/** A person, drawn beside their lane at the century zoom with a thin bar for their lifetime. */
export const Person = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().max(40),
  lane: z.string(),
  /** Birth – death, human-style ("c. 551 – 479 BCE"). */
  life: SpanText,
  /** What they did, in a few words ("teacher of rulers"). */
  role: z.string().max(60),
  /** Themes for the lenses (religion, art, war, women…), like events. */
  themes: z.array(z.string()).default([]),
  prominence: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  endonym: Endonym.optional(),
  sources: z.array(Source).min(1),
});
export type Person = z.infer<typeof Person>;
export const PeopleFile = z.object({ people: z.array(Person) });

/** A voice: a short quotation from a primary source, set in italic beside a landmark (P1–P2) lane. */
export const Voice = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  lane: z.string(),
  date: DateText,
  /** The words, in English (keep under ~20 words; long quotes belong in the Folio, not on the canvas). */
  text: z.string().max(160),
  speaker: z.string().max(50),
  /** The work it comes from ("Analects 2.4"). */
  work: z.string().max(80),
  /** The translation used, when it is not our own plain rendering. */
  translation: z.string().optional(),
  themes: z.array(z.string()).default([]),
  prominence: z.union([z.literal(3), z.literal(4), z.literal(5)]),
  /** One of the few set large on the open paper near its lane, to be read from afar (decision 71). */
  large: z.boolean().default(false),
  sources: z.array(Source).min(1),
});
export type Voice = z.infer<typeof Voice>;
export const VoicesFile = z.object({ voices: z.array(Voice) });

/** Daily life: a short card on how ordinary people lived. Folio only, never drawn. */
export const DailyCard = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  lane: z.string(),
  span: SpanText,
  title: z.string().max(60),
  text: z.string().max(700),
  sources: z.array(Source).min(1),
});
export type DailyCard = z.infer<typeof DailyCard>;
export const DailyFile = z.object({ cards: z.array(DailyCard) });

/** A lens: one theme lit up across the chart, the rest dimmed. Matches items by their themes. */
export const Lens = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  themes: z.array(z.string()).min(1),
  note: z.string(),
  /** The engraving that stands for it in the index (content/atmosphere.yaml). */
  plate: z.string().optional(),
});
export type Lens = z.infer<typeof Lens>;
export const LensFile = z.object({ lenses: z.array(Lens) });

/**
 * A lens's own content (content/lenses/<id>.yaml), drawn only while that lens is on (decision 59):
 * conflicts as bands across the lanes involved, extra arrows, pictures, turning-point cards, and
 * why / what-it-changed notes for the lens's key events.
 */
const WhyAndAfter = { cause: z.string().max(420), consequence: z.string().max(420) };
export const LensConflict = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  span: SpanText,
  lanes: z.array(z.string()).min(1),
  prominence: Prominence,
  /** Who fought whom, in a line. */
  sides: z.string().optional(),
  ...WhyAndAfter,
  sources: z.array(Source).min(1),
});
export const LensArrow = z.object({ from: z.string(), to: z.string(), at: DateText, label: z.string().max(60) });
export const LensCard = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().max(40),
  date: DateText,
  lane: z.string(),
  /** A picture from this file's `images`. */
  image: z.string().optional(),
  /** One line on the map. */
  text: z.string().max(110),
  ...WhyAndAfter,
  sources: z.array(Source).min(1),
});
export const LensImage = LaneImage.extend({ lane: z.string() });
/** What a lens colours states by: a form of government, a faith (decisions 66, 67). */
export const StateForm = z.object({
  id: z.string().regex(/^[a-z-]+$/),
  name: z.string().max(34),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  note: z.string(),
});
/** A treaty: a thin line at its year joining the lanes that signed it. */
export const LensTreaty = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().max(60),
  date: DateText,
  lanes: z.array(z.string()).min(2),
  prominence: Prominence,
  ...WhyAndAfter,
  sources: z.array(Source).min(1),
});
/** How an idea travelled: a ring and a name where it arrived, and an arrow when it came from nearby. */
export const LensSpread = LensTreaty.omit({ lanes: true }).extend({ from: z.string().optional(), to: z.array(z.string()).min(1) });
export const LensContent = z.object({
  lens: z.string(),
  conflicts: z.array(LensConflict).default([]),
  arrows: z.array(LensArrow).default([]),
  images: z.array(LensImage).default([]),
  cards: z.array(LensCard).default([]),
  forms: z.array(StateForm).default([]),
  /** The side panel's heading for a state's forms over time ("How it was governed"). */
  statesHeading: z.string().default(''),
  /** The form of each state: one, or `start` and then the date of every change. */
  states: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())])).default({}),
  /** Events that fall in the year of a change of government but did not bring it. */
  coincidences: z.array(z.string()).default([]),
  /** What the form's name leaves out: who could not vote in a democracy, whose faith the colour doesn't show. */
  remarks: z.record(z.string(), z.string().max(260)).default({}),
  /** A dataset the forms follow from a given year on, credited on every state it covers. */
  statesCredit: z.object({ label: z.string(), url: z.string().url(), from: z.number(), forms: z.array(z.string()).optional() }).optional(),
  treaties: z.array(LensTreaty).default([]),
  spreads: z.array(LensSpread).default([]),
  /** Why and what it changed, for events already on the chart (keyed by event id). */
  /** `ask: happened` heads the cause "Why it happened" where nothing was fought (a treaty, a genocide). */
  notes: z.record(z.string(), z.object({ ...WhyAndAfter, ask: z.enum(['fought', 'happened']).optional() })).default({}),
});
export type LensContent = z.infer<typeof LensContent>;
/** content/why.yaml: why an event happened and what it changed, where no lens tells it. */
export const WhyFile = z.object({ why: z.record(z.string(), z.object(WhyAndAfter)) });
