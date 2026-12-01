# Content analysis

A small local qualitative content analysis tool for COMM 552. Milestone 3 provides source management, a two-level codebook, human and machine coding layers, memos, project files, local autosave, analysis tables, CSV downloads, and blind LLM JSONL exchange. The interface is English, monochrome, and supports system, light, and dark themes.

## Open locally

1. Double-click `index.html` to open it directly from `file://` in Chrome or Safari. No installation, server, build step, or network connection is needed.
2. Choose a `.txt`, `.md`, or `.vtt` file, or paste text.
3. Choose a source type and unitizing mode, then select **Import source**. Sources accumulate in one project.
4. Try the invented files in `samples/`. Choose **Speaker turns** for `samples/writeup.md`, **Paragraphs** for `samples/fieldnote.txt`, and **WebVTT** for `samples/focus-group.vtt`.

You can also select **Load demo** to add all three invented sources, embedded in `samples/demo.js` so the button works from `file://` without `fetch`. It adds sources to the current project and can be used more than once. The file picker works independently. The write-up includes an unlabeled introduction, so the complete demo has 23 units: 3 fieldnote paragraphs, 5 write-up units, and 15 VTT turns.

## Coding workspace

- **Sources:** import, list, rename, change type, and edit free text attributes. Attributes use one `key=value` pair per line. Deleting a source removes its units, codings, and unit memos after an in-page confirmation.
- **Code:** a codebook tree on the left, units in the middle, and memos on the right. On smaller screens these panes stack. Select a unit by its heading or text. A selected unit has an inset marker and shaded background.
- **Codesheet:** a unit-by-code table for A or llm, including built-ins.
- **Analysis:** frequencies, speaker/source-type matrices, co-occurrence, word frequency, KWIC, reliability, and disagreements.
- **Export:** seven CSV tables, blind coding inputs, and previewed machine-coding imports.

Create a code with **New code**, or select its name and choose **Edit code**. Codes have a name, parent, nominal/rating kind, rating maximum, a priori/emergent origin, definition, inclusion/exclusion criteria, and example. Only two levels are allowed. Move a code's children first before moving it under another code. Codes with existing codings cannot change kind or rating scale; remove those codings first.

Use **Apply** to assign a nominal code; **Remove** toggles it off. For rating codes, enter an integer from 1 to the scale maximum, then choose **Apply** or **Set rating**. Chips on each unit show its codes and rating values. The three built-in codes are always present. Their names, hierarchy, and nominal kind are protected; their descriptions can be edited.

Selecting a code also exposes **Delete code** and **Merge code**, with in-page confirmation. Deleting promotes its children to the top level. Merge requires matching kinds and rating scales, preserves coder layers, and keeps the target coding when the same unit/coder already has both codes. History retains removed duplicate records. Memos move to the target as separate entries. Children move under a top-level target, or to the top level if the target is already a child. Merging a parent into its child promotes that target first. Built-ins cannot be deleted or merged away.

Memos can target the project, selected code, or selected unit. Each target can have several memos. Add, edit, save, or delete each memo independently. Memo drafts survive selection changes during the session. All form drafts must be saved explicitly before closing or reloading; project downloads and autosave include saved changes only.

### Coder layers and filters

**A** is the human layer. **llm** is a read-only machine layer with only **Accept into A** and **Delete machine coding** actions on machine assignments. Both layers remain visible. Human chips are solid; machine chips are outlined, say **machine**, and show evidence when present, in both themes. Codebook and memo edits apply to the shared project regardless of active layer.

Accept copies the machine value, evidence, and metadata into A with `meta.accepted_from_llm: true` and `meta.llm_ts`, leaving the original machine record intact. It refuses to overwrite an existing A coding. Remove that human coding first if you intend to replace it. Deleting a machine coding preserves the human copy. Machine assignments are never automatically accepted. Import machine codings from JSONL in the Export tab, or load them in a valid project file. No API keys belong in the browser.

