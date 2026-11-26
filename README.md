# Content analysis

A small local qualitative content analysis tool for COMM 552. Milestone 2 provides source management, a two-level codebook, human and machine coding layers, memos, project files, and local autosave. Analysis functions are available in the core API; their tables arrive in Milestone 3. The interface is English, monochrome, and supports system, light, and dark themes.

## Open locally

1. Double-click `index.html` to open it directly from `file://` in Chrome or Safari. No installation, server, build step, or network connection is needed.
2. Choose a `.txt`, `.md`, or `.vtt` file, or paste text.
3. Choose a source type and unitizing mode, then select **Import source**. Sources accumulate in one project.
4. Try the invented files in `samples/`. Choose **Speaker turns** for `samples/writeup.md`, **Paragraphs** for `samples/fieldnote.txt`, and **WebVTT** for `samples/focus-group.vtt`.

You can also select **Load demo** to add all three invented sources, embedded in `samples/demo.js` so the button works from `file://` without `fetch`. It adds sources to the current project and can be used more than once. The file picker works independently. The write-up includes an unlabeled introduction, so the complete demo has 23 units: 3 fieldnote paragraphs, 5 write-up units, and 15 VTT turns.

## Coding workspace

- **Sources:** import, list, rename, change type, and edit free text attributes. Attributes use one `key=value` pair per line. Deleting a source removes its units, codings, and unit memos after an in-page confirmation.
- **Code:** a codebook tree on the left, units in the middle, and memos on the right. On smaller screens these panes stack. Select a unit by its heading or text. A selected unit has an inset marker and shaded background.
- **Codesheet**, **Analysis**, and **Export:** placeholders for Milestone 3. Use the header's project save/load controls now.

Create a code with **New code**, or select its name and choose **Edit code**. Codes have a name, parent, nominal/rating kind, rating maximum, a priori/emergent origin, definition, inclusion/exclusion criteria, and example. Only two levels are allowed. Move a code's children first before moving it under another code. Codes with existing codings cannot change kind or rating scale; remove those codings first.

Use **Apply** to assign a nominal code; **Remove** toggles it off. For rating codes, enter an integer from 1 to the scale maximum, then choose **Apply** or **Set rating**. Chips on each unit show its codes and rating values. The three built-in codes are always present. Their names, hierarchy, and nominal kind are protected; their descriptions can be edited.

Selecting a code also exposes **Delete code** and **Merge code**, with in-page confirmation. Deleting promotes its children to the top level. Merge requires matching kinds and rating scales, preserves coder layers, and keeps the target coding when the same unit/coder already has both codes. History retains removed duplicate records. Memos move to the target as separate entries. Children move under a top-level target, or to the top level if the target is already a child. Merging a parent into its child promotes that target first. Built-ins cannot be deleted or merged away.

Memos can target the project, selected code, or selected unit. Each target can have several memos. Add, edit, save, or delete each memo independently. Memo drafts survive selection changes during the session. All form drafts must be saved explicitly before closing or reloading; project downloads and autosave include saved changes only.

### Coder layers and filters

**A** is the human layer. **llm** is a read-only machine layer with only **Accept into A** and **Delete machine coding** actions on machine assignments. Both layers remain visible. Human chips are solid; machine chips are outlined, say **machine**, and show evidence when present, in both themes. Codebook and memo edits apply to the shared project regardless of active layer.

Accept copies the machine value, evidence, and metadata into A with `meta.accepted_from_llm: true` and `meta.llm_ts`, leaving the original machine record intact. It refuses to overwrite an existing A coding. Remove that human coding first if you intend to replace it. Deleting a machine coding preserves the human copy. Machine assignments are never automatically accepted. This milestone can inspect machine codings loaded in a valid project file; JSONL import and the LLM CLI arrive later. No API keys belong in the browser.

Filter units by source, code, speaker (including no speaker), and the coder associated with the code filter. **Any coder** matches either layer. The active layer and filter coder are independent. With no code filter, the coder filter has no effect. Filters apply together; zero matching units show an empty state. **Code source** opens the source and resets code/speaker filters.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `j` or `ArrowDown` | Select the next visible unit |
| `k` or `ArrowUp` | Select the previous visible unit |
| `ArrowLeft` / `ArrowRight` on a tab | Switch workspace tab |
| `Home` / `End` on a tab | Switch to first / last tab |

Unit shortcuts work in the Code tab and follow the active filters. They do not run in input, textarea, select, or editable text fields, while a confirmation is open, or with modifier keys. **Previous** and **Next** buttons provide the same unit navigation.

## Save and restore

- **Save project .json** downloads the full version 1 project using a Blob and a download link: sources, units, codebook, both coder layers, memos, and the complete log. Browser download settings determine where it goes.
- **Load project .json** validates the file first, then asks for an in-page confirmation before replacing the workspace. A valid file replaces the local autosave, including its history. It is never combined with the previous workspace. Invalid input shows an in-page error and keeps the current project.
- Saved edits autosave to `localStorage` inside `try/catch`. A visible **Autosaved locally** message confirms success. Refreshing restores a valid autosave when that browser makes it available. Quota or storage errors show a note and leave file saving available.
- Keep the `.json` file as the source of truth. Local storage can be browser-specific, especially for `file://`, and can disappear when browser data is cleared. Save a file regularly and load it when moving browsers or computers.
- Every source/unit/code/coding/memo creation, edit, and deletion through the core commands appends a timestamped log entry, including merge cascades and machine acceptance. File loading preserves the saved log without adding entries. Unit text editing/deletion helpers are available to later UI work; this milestone defines units on import.

Schema validation requires version 1, the six array collections, unique IDs, valid references, two-level hierarchy, the three protected built-ins, valid types and timestamps, correct word counts, and at most one coding per unit/code/coder. Ratings must be integers in range; nominal values must be `null`. Completed empty-review markers documented below are supported. Invalid files are rejected rather than silently repaired.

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
