/**
 * A variant as the variant window lists it: the witnesses that are there,
 * then one row for each reading (the edition's first), with the witnesses
 * that have it and what the edition's reading rests on; the readings that
 * are only reported, and the conjectures, after those. Built from the
 * collation site itself, not from the print apparatus, so that the popover
 * on a word, the list of variants and the editor read one structure and
 * cannot disagree.
 *
 * It says what each witness has and what follows from the text the edition
 * prints, and nothing of what a reading means or how it is formed. A witness
 * that is not there is not named. The wording is in `reader.variant`.
 */
import {
  additionIn,
  PROPOSER_NOT_NAMED,
  printedKind,
  printedTextIds,
  siteTokenIds,
  trimPunctuation,
  unbracketed,
  witnessesAt,
  type Attachment,
  type OrderVariant,
  type Reading,
  type Site,
} from '@varians/core';
import { reader as r } from '$lib/strings/reader';
import { DEFAULT_SIGLA } from './marks';
import type { EditionPrint } from './edition-text';
import {
  asPassage,
  editionTokensAt,
  orderKey,
  orderSiteIndex,
  siteKey,
  siteLabel,
  siteOf,
} from './sites';
import { passageIndex, standsIn, unprintedAt } from './passages';
import type { ReaderNote, ReaderSegment, ReaderSiglum } from './types';

/** A witness shown by its siglum, which opens the witness. */
export interface WitnessChip {
  kind: 'witness';
  /** The siglum as printed: a state of the witness has its own (A¹, A v.l.). */
  siglum: string;
  /** The witness's name: the siglum's accessible name and its title. */
  name: string;
  /** The siglum of the conspectus the Witnesses panel opens on; null for a witness the conspectus does not list. */
  witness: string | null;
  /** A state of the witness collated under a siglum of its own. */
  state: boolean;
  /** Only a report gives the witness this reading, from this source (empty when none is named). */
  reported?: { source: string };
}

/** A group's siglum with its members beside it; the members are never left out. */
export interface GroupChip {
  kind: 'group';
  siglum: string;
  note: string | null;
  members: WitnessChip[];
}

export type Chip = WitnessChip | GroupChip;

/**
 * What stands in place of a reading's words where they are not there to be
 * quoted, or before them: where a block of segments stands is said "after" the
 * segment it follows, or "first" where it opens the text.
 */
export type Lead = 'notIn' | 'delete' | 'lacuna' | 'add' | 'move' | 'after' | 'first';

/** What a row's reading rests on, after its sigla. */
export type Rest =
  | { kind: 'conjecture'; name: string | null; what: 'conjecture' | 'delete' | 'lacuna' }
  | { kind: 'editor' };

/**
 * Where a variant stands: its words, or the word a point between two words
 * follows or precedes; for whole segments, their labels. In a link, only the
 * word it follows or precedes.
 */
export interface Where {
  words: string;
  place: { side: 'after' | 'before'; word: string } | null;
  /**
   * A variant over whole segments has no words to quote and is named by labels:
   * those of the segments it concerns ("1.4–1.5"), and, for a segment the edition
   * does not print, the label of the segment it stands after.
   */
  lines?: { labels: string; after?: string };
}

/** A link from a row to the variant where the same witnesses have the words in another place. */
export interface RowLink {
  key: string;
  where: Where;
}

/**
 * What a row was made from, for a surface that acts on rows: the edition
 * editor adopts a witness's reading, a reported reading or a conjecture.
 * Rows of the edition's own reading have none, nor those that stand at no
 * variant.
 */
export type RowOrigin =
  | { kind: 'reading'; reading: Reading }
  | { kind: 'attachment'; attachment: Attachment };

export interface Row {
  kind: 'edition' | 'witnesses' | 'reported' | 'conjecture';
  /** Said before the words, or in their place when there are none. */
  lead: Lead | null;
  /** The reading's words; the edition's with its critical signs. */
  words: string;
  /** The witnesses that have it: groups gathered, the reported ones last. */
  chips: Chip[];
  rests: Rest[];
  /** What the row rests on, printed after it: "West 1998, 45". */
  references: string[];
  links: RowLink[];
  /** What the row was made from, where it is a reading that can be taken in a variant of a segment. */
  origin?: RowOrigin;
}