Filter units by source, code, speaker (including no speaker), and the coder associated with the code filter. **Any coder** matches either layer. The active layer and filter coder are independent. With no code filter, the coder filter has no effect. Filters apply together; zero matching units show an empty state. **Code source** opens the source and resets code/speaker filters.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `j` or `ArrowDown` | Select the next visible unit |
| `k` or `ArrowUp` | Select the previous visible unit |
| `ArrowLeft` / `ArrowRight` on a tab | Switch workspace tab |
| `Home` / `End` on a tab | Switch to first / last tab |

Unit shortcuts work in the Code tab and follow the active filters. They do not run in input, textarea, select, or editable text fields, while a confirmation is open, or with modifier keys. **Previous** and **Next** buttons provide the same unit navigation.

## Import a codebook

In **Export**, choose **Import codebook** next to **Download codebook.json**. Use only this tool's exported `codebook.json`; CSV, REFI-QDA, and project files are not codebook import formats. Review added, updated (including changed fields), unchanged, skipped, and warning entries, then choose **Apply codebook import** or **Cancel**. Applying autosaves and records one `codebook.import` history entry with counts and the source `codebook_version`.

Imports merge by trimmed, case-insensitive name under the same matched parent. Existing names and origins stay intact; descriptions, kind, and scale are updated. Kind and scale stay intact with a warning when codings exist. New codes receive fresh IDs and the imported origin, defaulting to `a_priori`. Existing codes are never deleted, and codings are untouched. Built-in names and any children of skipped codes are skipped. Parent references are remapped using source IDs, including children listed before parents.

The entire file is rejected for invalid structure, missing names, invalid kinds or rating scales (integer maximum of at least 2), duplicate IDs or sibling names, missing parents, cycles, or trees deeper than two levels. Ambiguous matches in the existing project also reject the import. If codes or codings change after preview, choose the file again before applying. `planCodebookImport(project, json)` and `applyCodebookImport(project, plan, optionalTimestamp)` are pure helpers; Apply returns a new project.

## Save and restore

- **Save project .json** downloads the full version 1 project using a Blob and a download link: sources, units, codebook, both coder layers, memos, and the complete log. Browser download settings determine where it goes.
- **Load project .json** validates the file first, then asks for an in-page confirmation before replacing the workspace. A valid file replaces the local autosave, including its history. It is never combined with the previous workspace. Invalid input shows an in-page error and keeps the current project.
- Saved edits autosave to `localStorage` inside `try/catch`. A visible **Autosaved locally** message confirms success. Refreshing restores a valid autosave when that browser makes it available. Quota or storage errors show a note and leave file saving available.
- Keep the `.json` file as the source of truth. Local storage can be browser-specific, especially for `file://`, and can disappear when browser data is cleared. Save a file regularly and load it when moving browsers or computers.
- Every source/unit/code/coding/memo creation, edit, and deletion through the core commands appends a timestamped log entry, including merge cascades and machine acceptance. File loading preserves the saved log without adding entries. Unit text editing/deletion helpers are available to later UI work; this milestone defines units on import.

Schema validation requires version 1, the six array collections, unique IDs, valid references, two-level hierarchy, the three protected built-ins, valid types and timestamps, correct word counts, and at most one coding per unit/code/coder. Ratings must be integers in range; nominal values must be `null`. Completed empty-review markers documented below are supported. Invalid files are rejected rather than silently repaired.

## Codesheet and analysis tables

**Codesheet** shows `unit_id`, source name, source type, speaker, word count, and one column per code. A nominal cell is 0 or 1. A rating cell is its assigned integer or blank when absent. Choose **A · human** or **llm · machine** independently of the active Code tab layer.

Codesheet, Analysis, and Export share a report-unit selection: **All units** or **Current Code tab filter**. The latter uses the combined source/code/coder/speaker filters in Code. The context line reports the selected unit and word totals. Changing the filter and reopening a report refreshes it. The codesheet coder selection is also shared with its CSV export. Codebook exports always use the entire codebook.

