# Changes to the Varians Data Format

## Version 2 (2026)

The format becomes a specification ([specification.md](specification.md)) with JSON Schemas at stable addresses, a TEI customization (ODD and RelaxNG), an example archive, and a versioning policy. The differences from version 1:

**Breaking**

- Authorship points at persons, not accounts: `history.ndjson`, `moments.json`, notes, collaborators, site reviews, site kinds and review positions name `personId`; `userId` and `userName` are gone from them. The new `persons.json` lists every person the files refer to, with their ORCID where known.
- Every JSON file is an object whose first member is `$schema`, the `$id` of its schema. The files that were arrays become objects with a named list: `conjectures.json` (`conjectures`), `reported-readings.json` (`readings`), `bibliography.json` (`items`), `citations.json` (`citations`), `pages.json` (`pages`), `zones.json` (`zones`), `memory.json` (`entries`), `moments.json` (`moments`).
- Changesets name their parent (`parentId`) and, for a merge, what they bring in (`merged`); `version` is the installation's local order and may be null for a changeset kept but not applied.
- The free-text `licence` of transcriptions and editions becomes `rightsNote`; `licence` is now an SPDX identifier fixed at publication.
- Edition `adoptions` are objects `{ conjectureId, at }`, not bare ids.

**Added**

- `alignment.json` and `reviews.json` in edition directories, `reviews.json` in transcription directories where someone has a review position.
- Creation times on every record; the maintainers of works and witnesses with their dates; who set a site kind and when; moments with their basis.
- `identifiers` on works and witnesses (typed: CTS URN, Diktyon, Trismegistos, Wikidata, VIAF, URL).
- `urn` in `segments.tsv`, and the CTS URN of each segment on the edition TEI's `<ab>`.
- `head` on transcriptions and editions.
- Rights per image (`rights`, `attribution`, `source` in `pages.json`), image defaults on witnesses, and `LICENSE.md` at the archive's root; images whose rights do not allow copying are not copied.
- `licence` in `work.json` for the records without one of their own.
- In TEI: `<listPrefixDef>` resolving `tok:`, `seg:`, `wit:`, `conj:` and `person:` to the installation's `/id/` addresses; every edition word as `<w>` with `corresp` or `source`; `<availability><licence>`; `<respStmt>` with ORCID.
- Packages: BagIt with RO-Crate 1.2 metadata.

**Changed, 29 December 2026**

- `abbreviation` on an entry of `memory.json`: the pair is an abbreviation and what it stands for, and not a spelling. Optional; a reader that does not know it proposes the pair as before. An entry whose `norm` is its `form` is new as well: the word reads as it is written, and the read form remembered before it is proposed no more (specification 4.9).
- The order of segments, where a witness has it otherwise than the edition, can be marked minor and reviewed like any other place of variation. Its `siteKey`, in an edition's `siteKinds` and in the `sites` of `reviews.json`, begins with `order:` and names the segments concerned (specification 4.10). A reader that does not know such a key finds no place under it, and leaves it.
- `unassigned` on a token of a transcription, and on an object of type `gap`: the word belongs to no segment although it stands within one, as the name of a speaker or a gloss does, and is no part of the text that is collated (specification 4.8). Optional, and absent from every archive written before; a reader that does not know it takes such a word for a word of the segment, as it was written until now.
- In a transcription's TEI unassigned words stand after `<milestone unit="unnumbered"/>`, and the milestone of the segment is written again before the word it goes on with. Text not yet assigned that follows a segment begins with `<milestone unit="unnumbered" type="unassigned"/>`: until now the TEI read as if the segment went on. In the transcript of a witness, `<speaker>` is read as unassigned words, where it was read as an object.
- In a transcription's TEI the correction of a word into another is one `<subst>` around both, `<subst><del hand="#m2"><w>…</w></del> <add hand="#m2"><w>…</w></add></subst>`, where each `<w>` held a `<subst>` of its own that did not say what belonged together. A reader takes both ways as before. The specification says how the tokens of a correction are told (4.8, `marks`); the marks are as they were.
- The parts of a divided word may each have a `norm`, and the word is then read as they are, run together (4.8). Where the first part alone has one it is the whole word's, as before. The TEI writes `<reg>` for each part of such a word, also where it is as the part is written. Transcripts whose diplomatic form was turned on under Settings… have been stored so before, and their divided words were read as the first part only.
- The specification says what `place` on a mark `add` is, where the words added stand, and its values, which are those of TEI P5 and EpiDoc (4.8, `marks`). It also gives the stage of a correction by its name in the files, `seq`, where it said `stage`. Nothing in the files changes.
- In an edition's TEI a conjecture whose record names no proposer has no `resp`, where it pointed at the edition's editors: who proposed it is not said.