export interface Variant extends Where {
  key: string;
  /** The passage the variant is in, by its first segment: with `siteIndex`, what it is found by. Over the order of whole segments, the first of them, with an index of its own (`orderSiteIndex`). */
  segmentId: string;
  siteIndex: number;
  /** The segment the variant stands in: the first its words lie in. */
  stands: string;
  /** The label of the segments its words lie in ("1.5", "1.5–1.6"). */
  label: string;
  /** The editor judges it minor: it is in the window only when the reader asks for the minor variants. */
  minor: boolean;
  interpretative: boolean;
  /** The witnesses that are there; null when none is. */
  there: { count: number; total: number; all: boolean; chips: Chip[] } | null;
  /** The witnesses in which the words are an addition. */
  addition: Chip[] | null;
  rows: Row[];
  /** The editor's notes on these words. */
  notes: ReaderNote[];
}

export interface EditionGroup {
  siglum: string;
  members: readonly string[];
  note?: string;
}

export interface VariantContext {
  /** The conspectus: siglum, witness name, transcription. */
  sigla: readonly ReaderSiglum[];
  /** The edition's groups of sigla. */
  groups?: readonly EditionGroup[];
  /** How the edition prints its words; without it the words are the collation's. */
  edition?: EditionPrint;
  /** The labels of the segments, those the edition does not print included, for variants over whole segments. */
  labelOf?: Readonly<Record<string, string>>;
  /** The edition's segments in the order of its text, to tell a run of segments from segments apart. */
  order?: readonly string[];
  /** Where witnesses have whole segments in another order, as the page was sent them: a variant is at its place in the list. */
  orders?: readonly OrderVariant[];
  /** The passages at hand, by their first segment: where a variant that leads to one in another passage finds it. */
  passages?: Readonly<Record<string, ReaderSegment | undefined>>;
}

/** A second text of a witness: the variants it notes, or one of its states by its place in the list. */
type State = { kind: 'variant' } | { kind: 'original' } | { kind: 'state'; k: number };

/** A chip with the place it stands in the conspectus, for putting chips in its order. */
interface Ranked {
  rank: number;
  chip: WitnessChip;
}

/** The conspectus read for chips: witnesses by transcription id and by siglum. */
class Conspectus {
  private byText = new Map<string, number>();
  private bySiglum = new Map<string, { index: number; state?: State }>();
  /** The witnesses with a transcript. */
  readonly total: number;

  constructor(private sigla: readonly ReaderSiglum[]) {
    sigla.forEach((s, i) => {
      if (s.transcriptionId) this.byText.set(s.transcriptionId, i);
      this.bySiglum.set(s.siglum, { index: i });
      (s.states ?? []).forEach((state, k) => {
        if (!this.bySiglum.has(state.siglum))
          this.bySiglum.set(state.siglum, { index: i, state: { kind: 'state', k } });
      });
      if (s.variantSiglum && !this.bySiglum.has(s.variantSiglum))
        this.bySiglum.set(s.variantSiglum, { index: i, state: { kind: 'variant' } });
    });
    this.total = sigla.filter((s) => s.transcriptionId).length;
  }

  /** Whether this text is the transcript of a witness of the conspectus, and no state of one. */
  isWitnessText(id: string): boolean {
    return this.byText.has(id);
  }

  private chip(index: number | undefined, siglum: string, state?: State): Ranked {
    const entry = index === undefined ? undefined : this.sigla[index];
    if (!entry)
      return {
        rank: Number.MAX_SAFE_INTEGER,
        chip: {
          kind: 'witness',
          siglum,
          name: r.variant.unknownWitness(siglum),
          witness: null,
          state: false,
        },
      };
    const name = entry.witnessName.trim() || r.variant.unknownWitness(entry.siglum);
    if (state?.kind === 'state' || state?.kind === 'original') {
      const k =
        state.kind === 'state'
          ? state.k
          : (entry.states ?? []).findIndex((s) => s.kind === 'original');
      const found = k >= 0 ? entry.states?.[k] : undefined;
      const named =
        found?.kind === 'stage'
          ? r.variant.afterStage(name, found.stage ?? 1)
          : found?.kind === 'hand'
            ? r.variant.correctedBy(name, found.hand ?? r.variant.anotherHand)
            : r.variant.beforeCorrection(name);
      return {
        rank: index! + 0.3 + Math.max(k, 0) * 0.01,
        chip: {
          kind: 'witness',
          siglum: found?.siglum || siglum || entry.siglum,
          name: named,
          witness: entry.siglum,
          state: true,
        },
      };
    }
    if (state?.kind === 'variant')
      return {
        rank: index! + 0.6,
        chip: {
          kind: 'witness',
          siglum: entry.variantSiglum || siglum || `${entry.siglum} v.l.`,
          name: r.variant.variantNoted(name),
          witness: entry.siglum,
          state: true,
        },
      };
    return {
      rank: index!,
      chip: { kind: 'witness', siglum: entry.siglum, name, witness: entry.siglum, state: false },
    };
  }