| Analysis table | Interpretation |
| --- | --- |
| Frequencies | One row per code and coder: units coded, total units/words, share of units, and rate per 1,000 words |
| Code × speaker | Codes as rows, speakers as columns, with a separate no-speaker group; choose counts or rates |
| Code × source type | Codes as rows, source types as columns; choose counts or rates |
| Co-occurrence | Unordered, distinct code pairs in the same unit for the chosen coder, including zero-count pairs, shares, and rates |
| Word frequency | Case-insensitive token counts after removing the saved stopwords |
| Keyword in context | Exact single-token search with up to five words on each side, within its unit |
| Reliability | Per non-built-in code: jointly reviewed `n`, `p_o`, `p_e`, and Cohen's kappa; displays `undefined` where applicable |
| Disagreements | Unit text, A and llm code sets, and machine evidence, restricted to jointly reviewed units |

Frequencies always show both coders. Matrices and co-occurrence have their own coder selector. Descriptive tables include built-ins and treat rating assignments as presence. Matrix rates use words in the corresponding speaker/source-type group. Reliability and disagreements exclude built-ins and compare presence/absence, so different rating values alone are not disagreements. Selecting a unit in Disagreements or KWIC opens it in Code and clears the Code filters so it is visible.

Edit the stopword textarea and choose **Save stopwords**. Words are separated by whitespace, normalized like word-frequency tokens, and deduplicated. The array is saved in `project.settings.stopwords`, survives project-file/local-autosave round trips, and changes are logged as `settings.stopwords.edit`. An empty list disables stopword removal. Until saved, edits are form drafts. The keyword query and report controls are session controls and do not enter the project file.

## CSV downloads

The Export tab downloads each table with a Blob and an `a[download]` link. CSV uses a UTF-8 BOM, comma delimiters, CRLF row endings, and RFC 4180 escaping: fields containing commas, quotes, or line breaks are quoted, and embedded quotes are doubled. Values retain their full numeric precision; on-screen decimals are rounded to six places. Empty denominators produce zero rates and shares. Undefined reliability statistics are the literal text `undefined` in CSV as well as the UI.

| File | Contents |
| --- | --- |
| `codebook.csv` | All codes, including built-ins, origins, and definitions/inclusion/exclusion/examples |
| `codesheet.csv` | Selected units and chosen coder; code headers contain both ID and name |
| `frequencies.csv` | Selected units, both coders, counts, shares, and rates |
| `matrix.csv` | Both speaker and source-type dimensions in long format, both coders, group denominators, counts, shares, and rates |
| `cooccurrence.csv` | Both coders, distinct code-ID pairs, denominators, counts, shares, and rates |
| `reliability.csv` | Non-built-in codes, overlap size, 2×2 counts, agreement, kappa, and undefined reason |
| `disagreements.csv` | Unit text, code-ID arrays, and machine evidence; arrays are JSON inside CSV cells |

## LLM exchange contract

See the [LLM coder CLI guide](llm_coder/README.md) for the separate local coding tool. No API keys or network requests belong in this browser app.

### Export blind coding inputs

**Download units.jsonl** has its own **All units / Current Code tab filter** selection. UTF-8 JSONL contains one object per line and a final newline; an empty selection produces an empty file. Each object has exactly these fields, with no coding or memos:

```json
{"unit_id":"u1","source_id":"s1","source_type":"fieldnote","speaker":null,"text":"An invented visitor reads the shelf sign.","word_count":8}
```

`source_type` is `fieldnote`, `writeup`, or `focus_group`; `speaker` is a string or `null`. Word count uses whitespace tokens. The text and metadata are the selected project's values.

**Download codebook.json** always exports all non-built-in codes:

