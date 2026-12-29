/** Unassigned words in the editor: where the label of a line stands, what typing beside them does, and which words the command is for. */
import { describe, expect, it } from 'vitest';
import { ChangeSet, Text } from '@codemirror/state';
import {
  fromText,
  isToken,
  sequentialIds,
  type SegmentStart,
  type Stream,
  type Token,
} from '@varians/core';
import { buildDecorations, linesOf } from './decorations.ts';
import { lineLabel, tooltipRows } from './editor.ts';
import { buildModel, joinedAlike, reconcileModel, type Intent, type Model } from './model.ts';
import { render } from './bridge.ts';
import { wordBefore } from './selection.ts';

/** Words on lines: `°` before an unassigned one, `|6` before the first of segment 6. */
function textOf(text: string): Stream {
  const starts: (SegmentStart | undefined)[] = [];
  let start: SegmentStart | undefined;
  const plain = text
    .split(/(\s+)/u)
    .filter((part) => {
      if (part.startsWith('|')) {
        start = { segmentId: part.slice(1) };
        return false;
      }
      if (part.trim() !== '') {
        starts.push(start);
        start = undefined;
      }
      return true;
    })
    .join('');
  const stream = fromText(plain, { ids: sequentialIds() });
  stream.items.filter(isToken).forEach((token, k) => {
    if (token.form.startsWith('°')) token.unassigned = true;
    token.form = token.form.replace('°', '');
    if (starts[k]) token.segment = starts[k];
  });
  return stream;
}

const modelOf = (text: string): Model =>
  buildModel(textOf(text), {
    form: 'written',
    segmentLabels: { '5': '5', '6': '6', '7': '7' },
  });

/** What the text is after a change, in the notation it was made from. */
function edited(text: string, find: string, insert: string, intent?: Intent): string {
  const model = modelOf(text);
  const doc = model.ledger.text;
  const from = doc.indexOf(find.replace('^', '')) + Math.max(0, find.indexOf('^'));
  const to = find.includes('^') ? from : from + find.length;
  const changes = ChangeSet.of({ from, to, insert }, doc.length);
  const after = changes.apply(Text.of(doc.split('\n'))).toString();
  const next = reconcileModel(model, changes, after, intent, sequentialIds('n')).model;
  return next.view.stream.items
    .map((item) => {
      if (item.kind === 'break') return '/';
      const start = item.segment ? `|${item.segment.segmentId} ` : '';
      const outside = item.unassigned ? '°' : '';
      return `${start}${outside}${isToken(item) ? item.form : item.type}`;
    })
    .join(' ');
}

describe('the label of a line that begins with unassigned words', () => {
  const labels = (text: string) => {
    const model = modelOf(text);
    return linesOf(model).map((line) => lineLabel(model, line)?.label ?? null);
  };
  const inline = (text: string) => {
    const set = buildDecorations(modelOf(text), false);
    const out: string[] = [];
    set.between(0, 1e9, (_from, _to, deco) => {
      const widget = deco.spec.widget as { label?: string } | undefined;
      if (widget?.label !== undefined) out.push(widget.label);
    });
    return out;
  };

  it('is in the margin, wherever among them the segment begins, and not in the line', () => {
    for (const text of ['|5 a\n|6 °λυ χαιρε', '|5 a\n°λυ |6 χαιρε', '|5 a\n°κα |6 °λυ χαιρε']) {
      expect(labels(text)).toEqual(['5', '6']);
      expect(inline(text)).toEqual([]);
    }
  });

  it('is small in the line where the segment begins after words of another', () => {
    expect(inline('|5 a °λυ |6 χαιρε')).toEqual(['6']);
    expect(labels('|5 a °λυ |6 χαιρε')).toEqual(['5']);
  });

  it('stands at the line where the words of the segment begin, below a title that carries its beginning', () => {
    expect(labels('|5 a\n|6 °λυσιστρατη\nχαιρε')).toEqual(['5', null, '6']);
    expect(labels('|6 °αριστοφανους\n°λυσιστρατη\n°λυ χαιρε\nτι')).toEqual([null, null, '6', null]);
    expect(inline('|6 °λυσιστρατη\nχαιρε')).toEqual([]);
    expect(labels('|5 a |6 °λυσιστρατη\nχαιρε')).toEqual(['5', '6']);
    // Nothing of the segment follows: its number stays where it begins.
    expect(labels('|6 °λυσιστρατη\n|7 χαιρε')).toEqual(['6', '7']);
    expect(labels('|6 °λυσιστρατη\n°κα')).toEqual(['6', null]);
    // A page that goes on with the segment of the page before: beside its words, and not beside the title over them.
    const goesOn = (text: string) => linesOf(modelOf(text)).map((line) => line.goesOn);
    expect(goesOn('χαιρε\nτι')).toEqual([true, false]);
    expect(goesOn('°λυσιστρατη\n°λυ χαιρε\nτι')).toEqual([false, true, false]);
    expect(goesOn('°λυσιστρατη\n|6 χαιρε')).toEqual([false, false]);
    expect(goesOn('°λυσιστρατη\n°κα')).toEqual([true, false]);
    // Another begins before its words would.
    expect(labels('|5 °λυ\n|6 °κα\nχαιρε')).toEqual(['5', null, '6']);
  });
});