  /** A text of the collation by its id, else by the siglum it was collated under. */
  private ofText(id: string, siglum: string): Ranked {
    const second = /^(.*):(original|variant|s(\d+))$/u.exec(id);
    if (second) {
      const index = this.byText.get(second[1]!);
      const state: State =
        second[2] === 'variant'
          ? { kind: 'variant' }
          : second[2] === 'original'
            ? { kind: 'original' }
            : { kind: 'state', k: Number(second[3]) };
      // A text named only by its id has its siglum from the conspectus, when the conspectus gives it.
      if (index !== undefined) return this.chip(index, siglum === id ? '' : siglum, state);
    }
    const index = this.byText.get(id);
    if (index !== undefined) return this.chip(index, siglum);
    const bySiglum = this.bySiglum.get(siglum);
    return this.chip(bySiglum?.index, siglum, bySiglum?.state);
  }

  /** The witnesses of a reading, the edition's own text left out, in the order of the conspectus. */
  ofReading(reading: Reading, baseId: string): WitnessChip[] {
    // A witness whose second state agrees with it is named once: "A", not also "A v.l.".
    const named = new Set(printedTextIds(reading));
    const found: Ranked[] = [];
    reading.textIds.forEach((id, i) => {
      if (id === baseId || !named.has(id)) return;
      found.push(this.ofText(id, reading.sigla[i] ?? id));
    });
    return sorted(found);
  }

  ofTexts(ids: readonly string[]): WitnessChip[] {
    return sorted(ids.map((id) => this.ofText(id, id)));
  }

  /** A witness by the siglum a report names it by. */
  ofSiglum(siglum: string): WitnessChip {
    const found = this.bySiglum.get(siglum);
    return this.chip(found?.index, siglum, found?.state).chip;
  }
}