```json
{
  "codebook_version": "<12 lowercase hex characters>",
  "exported_at": "2026-11-26T00:00:00.000Z",
  "codes": [
    {
      "id": "c4",
      "name": "Shared learning",
      "parent_id": null,
      "kind": "nominal",
      "scale_max": 5,
      "definition": "An invented participant describes learning with another person.",
      "include": "Explicit descriptions of learning together.",
      "exclude": "Working alone without learning.",
      "example": "We read the label together."
    }
  ]
}
```

The codebook version is the first 12 hex characters of SHA-256 over the canonical JSON of `codes` only. Canonicalization sorts object keys recursively in ascending order, keeps array order as exported (project code order), emits compact JSON with no separator whitespace, retains Unicode characters, and hashes UTF-8 bytes. `exported_at`, built-ins, origin, and all codings are outside the hash. With this fixed schema, Python's equivalent is `json.dumps(codes, sort_keys=True, ensure_ascii=False, separators=(",", ":"))`. The app uses a synchronous pure-JavaScript SHA-256 implementation, including on `file://`, without relying on `crypto.subtle`.

### Preview and import machine codings

Choose a `.jsonl` file or paste its contents, then select **Preview import**. Each nonblank line must be a JSON object with the following fields:

```json
{"unit_id":"u1","code_id":"c4","coder":"llm","value":null,"evidence":"reads the shelf sign","meta":{"model":"your-model","codebook_version":"your-export-version"},"ts":"2026-11-26T00:00:00.000Z"}
```

- `unit_id` and a non-null `code_id` must exist in the current project. `coder` must be exactly `llm`; A records are rejected.
- Nominal `value` must be `null`; a rating `value` must be an integer from 1 to that code's `scale_max`.
- `evidence` must be a string, `meta` an object, and `ts` a parseable timestamp. Metadata is preserved, including model, temperature, prompt-template hash, and codebook version when supplied. Evidence is shown as text; exact-quote verification belongs to the CLI.
- A completed empty review uses `code_id: null`, `value: null`, and `meta.reviewed: true`. It establishes review coverage without assigning a code.
- Blank lines are ignored. Malformed JSON and invalid records are skipped with their line numbers and reasons. For a repeated unit/code key, the first valid line wins and later duplicates are skipped.
- Preview lists added/replaced/skipped counts, the action for each valid line, reasons for every skipped line, and warnings when a supplied `meta.codebook_version` differs from the current codebook. A mismatch warns but does not block valid records.

Nothing changes until **Commit valid machine records**. Commit adds new llm unit/code records and replaces matching llm records. It preserves every A record and all machine records not mentioned in the import. **An empty-review marker does not erase old machine codes**; a warning identifies this conflict, and unwanted machine codes can be removed explicitly in Code. Cancel the preview to leave the project unchanged. Editing the pasted input cancels its preview. If codes, units, or codings change after preview, commit refuses the stale preview and asks for another preview. Project replacement also clears the preview.

Each committed coding creation/replacement enters history with its record and previous value when applicable. A final `llm.import` entry records added/replaced/skipped counts, imported model names and codebook versions, the current codebook version, and warnings. Machine records remain labeled and reversible through the existing Code tab actions.

## Data privacy

Only invented examples may be created, inspected, or committed by agents. Never read or commit real research data, including anything in `data/`. The application reads only files selected by the user and runs locally. It makes no network requests. Saved project content is persisted in browser local storage and in project files you download; memo and editor drafts are not persisted. Keep personal research files outside the repository; `.gitignore` is a safeguard, not a privacy boundary. There is intentionally no populated `data/` directory.

## Run checks

Use a modern Node.js release with the built-in test runner and Unicode regular expression support:

```sh
node --test
node --test tests/
npx --yes markdownlint-cli2 "**/*.md"
```

The application itself has no package dependencies. The Markdown check may download its CLI with `npx`. The test suite includes DOM-stub controller smoke checks, which do not verify rendering, downloads on disk, or browser-specific storage behavior. Actual Chrome and Safari `file://` checks remain for CoS before final acceptance.

## Core API

