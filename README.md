# Content analysis

A small local qualitative content analysis tool for COMM 552. Milestone 1 provides text import, unitizing, a project data model, and analysis functions with Node tests. The interface is English, monochrome, and supports system, light, and dark themes.

## Open locally

1. Double-click `index.html` to open it directly from `file://` in Chrome or Safari. No installation, server, build step, or network connection is needed.
2. Choose a `.txt`, `.md`, or `.vtt` file, or paste text.
3. Choose a source type and unitizing mode, then select **Preview units**.
4. Try the invented files in `samples/`. Choose **Speaker turns** for `samples/writeup.md`, **Paragraphs** for `samples/fieldnote.txt`, and **WebVTT** for `samples/focus-group.vtt`.

The current interface previews one source at a time. Refreshing clears the preview. Coding, project file saving/loading, autosave, exports, and LLM integration belong to later milestones. No API keys belong in the browser.

## Data privacy

Only invented examples may be created, inspected, or committed by agents. Never read or commit real research data, including anything in `data/`. The import preview reads only the file selected by the user and runs locally. It makes no network requests and does not persist the source. Keep personal research files outside the repository; `.gitignore` is a safeguard, not a privacy boundary. There is intentionally no populated `data/` directory.

## Run checks

Use a modern Node.js release with the built-in test runner and Unicode regular expression support:

```sh
node --test
node --test tests/
npx --yes markdownlint-cli2 "**/*.md"
```

The application itself has no package dependencies. The Markdown check may download its CLI with `npx`.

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
- `generateId(items, prefix)` returns an unused sequential ID; `appendLog(project, action, detail)` appends a timestamped, copied detail object. IDs are unique within their collection. This milestone exposes no edit/delete helpers.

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