function sorted(found: Ranked[]): WitnessChip[] {
  const seen = new Set<string>();
  return found
    .sort((a, b) => a.rank - b.rank)
    .map((f) => f.chip)
    .filter((chip) => {
      const id = `${chip.name}\u0000${chip.siglum}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

/**
 * The witnesses with each group's members gathered under its siglum, where
 * all the members are there: the group stands where its first member stood,
 * the members in the order of the conspectus.
 */
export function gather(
  chips: readonly WitnessChip[],
  groups: readonly EditionGroup[] = [],
): Chip[] {
  const plain = new Set<string>();
  for (const chip of chips)
    if (!chip.state && !chip.reported && chip.witness) plain.add(chip.witness);
  const taken = new Set<string>();
  const formed = new Map<string, EditionGroup>();
  // The widest group first, so that a witness is gathered once.
  for (const group of [...groups].sort((a, b) => b.members.length - a.members.length)) {
    if (group.members.length < 2) continue;
    if (!group.members.every((m) => plain.has(m) && !taken.has(m))) continue;
    for (const member of group.members) {
      taken.add(member);
      formed.set(member, group);
    }
  }
  const out: Chip[] = [];
  const placed = new Set<EditionGroup>();
  for (const chip of chips) {
    const group =
      !chip.state && !chip.reported && chip.witness ? formed.get(chip.witness) : undefined;
    if (!group) {
      out.push(chip);
      continue;
    }
    if (placed.has(group)) continue;
    placed.add(group);
    out.push({
      kind: 'group',
      siglum: group.siglum,
      note: group.note?.trim() || null,
      members: chips.filter(
        (c) => !c.state && !c.reported && c.witness && group.members.includes(c.witness),
      ),
    });
  }
  return out;
}

function sameWords(a: string, b: string): boolean {
  return trimPunctuation(a).normalize('NFC') === trimPunctuation(b).normalize('NFC');
}

function referencesOf(
  attachment: Attachment,
  cites: Record<string, string[]>,
  withSource: boolean,
): string[] {
  const out: string[] = [];
  const source = unbracketed(attachment.source);
  if (withSource && source) out.push(source);
  for (const cite of cites[attachment.id] ?? []) if (cite && !out.includes(cite)) out.push(cite);
  return out;
}

/** The proposer of a conjecture as a row names it, null where its record names none. */
function proposer(name: string): string | null {
  return name === PROPOSER_NOT_NAMED ? null : name;
}

/** What a conjecture does, where the words alone do not say it. */
function conjectureWhat(attachment: Attachment): 'conjecture' | 'delete' | 'lacuna' {
  if (attachment.conjectureKind === 'deletion') return 'delete';
  if (attachment.conjectureKind === 'lacuna') return 'lacuna';
  return 'conjecture';
}

/** A conjecture's row: what it proposes, its proposer, and what it cites. */
function conjectureRow(attachment: Attachment, cites: Record<string, string[]>): Row {
  const words = trimPunctuation(attachment.text);
  let lead: Lead | null = null;
  let said = words;
  switch (attachment.conjectureKind) {
    case 'deletion':
      lead = 'delete';
      said = '';
      break;
    case 'lacuna':
      lead = 'lacuna';
      said = '';
      break;
    case 'addition':
    case 'supplement':
      if (words) lead = 'add';
      else lead = 'lacuna';
      break;
    case 'transposition':
      if (!words) lead = 'move';
      break;
    default:
      if (!words) lead = 'delete';
  }
  return {
    kind: 'conjecture',
    lead,
    words: said,
    chips: [],
    rests: [{ kind: 'conjecture', name: proposer(attachment.name), what: 'conjecture' }],
    references: referencesOf(attachment, cites, true),
    links: [],
  };
}

/** A reading reported for a witness, as a chip marked with its source. */
function reportedChip(attachment: Attachment, conspectus: Conspectus): WitnessChip {
  return {
    ...conspectus.ofSiglum(attachment.name),
    reported: { source: unbracketed(attachment.source) },
  };
}

/** A reported reading no row gives, as a row of its own. */
function reportedRow(
  attachment: Attachment,
  conspectus: Conspectus,
  cites: Record<string, string[]>,
): Row {
  return {
    kind: 'reported',
    lead: attachment.text === '' ? 'notIn' : null,
    words: trimPunctuation(attachment.text),
    chips: [reportedChip(attachment, conspectus)],
    rests: [],
    references: referencesOf(attachment, cites, false),
    links: [],
  };
}

/** The word a stretch of the edition's words follows, or at the start of a segment precedes. */
function placeOf(segment: ReaderSegment, from: number, to: number): Where['place'] {
  const before = segment.baseUnits[from - 1];
  const after = segment.baseUnits[to];
  if (before) return { side: 'after', word: trimPunctuation(before.text) };
  if (after) return { side: 'before', word: trimPunctuation(after.text) };
  return null;
}

/**
 * The edition's words at a site, and where it stands, as the head of the
 * window says it. A segment the edition does not print has no words of the
 * edition: it stands after the segment before it.
 */
function whereOf(segment: ReaderSegment, site: Site, context: VariantContext): Where {
  const base = site.readings.find((reading) => reading.base);
  const where: Where = {
    words: base && base.text !== '' ? trimPunctuation(base.text) : '',
    place: site.baseFrom === site.baseTo ? placeOf(segment, site.baseFrom, site.baseTo) : null,
  };
  // A segment the edition does not print: named by its label and the segment it stands after.
  const unprinted = unprintedAt(asPassage(segment), site.index);
  if (unprinted) {
    const label = (id: string) =>
      segment.segments?.find((p) => p.segmentId === id)?.label ?? context.labelOf?.[id];
    const after = label(unprinted.after);
    where.lines = {
      labels: label(unprinted.segmentId) ?? unprinted.segmentId,
      ...(after ? { after } : {}),
    };
  }
  return where;
}

/** Where a variant stands as plain text, for labels. */
export function whereText(where: Where): string {
  if (where.words) return where.words;
  if (where.lines)
    return where.lines.after ? `${r.variant.after} ${where.lines.after}` : where.lines.labels;
  if (!where.place) return '';
  return `${where.place.side === 'after' ? r.variant.after : r.variant.before} ${where.place.word}`;
}

/** What a row rests on besides its witnesses, in words: "Bentley, conjecture", "the editor". */
export function restText(row: Pick<Row, 'lead'>, rest: Rest): string {
  if (rest.kind === 'editor')
    return row.lead === 'notIn' ? r.variant.theEdition : r.variant.theEditor;
  return rest.name === null
    ? `${r.variant[rest.what]}, ${r.variant.proposerNotNamed}`
    : `${rest.name}, ${r.variant[rest.what]}`;
}

/** The siglum of a chip, or of a group and its members, as plain text. */
export function chipText(chip: Chip): string {
  return chip.kind === 'group'
    ? `${chip.siglum} (${chip.members.map((m) => m.siglum).join(' ')})`
    : chip.siglum;
}

/** The edition's words at a site as the edition prints them; the lacuna sign where it prints one. */
function editionWords(
  segment: ReaderSegment,
  site: Site,
  base: Reading | undefined,
  interpretative: boolean,
  adopted: Attachment | undefined,
  context: VariantContext,
): string {
  const ids = siteTokenIds(site, segment.baseUnits);
  let words = '';
  if (ids.length > 0) {
    words = context.edition
      ? context.edition.words(ids, interpretative)
      : interpretative
        ? (base?.text ?? '')
        : trimPunctuation(base?.text ?? '');
  } else if (site.baseFrom === site.baseTo && context.edition) {
    const before = segment.baseUnits[site.baseFrom - 1]?.tokenIds.at(-1) ?? null;
    const after = segment.baseUnits[site.baseFrom]?.tokenIds[0] ?? null;
    words = context.edition.lacunaBetween(before, after);
  }
  if (words === '' && (base?.lacunose || adopted?.conjectureKind === 'lacuna'))
    words = context.edition?.lacuna ?? DEFAULT_SIGLA.lacuna;
  return words;
}

/** Some notes with the words they stand on, as the edition prints them. */
export function notesWithWords(
  notes: readonly ReaderNote[],
  { edition }: Pick<VariantContext, 'edition'>,
): ReaderNote[] {
  return notes.map((note) => ({
    ...note,
    words: note.tokenIds.length ? (edition?.words(note.tokenIds, false) ?? '') : '',
  }));
}

/** The edition's notes on the words of a site. */
export function notesAt(segment: ReaderSegment, siteIndex: number): ReaderNote[] {
  const words = new Set(editionTokensAt(segment, siteIndex));
  return (segment.notes ?? []).filter((note) => note.tokenIds.some((id) => words.has(id)));
}

/** The words of a reading as a row says them: edge punctuation left off, unless the letters are the same and a mark may be the difference. */
function readingWords(reading: Reading, interpretative: boolean): string {
  return interpretative ? reading.text : trimPunctuation(reading.text);
}

/** A row being built: its reading, and the witnesses and reports that stand with it. */
interface Entry {
  row: Row;
  /** The texts that have the reading, for finding which witnesses moved. */
  textIds: readonly string[];
  /** The reading as the collation has it, for finding the reports that give it. */
  plain: string;
  witnesses: WitnessChip[];
  reported: WitnessChip[];
}

/** A variant of a segment as the window lists it, or null when the segment has no such site. */
export function variantOf(
  segment: ReaderSegment,
  siteIndex: number,
  context: VariantContext,
): Variant | null {
  const site = siteOf(segment, siteIndex);
  if (!site) return null;
  const conspectus = new Conspectus(context.sigla);
  const baseId = segment.collation.baseId;
  const base = site.readings.find((reading) => reading.base);
  const others = site.readings.filter((reading) => !reading.base);
  const attached = segment.attachments[siteIndex] ?? [];
  const cites = segment.cites ?? {};
  const interpretative = printedKind(site, attached) === 'interpretative';
  const adopted = attached.find((a) => a.adopted && a.kind === 'conjecture');
  const supports = attached.filter((a) => a.adopted && a.kind === 'reported');
  const groups = context.groups ?? [];

  // The witnesses that are there: those of the conspectus with a transcript that stand in a reading.
  const order = context.sigla.flatMap((s) => s.transcriptionId ?? []);
  const thereChips = conspectus.ofTexts(
    witnessesAt(site, baseId, order).filter((id) => conspectus.isWitnessText(id)),
  );

  // The edition's row.
  const baseChips = base ? conspectus.ofReading(base, baseId) : [];
  const words = editionWords(segment, site, base, interpretative, adopted, context);
  const edition: Entry = {
    row: {
      kind: 'edition',
      lead: words === '' ? 'notIn' : null,
      words,
      chips: [],
      rests: [],
      references: [],
      links: [],
    },
    textIds: [],
    plain: base?.text ?? '',
    witnesses: baseChips,
    reported: supports.map((a) => reportedChip(a, conspectus)),
  };
  if (adopted) {
    edition.row.rests.push({
      kind: 'conjecture',
      name: proposer(adopted.name),
      what: conjectureWhat(adopted),
    });
    edition.row.references.push(...referencesOf(adopted, cites, true));
  }
  for (const support of supports)
    for (const cite of referencesOf(support, cites, false))
      if (!edition.row.references.includes(cite)) edition.row.references.push(cite);
  if (!adopted && baseChips.length === 0 && edition.reported.length === 0)
    edition.row.rests.push({ kind: 'editor' });

  // The witnesses' rows.
  const witnessRows: Entry[] = [];
  for (const reading of others) {
    const chips = conspectus.ofReading(reading, baseId);
    if (chips.length === 0) continue;
    const none = reading.omission || reading.text === '';
    witnessRows.push({
      row: {
        kind: 'witnesses',
        lead: none ? 'notIn' : null,
        words: none ? '' : readingWords(reading, interpretative),
        chips: [],
        rests: [],
        references: [],
        links: [],
        origin: { kind: 'reading', reading },
      },
      textIds: reading.textIds,
      plain: reading.text,
      witnesses: chips,
      reported: [],
    });
  }

  // Reported readings join the row that gives their words, or stand in a row of their own;
  // a conjecture not adopted has a row each.
  const own: Row[] = [];
  const conjectures: Row[] = [];
  for (const attachment of attached) {
    if (attachment.adopted) continue;
    if (attachment.kind === 'conjecture') {
      conjectures.push({
        ...conjectureRow(attachment, cites),
        origin: { kind: 'attachment', attachment },
      });
      continue;
    }
    const same = [edition, ...witnessRows].find(
      (entry) =>
        sameWords(entry.plain, attachment.text) &&
        (attachment.text !== '' || entry.row.lead === 'notIn'),
    );
    if (!same) {
      own.push({
        ...reportedRow(attachment, conspectus, cites),
        origin: { kind: 'attachment', attachment },
      });
      continue;
    }
    const chip = reportedChip(attachment, conspectus);
    // A witness that has the words itself needs no report of them.
    if (![...same.witnesses, ...same.reported].some((c) => c.siglum === chip.siglum))
      same.reported.push(chip);
    for (const cite of referencesOf(attachment, cites, false))
      if (!same.row.references.includes(cite)) same.row.references.push(cite);
  }

  // Sigla: the witnesses, groups gathered, then the reported ones.
  for (const entry of [edition, ...witnessRows])
    entry.row.chips = [...gather(entry.witnesses, groups), ...entry.reported];

  // A witness whose words stand in another place, of this passage or another: each of the two variants links the other.
  const moved = site.transposition;
  const there = moved?.inPassage !== undefined ? context.passages?.[moved.inPassage] : segment;
  const elsewhere = moved && (moved.inPassage !== undefined || moved.withSite !== site.index);
  const other = elsewhere && there ? siteOf(there, moved!.withSite) : undefined;
  if (moved && elsewhere && there && other) {
    const link: RowLink = {
      key: siteKey(there.segmentId, other.index),
      // The words of the other variant would only repeat the row's: where it stands tells more.
      where: { words: '', place: placeOf(there, other.baseFrom, other.baseTo) },
    };
    for (const { row, textIds } of witnessRows)
      if (textIds.some((id) => moved.textIds.includes(id))) row.links.push(link);
  }

  // An addition: the edition has no words where witnesses have some, or prints all of them as deleted.
  const deleted = !!context.edition?.deleted(siteTokenIds(site, segment.baseUnits));
  const added = additionIn(site, baseId, deleted);
  const additionChips = added.length ? gather(conspectus.ofTexts(added), groups) : null;

  const where = whereOf(segment, site, context);
  return {
    key: siteKey(segment.segmentId, siteIndex),
    segmentId: segment.segmentId,
    siteIndex,
    stands: standsIn(asPassage(segment), siteIndex),
    label: siteLabel(segment, siteIndex, context.labelOf),
    ...where,
    minor: site.minor === true,
    interpretative,
    there: thereChips.length
      ? {
          count: thereChips.length,
          total: conspectus.total,
          all: thereChips.length >= conspectus.total,
          chips: gather(thereChips, groups),
        }
      : null,
    addition: additionChips,
    rows: [edition.row, ...witnessRows.map((w) => w.row), ...own, ...conjectures],
    notes: notesWithWords(notesAt(segment, siteIndex), context),
  };
}

/** The label of a segment as the head of a window says it. */
function labelOfSegment(id: string, context: Pick<VariantContext, 'labelOf'>): string {
  return context.labelOf?.[id] ?? id;
}

/** The labels of some segments as a head says them: a run is "1.4–1.5", segments apart are listed. */
export function labelsOf(
  ids: readonly string[],
  context: Pick<VariantContext, 'labelOf' | 'order'>,
): string {
  const label = (id: string) => labelOfSegment(id, context);
  if (ids.length < 2) return ids.map(label).join('');
  const at = context.order ? new Map(context.order.map((id, k) => [id, k] as const)) : null;
  const run =
    at === null ||
    ids.every((id, i) => {
      if (i === 0) return true;
      const here = at.get(id);
      const before = at.get(ids[i - 1]!);
      return here !== undefined && before !== undefined && here === before + 1;
    });
  return run ? `${label(ids[0]!)}–${label(ids[ids.length - 1]!)}` : ids.map(label).join(', ');
}

/**
 * A variant over the order of whole segments as the window lists it, by its
 * place among the page's (`context.orders`), or null when there is none. The
 * rows are the segments' labels in each order, the edition's first; for a
 * block far from its place, after which segment each reading has it, or "first"
 * where it opens the text. The witnesses that are there are those in its
 * readings.
 */
export function orderVariantOf(index: number, context: VariantContext): Variant | null {
  const order = context.orders?.[index];
  if (!order || order.segments.length === 0) return null;
  const conspectus = new Conspectus(context.sigla);
  const groups = context.groups ?? [];
  const label = (id: string) => labelOfSegment(id, context);

  const rowOf = (
    reading: { base: boolean; textIds: readonly string[] },
    lead: Lead | null,
    words: string,
  ): Row => {
    const chips = gather(conspectus.ofTexts(reading.textIds), groups);
    return {
      kind: reading.base ? 'edition' : 'witnesses',
      lead,
      words,
      chips,
      // The edition's order stands on the editor's judgement where no witness has it.
      rests: reading.base && chips.length === 0 ? [{ kind: 'editor' }] : [],
      references: [],
      links: [],
    };
  };
  const rows = order.far
    ? order.readings.map((reading) =>
        rowOf(
          reading,
          reading.after === null ? 'first' : 'after',
          reading.after === null ? '' : label(reading.after),
        ),
      )
    : order.readings.map((reading) => rowOf(reading, null, reading.segments.map(label).join(' ')));

  const ids = [...new Set(order.readings.flatMap((reading) => reading.textIds))];
  const thereChips = conspectus.ofTexts(ids.filter((id) => conspectus.isWitnessText(id)));
  const first = order.segments[0]!;
  return {
    key: orderKey(index),
    segmentId: first,
    siteIndex: orderSiteIndex(index),
    stands: first,
    label: label(first),
    words: '',
    place: null,
    lines: { labels: labelsOf(order.segments, context) },
    minor: order.minor === true,
    interpretative: false,
    there: thereChips.length
      ? {
          count: thereChips.length,
          total: conspectus.total,
          all: thereChips.length >= conspectus.total,
          chips: gather(thereChips, groups),
        }
      : null,
    addition: null,
    rows,
    notes: [],
  };
}

/** The variants that stand in one segment, with what belongs to the segment as a whole. */
export interface SegmentVariants {
  segmentId: string;
  label: string;
  /** The passage the segment is in, by its first segment; none where it was not given. */
  passage: string | null;
  places: Variant[];
  /** Conjectures and reported readings no variant took, as rows. */
  unplaced: Row[];
  /** Notes on words that are at none of the variants listed. */
  notes: ReaderNote[];
}

/** One conjecture or reported reading that stands at no variant, as a row. */
export function unplacedRow(
  attachment: Attachment,
  context: VariantContext,
  cites: Record<string, string[]> = {},
): Row {
  return attachment.kind === 'reported'
    ? reportedRow(attachment, new Conspectus(context.sigla), cites)
    : conjectureRow(attachment, cites);
}

/** Where a site stands in its segment's text: an addition before the word it precedes. */
function textOrder(site: Site): number {
  return site.baseFrom * 2 - (site.baseFrom === site.baseTo ? 1 : 0);
}

/**
 * The variants of some segments in the order of the text, each under the
 * segment it stands in (the first its words lie in), whichever passage gave
 * it: the sites `shown` names (by site key; those the reader marks), with
 * the segment's unplaced conjectures and its other notes. Segments with none
 * of these are left out. After each segment come the segments the edition
 * does not print that stand after it in its passage. A variant over the
 * order of whole segments stands with the first of its segments that is
 * listed, after that segment's own.
 */
export function variantsOf(
  segmentIds: string[],
  segments: Record<string, ReaderSegment | undefined>,
  shown: { has(key: string): boolean },
  context: VariantContext,
): SegmentVariants[] {
  const given = Object.values(segments).filter((s): s is ReaderSegment => s !== undefined);
  const index = passageIndex(given.map(asPassage));
  const passageOf = (id: string) => {
    const at = index.get(id);
    return at !== undefined ? segments[at] : undefined;
  };
  // Each segment asked for, and after it the segments of its passage the edition does not print.
  const listed: string[] = [];
  for (const id of segmentIds) {
    if (!listed.includes(id)) listed.push(id);
    const parts = passageOf(id)?.segments ?? [];
    const at = parts.findIndex((p) => p.segmentId === id);
    for (let k = at + 1; at >= 0 && k < parts.length && !parts[k]!.printed; k++)
      if (!listed.includes(parts[k]!.segmentId)) listed.push(parts[k]!.segmentId);
  }
  const hosted = new Map<string, Variant[]>();
  (context.orders ?? []).forEach((order, k) => {
    const host = listed.find((id) => order.segments.includes(id));
    const variant = host === undefined ? null : orderVariantOf(k, context);
    if (host !== undefined && variant) hosted.set(host, [...(hosted.get(host) ?? []), variant]);
  });
  const out: SegmentVariants[] = [];
  for (const segmentId of listed) {
    const passage = passageOf(segmentId);
    const orders = hosted.get(segmentId) ?? [];
    if (!passage && orders.length === 0) continue;
    const of = passage ? asPassage(passage) : null;
    const sites = (passage?.collation.sites ?? [])
      .filter(
        (site) =>
          shown.has(siteKey(passage!.segmentId, site.index)) &&
          standsIn(of!, site.index) === segmentId,
      )
      .sort((a, b) => textOrder(a) - textOrder(b) || a.baseTo - b.baseTo || a.index - b.index);
    const places = [
      ...sites.flatMap((site) => (passage ? (variantOf(passage, site.index, context) ?? []) : [])),
      ...orders,
    ];
    const own = (id: string | undefined) => (id ?? passage?.segmentId) === segmentId;
    const placed = new Set(places.flatMap((place) => place.notes.map((note) => note.id)));
    const notes = (passage?.notes ?? []).filter(
      (note) => own(note.segmentId) && !placed.has(note.id),
    );
    const unplaced = (passage?.unplaced ?? [])
      .filter((a) => own(a.segmentId))
      .map((a) => unplacedRow(a, context, passage?.cites ?? {}));
    if (places.length || notes.length || unplaced.length)
      out.push({
        segmentId,
        label:
          passage?.segments?.find((p) => p.segmentId === segmentId)?.label ??
          labelOfSegment(segmentId, context),
        passage: passage?.segmentId ?? null,
        places,
        unplaced,
        notes: notesWithWords(notes, context),
      });
  }
  return out;
}