`core.js` uses classic scripts, exposes `window.QCA` in a browser, and exports the same API through `module.exports` in Node. It has no DOM dependencies and uses no ES modules. Parsing and statistics do not change their inputs. Project creation and mutation helpers deliberately change the project and append timestamped log entries.

```js
const QCA = require('./core.js');
const project = QCA.newProject();
QCA.addSource(project, {
  name: 'Invented observation',
  type: 'fieldnote',
  mode: 'paragraphs',
  attrs: { setting: 'library' },
  text: 'Someone reads the seed shelf sign.\n\nA visitor chooses basil.'
});
console.log(QCA.frequencies(project));
```

### Import and project helpers

- `unitizeParagraphs(text)` splits on blank lines and trims each unit.
- `unitizeSpeakers(text)` recognizes `Name:` and `**Name:**` at the start of a line. Continuation lines stay with the turn. Unlabeled introductory text becomes a unit with `speaker: null`; empty turns are omitted.
- `parseVtt(text)` returns `{start, end, speaker, text}` cues, with times in seconds. It drops the WebVTT header, cue identifiers, timestamps, NOTE/STYLE/REGION blocks, and markup. It recognizes Zoom speaker labels and WebVTT voice tags. Malformed cue blocks are skipped.
- `unitizeVtt(text)` merges consecutive cues with the same named speaker. Unlabeled cues stay separate because their speaker identity is unknown.
- All import modes normalize BOM and CRLF. Unitizer output is `{speaker, text, word_count}`.
- `wordCount(text)` counts nonempty whitespace-delimited tokens, retaining punctuation as part of each token.
- `newProject()` returns the version 1 project schema with three built-in codes and creation log entries.
- `addSource(project, {name, type, attrs, text, mode})` creates a source and its units, logs each creation, and returns the source. Types are `fieldnote`, `writeup`, and `focus_group`; modes are `paragraphs`, `speakers`, and `vtt`. The default mode is paragraphs, except focus groups default to VTT. Unit indexes start at zero within each source.
- `generateId(items, prefix)` returns an unused sequential ID; `appendLog(project, action, detail)` appends a timestamped, copied detail object. IDs are unique within their collection.
- `updateSource(project, id, {name, type, attrs})`, `deleteSource(project, id)`, `updateUnit(project, id, {text, speaker})`, and `deleteUnit(project, id)` log edits and cascading deletions. Editing source metadata does not re-unitize it. Unit edits recalculate word counts; indexes remain stable when units are deleted.
- `saveCode(project, changes, optionalId)`, `deleteCode(project, id)`, and `mergeCodes(project, sourceId, targetId)` implement codebook rules and log affected records. New code IDs and built-in status are generated internally.
- `setCoding(project, unitId, codeId, value)` creates/updates A only; `deleteCoding(project, unitId, codeId, coder)` deletes only that layer. `acceptLLMCoding(project, unitId, codeId)` explicitly copies an llm coding into A with provenance.
- `saveMemo(project, targetType, targetId, text, optionalId)` and `deleteMemo(project, id)` log memo changes. Project targets use `null`; code/unit targets use their IDs.
- `filterUnits(project, {source_id, speaker, code_id, coder})` filters without mutation. Omit `coder` to match any layer; it only applies when `code_id` is given.
- `validateProject(project)` returns `{valid, errors}` without mutation. `serializeProject(project)` validates then returns JSON; `parseProject(text)` parses and validates a replacement object. Invalid serialization or parsing throws a readable error. Extra metadata is retained through JSON round-trips.

### Analysis and exchange helpers