**Changed, 15 December 2026**

- `lang` on a token is optional: a token without one has no stated language. In the TEI, a `<w>` whose word has no language in a document whose `<text>` has one carries `xml:lang="und"`, and a reader gives a word at which `und` is in force no language; a document none of whose words has a language declares none, as before. The schema of the stream no longer requires `lang`.
- An image's `rights` and `attribution` in `pages.json` are its own, null where it goes by its witness's; `imageRights` and `imageAttribution` in `witness.json` are the rights of the witness's images, which every image without a statement of its own is under, and no longer defaults copied onto new images. An uploaded image for which nothing is stated is under the archive's `licence` in `work.json`, and is copied into `images/`; a IIIF image for which nothing is stated is under no statement. An image does not change its rights by travelling: a reader that would give an imported image other rights than it has in the archive writes those onto it as its own (specification 10.3). The RO-Crate entry of an image not included names the rights it is under. Nothing in the schemas changes but their descriptions; an archive written before this date is read the same way.

**Changed, 13 November 2026**

- A transcription and an edition have versions, in `versions.json` and one directory `versions/<n>/` each with the files as they were written at the publication (section 4.12), and are public where they have a version that is not withdrawn. `visibility` and `publishedVersion` are no longer written, and a published moment carries no `number` or `basis`: the version has them. A reader ignores the old members and may take an old published moment as a version.

**Changed, 12 November 2026**

- Every token carries `lang`, the language of its word as a BCP 47 language tag; the parts of a divided word have the same. A work has no language and no spelling rules: `language` and `profile` are no longer written in `work.json`, nor `profile` in `transcription.json`, and a reader ignores them, except that a token without `lang` in an archive written on or before this date takes its `work.json`'s `language`. The mark kind `foreign` is no longer written: a stretch in another language is words whose `lang` differs, and a reader gives the token of a `foreign` mark the mark's language. In the TEI, `<text>` carries the language most of the words have, `<langUsage>` lists them all, and a `<w>` in another language carries its own `xml:lang`; reading, a word has the `xml:lang` in force at it, and a `<foreign>` inside a `<w>` gives the whole word its language.

**Added, November 2026**

- In the TEI: `<num>`, `<foreign>`, `<q>`, `<g>` for a sign that is not a letter, `<ex>` in the `<expan>` of a symbol, `<desc>` in a `<gap>`, and `<milestone unit="undefined" rend>` for a paragraphos, a rule or a coronis, as EpiDoc writes them. In the stream: the mark kinds `num`, `foreign` and `q`, `symbol` on an abbreviation, `cert` on a mark or object, `desc` on a gap, and mark objects named by `g`.
- A gap that touches the letters of a word is a point mark of that word.
- In an edition's `conventions`: `groups`, sigla that stand for several witnesses of the conspectus together (`[ { siglum, members, note } ]`), `rest`, the word the apparatus prints for the other witnesses (Varians offers `cett.` and `rell.`), and `all`, the word for all the witnesses (Varians offers `codd.`). Both are absent where the apparatus names every witness.

- A place of variation can be marked minor. An entry of an edition's `siteKinds` is `{ segmentId, siteKey, kind?, minor?, personId, setAt }`: `kind` (`textual` or `interpretative`) when the editor set one, `minor: true` when the place is minor, the two independent. The TEI writes a minor place as `<app type="textual" subtype="minor">` or `<app type="interpretative" subtype="minor">`; the ODD and `varians.rng` allow `app/@type` `textual` and `app/@subtype` `minor`. An archive written on 10 November 2026 may give `kind: "unreported"`, which a reader takes as `minor: true`. The `basis` of a published moment of an edition records the marks as they stood (`siteKinds`, with the same two words), so that a published version does not change when they do.

- A paragraph break of an edition's text may carry `lineation`, `verse` or `prose`: the kind of the paragraph it opens, which where absent is the kind the edition's `conventions.lineation` gives. The line breaks of a prose paragraph are kept and not shown. In the edition's TEI the second `<lb>` of a paragraph break is typed `verse` or `prose`, and the ODD allows `lb/@type` those two values.
- `joinNext` joins a word that a segment boundary divides as well as one that a line break divides, and in an edition a word divided by a line break is kept divided. Nothing in the files changes: the hyphen was never stored.

**Changed, November 2026**

Varians has no users but its maker yet, and the TEI of an edition is changed within version 2 to follow TEI more closely; the JSON files are as they were.

