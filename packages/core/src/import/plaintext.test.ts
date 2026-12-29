import { describe, expect, it } from 'vitest';
import { sequentialIds } from '../ids.ts';
import { toText } from '../stream/text.ts';
import {
  detectNumbering,
  importPlainText,
  numberLines,
  proposeContinuing,
  startOfMargin,
} from './plaintext.ts';

const prose =
  '1 Ἐπειδὴ πάντες ἄνθρωποι τοῦ εἰδέναι ὀρέγονται φύσει.\n' +
  '2 σημεῖον δ᾽ ἡ τῶν αἰσθήσεων ἀγάπησις.\n' +
  '3 καὶ γὰρ χωρὶς τῆς χρείας ἀγαπῶνται.';

const verse = [
  'μῆνιν ἄειδε θεὰ Πηληϊάδεω Ἀχιλῆος',
  'οὐλομένην, ἣ μυρί᾽ Ἀχαιοῖς ἄλγε᾽ ἔθηκε,',
  'πολλὰς δ᾽ ἰφθίμους ψυχὰς Ἄϊδι προΐαψεν',
  'ἡρώων, αὐτοὺς δὲ ἑλώρια τεῦχε κύνεσσιν',
  'οἰωνοῖσί τε πᾶσι, Διὸς δ᾽ ἐτελείετο βουλή,',
  'ἐξ οὗ δὴ τὰ πρῶτα διαστήτην ἐρίσαντε',
  'Ἀτρεΐδης τε ἄναξ ἀνδρῶν καὶ δῖος Ἀχιλλεύς.',
  'τίς τ᾽ ἄρ σφωε θεῶν ἔριδι ξυνέηκε μάχεσθαι;',
  'Λητοῦς καὶ Διὸς υἱός: ὃ γὰρ βασιλῆι χολωθεὶς',
  'νοῦσον ἀνὰ στρατὸν ὄρσε κακήν, ὀλέκοντο δὲ λαοί,',
];

describe('detectNumbering', () => {
  it('finds numbers at the start of lines', () => {
    const [first] = detectNumbering(prose);
    expect(first).toMatchObject({ kind: 'line-start-number', matches: 3, sample: '1' });
  });

  it('finds bracketed numbers anywhere', () => {
    const text =
      '[1] Ἐπειδὴ πάντες ἄνθρωποι [2] σημεῖον δ᾽ ἡ τῶν αἰσθήσεων\n[3] καὶ γὰρ χωρὶς τῆς χρείας';
    const [first] = detectNumbering(text);
    expect(first).toMatchObject({ kind: 'bracketed', matches: 3, sample: '1' });
  });

  it('proposes numbering every line of unnumbered verse', () => {
    const patterns = detectNumbering(verse.slice(0, 4).join('\n'));
    expect(patterns.map((p) => p.kind)).toEqual(['every-line']);
    expect(patterns[0]).toMatchObject({ matches: 4, sample: verse[0] });
  });

  it('finds margin numbers on every fifth line, at the start or the end', () => {
    const text = verse.map((line, i) => ((i + 1) % 5 === 0 ? `${line} ${i + 1}` : line)).join('\n');
    const patterns = detectNumbering(text);
    expect(patterns.map((p) => p.kind)).toEqual(['margin-every-n', 'every-line']);
    expect(patterns[0]).toMatchObject({ matches: 2, sample: '5', interval: 5 });
  });

  it('reads Bekker and Stephanus labels', () => {
    expect(
      detectNumbering(
        '1094a1 Πᾶσα τέχνη καὶ πᾶσα μέθοδος\n1094a2 ὁμοίως δὲ πρᾶξις τε καὶ προαίρεσις',
      )[0],
    ).toMatchObject({
      kind: 'line-start-number',
      sample: '1094a1',
    });
    expect(detectNumbering('17a. Ἀκήκοα μὲν ἔγωγε\n17b. ὥστε καὶ αὐτός')[0]).toMatchObject({
      kind: 'line-start-number',
      sample: '17a',
    });
  });

  it('finds nothing in unnumbered prose with long lines', () => {
    const line =
      'Ἐπειδὴ πάντες ἄνθρωποι τοῦ εἰδέναι ὀρέγονται φύσει. σημεῖον δ᾽ ἡ τῶν αἰσθήσεων ἀγάπησις καὶ γὰρ χωρὶς τῆς χρείας ἀγαπῶνται δι᾽ αὑτάς.';
    expect(detectNumbering(`${line}\n${line}`)).toEqual([]);
    expect(detectNumbering('')).toEqual([]);
  });
});

