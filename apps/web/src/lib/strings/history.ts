/**
 * Every user-facing string of the history panel. Plain English,
 * no em dashes. Components import `historyStrings` from '$lib/strings/history'.
 */

export const historyStrings = {
  title: 'History',
  tabs: { moments: 'Moments', review: 'Review' },
  tabsLabel: 'History Views',

  loading: 'Loading the history',
  loadingText: 'Loading the text',
  loadingReview: 'Loading the changes to review',
  failed: 'The history could not be loaded.',
  failedText: 'The text could not be loaded.',
  failedReview: 'The changes could not be loaded.',
  retry: 'Try Again',
  offline: 'The server could not be reached.',

  nowVersion: (version: number) => `Now, version ${version}`,
  beginning: 'The beginning',
  beginningText: 'Nothing yet',
  version: (version: number) => `version ${version}`,
  versionShort: (version: number) => `v${version}`,
  unknownPerson: 'Someone',
  noChange: 'no change',
  noHistory: 'Nothing has been saved yet.',

  /** The timeline: a session row is a button that opens the text as it stood at the session's end. */
  openChangeset: (version: number) => `Open the Text at Version ${version}`,
  showChanges: (n: number) => (n === 1 ? 'Show the Change' : `Show the ${n} Changes`),
  hideChanges: 'Hide the Changes',
  namedMoment: 'Named moment',
  publishedMoment: 'Published',
  undo: 'Undo This Change',
  undone: (version: number) => `Change ${version} undone.`,
  nothingToUndo: 'Nothing was left to undo: later changes had already replaced it.',
  undoConflict: 'Later changes touched the same words:',
  undoAnyway: 'Undo Anyway',
  undoFailed: 'The change could not be undone.',

  /** The opened moment. */
  asOf: (version: number) => `As it stood at version ${version}`,
  backToPresent: 'Back to the Present',
  nameMoment: 'Name This Moment',
  momentName: 'Name',
  momentNamePlaceholder: 'For example "before the collation"',
  saveName: 'Save',
  named: (name: string) => `Moment named "${name}".`,
  nameFailed: 'The moment could not be named.',
  bringBack: 'Bring the Text Back as It Was',
  bringBackTitle: 'Bring the Text Back?',
  bringBackText: (version: number) =>
    `The whole text will be brought back to how it stood at version ${version}, as a new change of yours. Nothing in the history is lost; this can itself be undone.`,
  bringBackConfirm: 'Bring It Back',
  broughtBack: (version: number) => `The text was brought back as it stood at version ${version}.`,
  bringBackFailed: 'The text could not be brought back.',
  bringBackNothing: 'The text already stands as it did then.',
  changedMeanwhile: 'Someone saved a change meanwhile. The history has been reloaded; try again.',
  legend: 'Changes by',
  markAdded: 'added',
  markRemoved: 'removed',
  markChanged: 're-spelt',
  markMoved: 'moved',
  markMovedAway: 'moved away',
  was: (text: string) => `Was: ${text}`,
  wasRead: (text: string) => `Normalized form was: ${text}`,
  movedTitle: 'Moved here',
  removedBreak: 'line break removed',
  addedBreak: 'line break added',
  emptyText: 'The text was empty.',
  /** Titles of marked words: what happened, and who did it. */
  addedBy: (name: string) => `Added by ${name}`,
  removedBy: (name: string) => `Removed by ${name}`,
  changedBy: (name: string) => `Changed by ${name}`,
  movedBy: (name: string) => `Moved here by ${name}`,
  movedAwayBy: (name: string) => `Moved from here by ${name}`,
  fieldChanged: {
    marks: 'Features changed',
    segment: 'Segment start changed',
    joinNext: 'Word division changed',
    source: 'Source changed',
  } as Record<string, string>,
  unassigned: (now: boolean) => (now ? 'Unassigned' : 'Assigned to its segment again'),
  compareWith: 'Changes since',
  compareBeginning: 'The beginning',
  compareSession: (name: string, time: string) => `${name}, ${time}`,
  compareMoment: (name: string) => name,
  noChangesBetween: 'Nothing changed between these versions.',
  textLabel: (version: number) => `The text at version ${version}`,
  olderHidden: 'Older changes are not listed.',
  cancel: 'Cancel',
  changesOf: 'Changes in this session',

  /** Summaries: "3 words added, 1 changed". The first count of words names them. */
  words: {
    added: (n: number, noun = true) => `${n}${noun ? (n === 1 ? ' word' : ' words') : ''} added`,
    removed: (n: number, noun = true) =>
      `${n}${noun ? (n === 1 ? ' word' : ' words') : ''} removed`,
    changed: (n: number, noun = true) =>
      `${n}${noun ? (n === 1 ? ' word' : ' words') : ''} changed`,
    moved: (n: number, noun = true) => `${n}${noun ? (n === 1 ? ' word' : ' words') : ''} moved`,
    breaksAdded: (n: number) => (n === 1 ? '1 line break added' : `${n} line breaks added`),
    breaksRemoved: (n: number) => (n === 1 ? '1 line break removed' : `${n} line breaks removed`),
    breaksMoved: (n: number) => (n === 1 ? '1 line break moved' : `${n} line breaks moved`),
    objectsAdded: (n: number) => (n === 1 ? '1 object added' : `${n} objects added`),
    objectsRemoved: (n: number) => (n === 1 ? '1 object removed' : `${n} objects removed`),
    objectsChanged: (n: number) => (n === 1 ? '1 object changed' : `${n} objects changed`),
  },

  /** Review. */
  reviewFrom: 'Review from',
  reviewFromHint: 'Changes by others since this moment are listed.',
  reviewPoint: (version: number) => `Version ${version}`,
  reviewMoment: (name: string, version: number) => `${name} (version ${version})`,
  reviewTruncated: 'Only the latest changes are listed. Accept some to see the rest.',
  loginToReview: 'Log in to review the changes of others.',
  reviewCard: (name: string, version: number) => `Change ${version} by ${name}`,
  reviewUpToDate: 'Nothing left to review.',
  reviewNone: 'No one else has changed the text since then.',
  reviewLeft: (left: number, total: number) =>
    left === total
      ? total === 1
        ? '1 change to review'
        : `${total} changes to review`
      : `${left} of ${total} left to review`,
  reviewed: (n: number) => (n === 1 ? '1 reviewed' : `${n} reviewed`),
  showReviewed: 'Show',
  hideReviewed: 'Hide',
  accept: 'Accept',
  reject: 'Reject',
  later: 'Later',
  accepted: 'Accepted',
  rejected: (version: number) => `Change ${version} rejected and undone.`,
  rejectConflict:
    'Later changes touched the same words. Rejecting will undo what still can be undone.',
  rejectAnyway: 'Reject Anyway',
  reviewFailed: 'The review could not be saved.',
  before: 'Before',
  after: 'After',
  moreLines: (n: number) => (n === 1 ? 'and 1 more line' : `and ${n} more lines`),
  showInText: 'Show in the Text',
  startNextReview: 'Review from Now On',
  reviewPointMoved: (version: number) => `Reviewing from version ${version}.`,

  /** The development page that mounts the panel (routes/(app)/dev/history). */
  dev: {
    title: 'History Panel',
    intro:
      'The panel beside the current text of a sample document. Make a few changes, then open moments, undo, bring back and review.',
    document: 'Document',
    edition: (title: string) => `Edition: ${title}`,
    transcription: (siglum: string, name: string) => `Transcript ${siglum}: ${name}`,
    current: (version: number) => `Current text, version ${version}`,
    respell: 'Re-spell a Word',
    insert: 'Add a Word',
    remove: 'Remove a Word',
    added: 'νέον',
    failed: 'The change could not be saved.',
    readOnly: 'You may only view this document.',
  },

  /** Time spans. */
  today: 'Today',
  yesterday: 'Yesterday',
  to: 'to',
};

export type HistoryStrings = typeof historyStrings;