describe('typing beside an unassigned word', () => {
  it('makes a word of the segment, before it and after it', () => {
    expect(edited('|6 χαιρε °λυ τι', 'λυ^', ' ω')).toBe('|6 χαιρε °λυ ω τι');
    expect(edited('|6 χαιρε °λυ τι', '^λυ', 'ω ')).toBe('|6 χαιρε ω °λυ τι');
    expect(edited('|5 a\n|6 °λυ τι', '^λυ', 'ω ')).toBe('|5 a / |6 ω °λυ τι');
  });

  it('changes the word when it is typed in it, and leaves it unassigned', () => {
    expect(edited('|6 χαιρε °λυ τι', 'λυ^', 'σ')).toBe('|6 χαιρε °λυσ τι');
  });

  it('leaves no letters of the text out: run together with one of its words, it is one of them', () => {
    expect(edited('|6 °λυ τι', 'λυ τι', 'λυτι')).toBe('|6 λυτι');
    expect(edited('|6 χαιρε °λυ τι', ' λυ', 'λυ')).toBe('|6 χαιρελυ τι');
    expect(edited('°λυ °κα τι', 'λυ κα', 'λυκα')).toBe('°λυκα τι');
  });

  it('touches nothing else when it is deleted', () => {
    expect(edited('|5 a |6 χαιρε °κα τι', 'κα ', '')).toBe('|5 a |6 χαιρε τι');
    expect(edited('|5 a\n|6 °λυ χαιρε', 'λυ ', '')).toBe('|5 a / |6 χαιρε');
  });

  it('keeps both halves unassigned when a hyphen and a new line divide it', () => {
    expect(edited('|6 χαιρε °λυσις τι', 'λυ^σις', '\n', { join: 't2' })).toBe(
      '|6 χαιρε °λυ / °σις τι',
    );
    const joined = textOf('°λυ\nσις');
    expect(joinedAlike(joined, 't1', () => false)).toEqual([
      { t: 'set', id: 't1', fields: { unassigned: null } },
    ]);
  });
});

describe('the word Unassign is for', () => {
  const ledger = render(textOf('χαιρε λυ \nτι'), 'written');
  const at = (pos: number, l = ledger) => {
    const span = wordBefore(l, pos);
    return span ? l.text.slice(span.from, span.to) : null;
  };

  it('is the one before the caret, also after a space, else the one the caret is at', () => {
    expect(at(8)).toBe('λυ');
    expect(at(6)).toBe('χαιρε');
    expect(at(7)).toBe('λυ');
    expect(at(3)).toBe('χαιρε');
    expect(at(0)).toBe('χαιρε');
    // At the beginning of the next line, the word there and not the one above.
    expect(at(9)).toBe('τι');
    const spaced = { ...ledger, text: 'χαιρε λυ ' };
    expect(at(9, { ...spaced, spans: ledger.spans.slice(0, 2) })).toBe('λυ');
    expect(at(0, render({ items: [] }, 'written'))).toBeNull();
  });
});

describe('an unassigned word', () => {
  it('is drawn apart, and its tooltip says what it is', () => {
    const model = modelOf('|6 °λυ χαιρε');
    const classes: string[] = [];
    buildDecorations(model, false).between(0, 1e9, (_f, _t, deco) => {
      if (deco.spec.class) classes.push(deco.spec.class as string);
    });
    expect(classes).toEqual(['cm-token cm-unassigned', 'cm-token']);
    expect(tooltipRows(model, model.view.stream.items[0] as Token)[0]![0]).toMatch(/^unassigned/u);
  });
});