- An edition's text is one `<ab>` in which a segment begins with `<milestone unit="segment" n="…">`, as in a transcription, and no longer an `<ab n="…">` for each segment: a segment is an address and encloses nothing. The milestone has the `xml:id="seg-…"` and the `corresp` that the `<ab>` had. A word that a segment boundary divides is thereby one word in the TEI too.
- A segment start or a line break inside a word has `break="no"`, in a transcription and in an edition (an edition wrote a bare `<lb/>` there), and each `<w>` of a word in several tokens has `part` (`I`, `M`, `F`). The importer reads a segment start with `break="no"` as dividing a word.
- Every variant of an edition is one `<app>` where its words stand, with the breaks and segment starts between its words inside its `<lem>`. For a day a variant across segments was written in parts linked by `prev` and `next`; that is gone. Only the variant of a witness without whole segments may be in pieces so linked, where another variant lies across one of its ends, and it now stands around the variants inside those segments, which were lost from the file before.
- A variant at a point at the end of a segment stands before the break that ends the line, and a segment the edition does not print stands between the segments around it, its reading begun by its own milestone, which gives its label.
- The header has `<refsDecl><refState unit="segment"/></refsDecl>`, and in an edition `<variantEncoding method="parallel-segmentation" location="internal"/>`; the ODD and `varians.rng` have the three elements.
- The archive's `edition.tei.xml`, `edition.txt` and `edition.md` have the conjectures and the reported readings the archive holds, as the reader's downloads have those a reader sees; before, they had none.
- In an edition's TEI `resp` and `source` on a reading are pointers, as TEI defines them, where they held a name and a statement as text. The header's `<sourceDesc>` has a `<listBibl>` of the scholars who proposed the conjectures (`<bibl><author xml:id="resp-…">`) and of the sources stated for conjectures and reported readings (`<bibl xml:id="src-…">`); a conjecture points at its proposer by `resp`, and a conjecture or a report at its source by `source`, a conjecture in the archive at its record besides (`conj:<id>`). A reading reported for a witness names the witness in `wit`, and a witness known only by such a reading is listed in `<listWit>`. The ODD and `varians.rng` have `listBibl` and `author`.
- An edition's TEI has its bibliography: the works it cites, in its notes, of itself and in its conjectures and reported readings, as a second `<listBibl>` of `<biblStruct xml:id="bib-<item id>">`, TEI's structured entry, made from the entries of `bibliography.json`; and each citation a conjecture or a reported reading makes (`citations.json`) as one of its sources, a `<bibl>` with what is said before the work, a `<ref>` to it and the place as `<citedRange>`. The ODD and `varians.rng` have `biblStruct`, `analytic`, `monogr`, `imprint`, `series`, `edition`, `date`, `publisher`, `pubPlace`, `biblScope`, `citedRange`, `ref`, `ptr`, `surname` and `forename`.

**Removed, November 2026**

- A work has no `visibility`: every work is public. `work.json` no longer has the member, the schema no longer describes it, and section 11 no longer speaks of private works. An archive or package that has it (`public` or `private`) is still read, the member ignored and the work registered as public. A transcription, an edition, a conjecture and a reported reading keep their `visibility`, `draft` or `published`. The version stays 2: the member was optional, and a reader ignores what it does not know.
- A conjecture and a reported reading have no `visibility`: each is public from the moment it is entered. `conjectures.json` and `reported-readings.json` no longer have the member, and their schemas no longer describe it; `visibility` stays in the schemas of a transcription and an edition, where `draft` and `published` still mean what they meant. An archive or package that has the member on a conjecture or a reported reading (`draft` or `published`) is still read, the member ignored and the record registered as public. An archive or package written for a person who may not see the edition or the transcription a conjecture's `anchor` names gives `anchor` as null, so that a draft edition is named to nobody. The version stays 2: the member was optional, and a reader ignores what it does not know.
- A transcription has no `workIds`: it is of its witness, and its works are those to whose segments its text is assigned, which its stream says. `transcription.json` no longer has the member, and its schema no longer describes it. A transcription is in a work's archive when its text is assigned to a segment of the work or a conspectus of one of the work's editions names it, and no longer because its owner chose it for the work. An archive or package that has `workIds` is still read, the member ignored. The version stays 2: the member was optional, and a reader ignores what it does not know.
- An edition's `conventions` has no `latin`: the print apparatus and `edition.txt` always say what they say of a reading in English words (not in, added, deleted, conjectured, supplied, transposed), and the specification no longer lists the member. An archive or package that has it (`true` or `false`) is still read, the member ignored and not kept. The schema of `edition.json` describes `conventions` as an object without naming its members, so it is as it was. The version stays 2: the member was optional, and a reader ignores what it does not know.

**Clarified, November 2026**

- Reconciling two histories (5.3): a merge is also a conflict when it would carry a word into a segment that neither side gave it, which operations on disjoint ids can do. Nothing in the files changes.

## Version 1 (October 2026)

The first archive layout, described in the README of each archive.