- `codesheet(project, coder)` returns metadata plus a `values` array aligned with `project.codes`, including built-ins.
- `csv(rows)` serializes arrays of cells to BOM-prefixed CSV; `exportCSVs(project, coder)` returns the seven named CSV strings.
- `exportUnitsJSONL(project, filters)` uses the same filters as `filterUnits`; `exportCodebook(project, optionalTimestamp)` returns the versioned blind codebook object.
- `canonicalJSON(value)` and `sha256(text)` supply the portable codebook hash.
- `previewLLMImport(project, text)` returns valid entries, counts, skipped line reasons, warnings, and a project signature without mutation. `applyLLMImport(project, preview)` checks staleness, revalidates the original text, applies only machine records, and logs the import.
- `setStopwords(project, words)` saves a normalized array in settings and logs changes.

### Statistics and denominators

Statistical functions accept a project and optional `{source_id, speaker}` filters. Coder-separated functions also accept `{coders: ['A', 'llm']}`. Built-in codes appear in descriptive statistics but are excluded from reliability and disagreements. Nominal and rating code presence use the existence of a coding, regardless of its value.

| Function | Result |
| --- | --- |
| `frequencies(project, options)` | One row per code and coder, including codes with zero assignments |
| `matrix(project, 'speaker', options)` | Frequencies within each speaker group, including `null` for unlabeled units |
| `matrix(project, 'source_type', options)` | Frequencies within each source type |
| `cooccurrence(project, options)` | One row per unordered distinct code pair and coder, including zero counts |
| `wordFrequency(project, options)` | Case-insensitive token counts, sorted by count then word; replace the default stopwords with `options.stopwords`, including `[]` |
| `kwic(project, query, options)` | Exact, case-insensitive single-token matches with up to five whitespace tokens before and after, within the same unit |
| `reliability(project, options)` | One row per non-built-in code, with a 2×2 table, overlap size `n`, `p_o`, `p_e`, `kappa`, status, and reason |
| `disagreements(project, options)` | Overlapping units with different non-built-in code sets, including unit text, coder code IDs, and LLM evidence |

Each descriptive row has `units_coded`, `total_units`, `total_words`, `share`, and `rate_per_1000_words`. Count each unit once per code/coder, including when duplicate codings exist. Share is coded units divided by all selected units; rate is coded units divided by all words in selected units, multiplied by 1,000. Matrix denominators are local to the group. A zero denominator returns zero. Co-occurrence uses the same denominators and never combines coder layers. No diagonal code pairs are returned.

Word frequency and KWIC lowercase tokens and strip leading/trailing punctuation using Unicode letter/number boundaries. Internal punctuation is retained; KWIC returns the original token spelling and punctuation. The default stopwords are exported as `DEFAULT_STOPWORDS`.

### Reliability eligibility and empty reviews

A unit is eligible only when **A and llm have each coded or explicitly reviewed it**. A coding with a recognized code ID, including a built-in code, establishes review coverage. To represent a completed review with no codes, add a marker using the existing coding schema:

```json
{"unit_id":"u1","code_id":null,"coder":"llm","value":null,"evidence":"","meta":{"reviewed":true},"ts":"2026-11-26T00:00:00.000Z"}
```

The same marker is supported for A to represent an empty human review symmetrically. Markers establish eligibility only; they are never counted as code presence. Missing review coverage is not interpreted as code absence. Stale/unrecognized code IDs do not establish coverage. Disagreements use this same eligible set and compare presence/absence, not rating values.

For each code, the table fields are `both`, `a_only`, `llm_only`, and `neither`. Agreement is `(both + neither) / n`; expected agreement is the sum of the two products of marginal proportions. Cohen's kappa is `(p_o - p_e) / (1 - p_e)`. When `p_e === 1`, kappa is `null`, status is `undefined`, and reason is `p_e_equals_1`. With no eligible units, all three statistics are `null`, status is `undefined`, and reason is `no_overlap`.

## Hosting later

Future hosting under `hirokiodd.com`, for example `qca.hirokiodd.com`, is not configured in this milestone. The project brief notes that GitHub Pages from a private repository needs a paid plan and identifies Cloudflare Pages as an alternative because the domain is on Cloudflare. Recheck provider requirements when implementing hosting. No remote repository, deployment, or publishing is part of this milestone.
