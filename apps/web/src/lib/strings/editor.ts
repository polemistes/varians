/** Strings of the edition editor and the transcription workbench. */
export const editor = {
  /** What a gap shows in the text of a transcript when it marks a stretch as not transcribed. */
  gapNotTranscribed: 'not transcribed',
  apparatus: 'Apparatus',
  printed: 'printed',
  adopt: 'Adopt',
  adopted: 'Adopted',
  keep: 'Keep the Text',
  kept: 'Reviewed',
  unreview: 'Review Again',
  textual: 'Textual',
  interpretative: 'Interpretative',
  kindTitle: (kind: 'textual' | 'interpretative', byEditor: boolean) =>
    (kind === 'textual'
      ? 'Textual: the witnesses have different letters here.'
      : 'Interpretative: the same letters, read otherwise (accents, breathings, punctuation, word division).') +
    (byEditor
      ? ' Set by an editor; click to go back to what the letters say.'
      : ` Click to call it ${kind === 'textual' ? 'interpretative' : 'textual'}.`),
  minor: 'Minor',
  minorTitle: 'Readers see a minor variant only when they ask for minor variants.',
  register: 'Conjecture…',
  /** The mark of a segment that witnesses have and the edition does not print: between two lines in verse, a point in the text in prose. */
  notPrinted: (label: string) => `${label}, not printed`,
  /** Witnesses without this segment: their transcripts begin after it or end before it, or have lost it. */
  absent: (sigla: string) => `No text here: ${sigla}`,
  noSites: 'The witnesses agree with the text here.',
  /** In the section of a segment whose words lie in a variant listed under the segment it begins in. */
  variantAt: (labels: string) => `See ${labels}`,
  saving: 'saving…',
  note: 'Note…',
  /** The window of a note: on a segment, or on some of its words. */
  noteTitle: (segment: string, words: string) =>
    words ? `Note on ${segment}, ${words}` : `Note on ${segment}`,
  noteSave: 'Add Note',
  noSegments: 'Nothing on screen yet.',
  drift: (form: string, siglum: string, now: string) =>
    now
      ? `${form}: taken from ${siglum}, which now reads ${now}`
      : `${form}: taken from ${siglum}, which no longer has it`,
  takeCurrent: (siglum: string) => `Take ${siglum}'s Reading`,
  takeAllCurrent: (siglum: string, n: number) => `Take ${siglum}'s ${n} Readings in This Segment`,
  toReview: (n: number) => (n === 1 ? '1 variant to review' : `${n} variants to review`),
  allReviewed: 'Every variant reviewed',
  /** Language…, in the workbench's Tools menu and the edition editor's Insert menu. */
  language: {
    item: 'Language…',
    title: 'Language',
    scopeSelection: (n: number) =>
      n === 1 ? 'For the selected word.' : `For the ${n} selected words.`,
    scopeText: 'For every word of the text (select words to act on fewer).',
    none: 'No Language',
    other: 'Other',
    code: 'Language Code',
    codeHint: 'A BCP 47 language tag, such as grc, la or hbo.',
    codeInvalid:
      'A BCP 47 language tag is letters, digits and hyphens, such as grc or grc-x-doric.',
    set: 'Set Language',
    cancel: 'Cancel',
  },
  conjecture: {
    title: 'Add New Conjecture',
    reading: 'Reading',
    readingHint: 'Leave empty for a deletion.',
    proposer: 'Proposed by',
    note: 'Note',
    kind: 'Kind',
    substitution: 'Substitution',
    deletion: 'Deletion',
    addition: 'Addition',
    lacuna: 'Lacuna',
    registerOnly: 'Save',
    registerAdopt: 'Save and Adopt',
    cancel: 'Cancel',
    extent: 'Extent',
  },
  dialogs: {
    cancel: 'Cancel',
    save: 'Save',
    saved: 'Saved',
    notSaved: 'Not saved.',
    sigla: {
      title: 'Witnesses and Sigla',
    },
    insert: {
      menu: 'Insert',
      title: 'Insert at the Caret',
      kind: 'Kind',
      text: 'Text',
      extent: 'Extent (optional)',
      lacunaHint: 'A lacuna proposed by a scholar is better registered as a conjecture.',
      insert: 'Insert',
      speaker: 'Speaker',
      head: 'Heading',
      stage: 'Stage Direction',
      margin: 'Marginal Note',
      /** The same two as items of the Insert menu. */
      stageMenu: 'Stage Direction',
      marginMenu: 'Marginal Note',
      lacuna: 'Lacuna',
      conjecture: 'Conjecture at the Caret…',
      marks: 'Edition marks',
    },
    /** The field that puts a speaker into the edition, or changes one. */
    speaker: {
      title: 'Speaker',
      persons: 'Persons',
      keepOpen: 'Keep open for the next',
      /** Before the selected word, which gives way to the speaker. */
      instead: 'In place of',
      /** Before a name as it was typed, which no person has yet. */
      fresh: 'New',
      everywhere: (n: number) => `Everywhere in the text (${n})`,
      remove: 'Remove',
    },
    paragraph: {
      menu: 'Paragraph',
      verse: 'Verse',
      prose: 'Prose',
      begin: 'New Paragraph',
    },
    copyText: {
      menu: 'Copy Text from Transcript…',
      title: 'Copy Text from Transcript',
      transcript: 'Transcript',
      from: 'From',
      to: 'To',
      copy: 'Copy Text',
      cancel: 'Cancel',
      counting: 'Counting…',
      /** How many segments a copy brings, and of them how many the edition has text for, which it replaces. */
      count: (n: number, replaced: number) => {
        const copied = n === 1 ? '1 segment will be copied' : `${n} segments will be copied`;
        if (replaced === 0) return `${copied}.`;
        const which =
          replaced < n ? `${replaced} of them` : n === 1 ? 'it' : n === 2 ? 'both' : `all ${n}`;
        return `${copied}; the edition’s text of ${which} will be replaced.`;
      },
      nothing: 'The transcript has no text of this work in this range.',
      empty: 'This edition has no text.',
      unknownLabel: (label: string) => `There is no segment ${label} in this work.`,
      notInConspectus: 'This transcript is not among the edition’s witnesses.',
      changed: 'The edition changed while the text was being copied; try again.',
      failed: 'The text could not be copied.',
      /** The message of the change in the edition's history. */
      message: (range: string, siglum: string) => `Text of ${range} copied from ${siglum}`,
    },
  },
  witness: {
    title: 'Witness',
    choose: 'Witness',
    text: 'Text',
    image: 'Image',
    written: 'Diplomatic',
    read: 'Normalized',
    form: 'Form Shown',
    noTranscription: 'This witness is not transcribed; only reported readings enter the apparatus.',
    noImage: 'No image for this page.',
    noImageOf: (label: string) => `${label} has no image`,
    unplaced: 'Not on a page',
    previousPage: 'Previous Page of the Witness',
    nextPage: 'Next Page of the Witness',
    loading: 'Loading…',
    pick: 'Adopt This Witness Here',
    unassigned: 'Unassigned: in no segment, and not compared',
  },
  /** The tab Variants: every variant of the edition, to be found and to be judged together. */
  variants: {
    title: 'Variants',
    search: 'Search the variants',
    show: 'Show',
    toReview: 'To Review',
    all: 'All',
    minor: 'Minor',
    kind: 'Kind',
    everyKind: 'Every Kind',
    witness: 'Witness',
    anyWitness: 'Any Witness',
    /** The box that ticks all that are listed, and what stands beside it. */
    tickAll: (n: number) => `Tick all ${n} listed`,
    listed: (n: number) => `${n} listed`,
    ticked: (n: number) => `${n} ticked`,
    failed: 'The variants could not be loaded.',
    /** Beside an entry that is reviewed. */
    reviewed: 'Reviewed',
    noneTicked: 'No variant is ticked',
    kept: (n: number) => (n === 1 ? 'Text kept at 1 variant' : `Text kept at ${n} variants`),
    markedMinor: (n: number) => (n === 1 ? '1 variant marked minor' : `${n} variants marked minor`),
    notMinor: (n: number) =>
      n === 1 ? '1 variant no longer minor' : `${n} variants no longer minor`,
    /** Said after what was done, of variants over more words than a judgement can name. */
    tooLong: (n: number) => `${n} too long to be judged`,
    /** Of the variants ticked nothing was left to change. */
    already: 'Judged so already',
    undo: 'Undo',
    undone: (n: number) => (n === 1 ? '1 variant as it was' : `${n} variants as they were`),
    /** After an undo, of variants that have been judged again since, here or by another editor. */
    left: (n: number) => (n === 1 ? '1 judged since, left alone' : `${n} judged since, left alone`),
    notJudged: 'Not saved: the variants are as they were',
    notUndone: 'Not undone: the variants are as they were judged',
  },
  workspace: {
    sidePane: 'Side Pane',
    witnesses: 'Witnesses',
    history: 'History',
    resizeSide: 'Resize the Side Pane',
    resizeBand: 'Resize the Apparatus',
    witnessList: 'Witnesses and Sigla…',
    colourBySource: 'Colour words by source',
    toReview: (left: number, all: number) => `${left} of ${all} variants to review`,
    counting: 'Counting variants…',
    nextUnreviewed: 'Next to Review',
    previousSite: 'Previous Variant',
    nextSite: 'Next Variant',
    keys: 'Alt+↑ ↓ variants · Alt+N next to review · Alt+1–9 adopt · Alt+K keep · Alt+M minor · Alt+C conjecture · Alt+I speaker · Alt+Shift+↑ ↓ move line',
    undoAdoption: (label: string) => `Undo Adoption at ${label}`,
    lineUp: 'Line ↑',
    lineDown: 'Line ↓',
    saved: 'Saved',
    savingText: 'Saving…',
    unsaved: (n: number) => `${n} unsaved`,
    saveError: (message: string) => `Not saved: ${message}`,
    conflict:
      'Someone else changed the edition; the changes that overlapped yours were kept and yours set aside.',
    agrees: 'This witness agrees with the edition here.',
    stillSaving: 'Still saving the last change; try again in a moment.',
    adoptFailed: 'That reading could not be adopted here; the text changed under it.',
    segmentTitle: 'Segment',
    segmentLabel: 'Label',
    segmentHint: (example: string) => `As the work numbers it, for example ${example}.`,
    segmentSet: 'Set',
    segmentRemove: 'Remove This Start',
    lacunaHere: 'Lacuna here',
    supplied: 'Supplied ⟨ ⟩',
    deleted: 'Deleted [ ]',
    crux: 'Crux †',
  },
  workbench: {
    written: 'Diplomatic',
    read: 'Normalized',
    facsimile: 'Facsimile',
    otherForm: 'Other form',
    page: 'Page',
    saved: 'Saved',
    saving: 'Saving…',
    unsaved: (n: number) => `${n} unsaved`,
    conflict: 'Someone else changed this text; your overlapping changes were set aside.',
    segmentPrompt: 'Segment label',
    segmentHint: (example: string) => `For example ${example}`,
    unassign: 'Unassigned from here',
    map: 'Map to Image',
    mapLine: 'Map Line',
    detectLines: 'Detect Lines',
    unmapped: (n: number) => (n === 1 ? '1 word unmapped' : `${n} words unmapped`),
    unchecked: (n: number) => (n === 1 ? '1 word to check' : `${n} words to check`),
    proposals: 'Normalized Forms Proposed',
    acceptAll: 'Accept All',
    import: 'Import…',
    history: 'History',
  },
} as const;

/** The window of a thing in the text that is no word: a note, a heading, a gap, a sign of the carrier. */
export const objectStrings = {
  kinds: {
    gap: 'Gap',
    figure: 'Figure',
    mark: 'Sign',
    note: 'Note',
    lacuna: 'Lacuna',
    paratext: 'Heading',
    space: 'Space',
  } as Record<string, string>,
  notTranscribed: 'Not Transcribed',
  /** What stands beside the words of the text, by its kind. */
  paratext: {
    speaker: 'Speaker',
    head: 'Heading',
    stage: 'Stage Direction',
    margin: 'Marginal Note',
  } as Record<string, string>,
  note: 'Note',
  text: 'Text',
  description: 'Description',
  extent: 'Extent (optional)',
  quantity: 'How many',
  unit: 'Of what',
  units: { character: 'Letters', line: 'Lines' },
  save: 'Save',
  remove: 'Remove',
  cancel: 'Cancel',
};