describe('importPlainText', () => {
  it('strips line-start numbers and labels the first token after each', () => {
    const text = '1 Ἐπειδὴ πάντες ἄνθρωποι\nτοῦ εἰδέναι ὀρέγονται\n2 σημεῖον δὲ';
    const [pattern] = detectNumbering(text);
    const result = importPlainText(text, { lang: 'grc', pattern, ids: sequentialIds() });
    expect(toText(result.stream)).toBe('Ἐπειδὴ πάντες ἄνθρωποι\nτοῦ εἰδέναι ὀρέγονται\nσημεῖον δὲ');
    expect(result.segmentStarts).toEqual([
      { itemIndex: 0, label: '1' },
      { itemIndex: 8, label: '2' },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('strips bracketed numbers in the middle of a line', () => {
    const text = '[1] Ἐπειδὴ πάντες [2] σημεῖον δὲ\n[3] καὶ γάρ';
    const [pattern] = detectNumbering(text);
    const result = importPlainText(text, { lang: 'grc', pattern, ids: sequentialIds() });
    expect(toText(result.stream)).toBe('Ἐπειδὴ πάντες σημεῖον δὲ\nκαὶ γάρ');
    expect(result.segmentStarts).toEqual([
      { itemIndex: 0, label: '1' },
      { itemIndex: 2, label: '2' },
      { itemIndex: 5, label: '3' },
    ]);
  });

  it('numbers every line from a start label, skipping blank lines and keeping paragraph breaks', () => {
    const text = 'μῆνιν ἄειδε θεὰ\nοὐλομένην ἣ\n\nπολλὰς δ᾽';
    const [pattern] = detectNumbering(text);
    expect(pattern?.kind).toBe('every-line');
    const result = importPlainText(text, {
      lang: 'grc',
      pattern,
      ids: sequentialIds(),
      startLabel: '1.1',
      paragraphs: true,
    });
    expect(
      result.stream.items
        .filter((i) => i.kind === 'break')
        .map((b) => (b as { type: string }).type),
    ).toEqual(['line', 'paragraph']);
    expect(result.segmentStarts).toEqual([
      { itemIndex: 0, label: '1.1' },
      { itemIndex: 4, label: '1.2' },
      { itemIndex: 7, label: '1.3' },
    ]);
  });

  it('needs a start label to number every line', () => {
    const result = importPlainText('a\nb', {
      lang: 'grc',
      pattern: { kind: 'every-line', regex: '^.+$', matches: 2, sample: 'a' },
    });
    expect(result.segmentStarts).toEqual([]);
    expect(result.warnings).toEqual(['Numbering every line needs a start label.']);
  });

  it('counts the lines between margin numbers and checks the count', () => {
    const text = verse.map((line, i) => ((i + 1) % 5 === 0 ? `${line} ${i + 1}` : line)).join('\n');
    const [pattern] = detectNumbering(text);
    const result = importPlainText(text, {
      lang: 'grc',
      pattern,
      ids: sequentialIds(),
      startLabel: '1',
    });
    expect(toText(result.stream)).toBe(verse.join('\n'));
    expect(result.segmentStarts.map((s) => s.label)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
    ]);
    const firstTokens = result.stream.items
      .map((item, index) => ({ item, index }))
      .filter(
        ({ item, index }) =>
          item.kind === 'token' &&
          (index === 0 || result.stream.items[index - 1]!.kind === 'break'),
      )
      .map(({ index }) => index);
    expect(result.segmentStarts.map((s) => s.itemIndex)).toEqual(firstTokens);
    expect(result.warnings).toEqual([]);

    const wrong = importPlainText(text.replace(/ 10$/u, ' 11'), {
      lang: 'grc',
      pattern,
      startLabel: '1',
    });
    expect(wrong.warnings).toEqual([
      'Line 10 is numbered 11, but counting from the previous number gives 10.',
    ]);
    expect(wrong.segmentStarts[9]?.label).toBe('11');
  });

  it('leaves the lines before the first margin number unlabelled without a start label', () => {
    const text = verse.map((line, i) => ((i + 1) % 5 === 0 ? `${i + 1} ${line}` : line)).join('\n');
    const [pattern] = detectNumbering(text);
    expect(pattern?.kind).toBe('margin-every-n');
    const result = importPlainText(text, { lang: 'grc', pattern });
    expect(result.segmentStarts.map((s) => s.label)).toEqual(['5', '6', '7', '8', '9', '10']);
    expect(result.warnings).toEqual([
      '4 lines before the first number have no label; give a start label to count them.',
    ]);
  });

  it('uses the caller’s label sequence and stops when it ends', () => {
    const text = 'α β\nγ δ\nε ζ';
    const labels = ['3.1', '3.2'];
    const result = importPlainText(text, {
      lang: 'grc',
      pattern: { kind: 'every-line', regex: '^.+$', matches: 3, sample: 'α β' },
      startLabel: '3.1',
      nextLabel: (label) => labels[labels.indexOf(label) + 1] ?? null,
    });
    expect(result.segmentStarts.map((s) => s.label)).toEqual(['3.1', '3.2']);
    expect(result.warnings).toEqual(['No label follows 3.2; the remaining lines are unlabelled.']);
  });

  it('keeps the labels in step with hyphen joins', () => {
    const text = '1 ἄνδ-\nρα μοι\n2 ἔννεπε';
    const [pattern] = detectNumbering(text);
    const result = importPlainText(text, {
      lang: 'grc',
      pattern,
      ids: sequentialIds(),
      hyphenJoins: true,
    });
    expect(result.stream.items[0]).toMatchObject({ form: 'ἄνδ', joinNext: true });
    expect(result.segmentStarts).toEqual([
      { itemIndex: 0, label: '1' },
      { itemIndex: 5, label: '2' },
    ]);
  });

  it('warns about labels with no text after them and about repeated labels', () => {
    const pattern = detectNumbering('[1] a [2] b')[0];
    const dangling = importPlainText('Ἐπειδὴ πάντες [2]', { lang: 'grc', pattern });
    expect(dangling.segmentStarts).toEqual([]);
    expect(dangling.warnings).toEqual(['Label 2 has no text after it and was dropped.']);

    const empty = importPlainText('[1] [2] Ἐπειδὴ', { lang: 'grc', pattern });
    expect(empty.segmentStarts).toEqual([{ itemIndex: 0, label: '2' }]);
    expect(empty.warnings).toEqual(['Label 1 has no text before label 2 and was dropped.']);

    const repeated = importPlainText('[1] a [1] b', { lang: 'grc', pattern });
    expect(repeated.warnings).toEqual(['Label 1 appears more than once.']);
  });

  it('imports without a pattern as plain text', () => {
    const result = importPlainText('μῆνιν ἄειδε\nθεά', { lang: 'grc', ids: sequentialIds() });
    expect(toText(result.stream)).toBe('μῆνιν ἄειδε\nθεά');
    expect(result.segmentStarts).toEqual([]);
  });

  it('leaves the words without a language when none is given', () => {
    const result = importPlainText('μῆνιν ἄειδε\nθεά', { ids: sequentialIds() });
    expect(result.stream.items.filter((i) => i.kind === 'token')).toHaveLength(3);
    expect(result.stream.items.some((i) => 'lang' in i)).toBe(false);
  });

  it('reports an unusable regular expression', () => {
    const result = importPlainText('1 a', {
      lang: 'grc',
      pattern: { kind: 'line-start-number', regex: '(', matches: 1, sample: '1' },
    });
    expect(result.warnings[0]).toMatch(/not a valid regular expression/u);
    expect(toText(result.stream)).toBe('1 a');
  });
});

describe('numberLines', () => {
  it('gives every line that is not blank the next label', () => {
    expect(numberLines('α\n\n β \r\nγ', { startLabel: '61' })).toEqual([
      { line: 0, text: 'α', continues: false, label: '61' },
      { line: 2, text: 'β', continues: false, label: '62' },
      { line: 3, text: 'γ', continues: false, label: '63' },
    ]);
  });

  it('gives none without a first label, nor after the last there is', () => {
    expect(numberLines('α\nβ').map((l) => l.label)).toEqual([null, null]);
    expect(numberLines('α\nβ\nγ', { startLabel: 'y' }).map((l) => l.label)).toEqual([
      'y',
      'z',
      null,
    ]);
  });

  it('is what the import makes', () => {
    const text = verse.join('\n');
    const every = detectNumbering(text)[0];
    const made = importPlainText(text, { pattern: every, startLabel: '2.8' });
    expect(made.segmentStarts.map((x) => x.label)).toEqual(
      numberLines(text, { startLabel: '2.8' }).map((l) => l.label),
    );
  });
});

describe('startOfMargin', () => {
  const margin = (first: number) => {
    const text = verse.map((line, i) => ((i + 1) % 5 === 0 ? `${line} ${i + first}` : line));
    return { text: text.join('\n'), pattern: detectNumbering(text.join('\n'))[0]! };
  };

  it('counts back from the first number in the margin', () => {
    const { text, pattern } = margin(101);
    expect(pattern.kind).toBe('margin-every-n');
    expect(startOfMargin(text, pattern)).toBe('101');
  });

  it('has none where the count would begin before 1', () => {
    const { text, pattern } = margin(-2);
    expect(startOfMargin(text, pattern)).toBeNull();
  });
});

describe('a verse over several lines', () => {
  // Aristophanes, Lysistrata 21 to 27.
  const play = [
    'ἐφʼ ὅ τι ποθʼ ἡμᾶς τὰς γυναῖκας συγκαλεῖς;',
    'τί τὸ πρᾶγμα; πηλίκον τι;',
    'μέγα.',
    'μῶν καὶ παχύ;',
    'καὶ νὴ Δία παχύ.',
    'κᾆτα πῶς οὐχ ἥκομεν;',
    'οὐχ οὗτος ὁ τρόπος· ταχὺ γὰρ ἂν ξυνήλθομεν.',
    'ἀλλʼ ἔστιν ὑπʼ ἐμοῦ πρᾶγμʼ ἀνεζητημένον',
    'πολλαῖσί τʼ ἀγρυπνίαισιν ἐρριπτασμένον.',
  ];

  it('is proposed where short lines together have the length of a verse', () => {
    expect(proposeContinuing(play.join('\n'))).toEqual([2, 3, 5]);
    // The places are those of the text, blank lines among them.
    expect(proposeContinuing(play.join('\n\n'))).toEqual([4, 6, 10]);
  });

  it('is not proposed in verses that are all whole, nor in a text without letters', () => {
    expect(proposeContinuing(verse.join('\n'))).toEqual([]);
    expect(proposeContinuing('1\n2\n3')).toEqual([]);
    expect(proposeContinuing('')).toEqual([]);
  });

  it('is numbered once, and comes in as one line', () => {
    const text = play.join('\n');
    const pattern = detectNumbering(text)[0];
    const continuing = [2, 3, 5];
    expect(numberLines(text, { startLabel: '22', continuing }).map((l) => l.label)).toEqual([
      '22',
      '23',
      null,
      null,
      '24',
      null,
      '25',
      '26',
      '27',
    ]);
    const made = importPlainText(text, { pattern, startLabel: '22', continuing });
    expect(toText(made.stream).split('\n').slice(0, 3)).toEqual([
      play[0],
      `${play[1]} ${play[2]} ${play[3]}`,
      `${play[4]} ${play[5]}`,
    ]);
    expect(made.segmentStarts.map((s) => s.label)).toEqual(['22', '23', '24', '25', '26', '27']);
    const third = made.stream.items[made.segmentStarts[2]!.itemIndex];
    expect(third).toMatchObject({ form: 'καὶ' });
    expect(made.warnings).toEqual([]);
  });

  it('takes the blank lines and the hyphen between its parts away', () => {
    const pattern = detectNumbering('α β-\n\nγ\nδ')[0];
    const made = importPlainText('α β-\n\n  γ\n\nδ', {
      pattern,
      startLabel: '1',
      continuing: [0, 2],
      hyphenJoins: true,
      paragraphs: true,
    });
    expect(made.stream.items.map((i) => (i.kind === 'token' ? i.form : i.kind))).toEqual([
      'α',
      'βγ',
      'break',
      'δ',
    ]);
    expect(made.segmentStarts.map((s) => s.label)).toEqual(['1', '2']);
  });
});
