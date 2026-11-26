# Blind LLM coder

This optional Python CLI independently codes units exported from the local content-analysis UI. Machine codings remain labeled `llm` and can be reviewed and removed in the UI. The browser never receives an API key.

## Setup

Use Python 3.10 or later. From the repository root:

```sh
cd llm_coder
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

The requirements pin `anthropic==2.14.0` and `tqdm==4.70.1`. Dry-run and the tests need only Python's standard library. A real run lazily imports the SDK; progress uses tqdm when available and a stderr counter otherwise.

## Export blind inputs

In the UI's **Export** tab, under **Blind coding inputs**, choose all units or the current filter, then select **Download units.jsonl** and **Download codebook.json**. Place both downloads in `llm_coder/` to use the commands below. Keep the original project file so unit and code IDs remain unchanged.

The CLI reads the entire units file before applying `--limit` or `--resume`. It refuses any object carrying `codes`, `codings`, or `coder`, including nested fields, and refuses fields outside the exported schema. Only the codebook, the current unit's speaker label, and that unit's text enter a request. Human coding files and project files are never loaded. This guarantees separation of structured human codings; check that text and codebook examples themselves do not contain annotations you want withheld.

Each unit line must contain exactly `unit_id`, `source_id`, `source_type`, `speaker`, `text`, and `word_count`. The codebook must contain `codebook_version`, `exported_at`, and `codes`, with the UI's code fields: `id`, `name`, `parent_id`, `kind`, `scale_max`, `definition`, `include`, `exclude`, and `example`.

Units contain participants' words. Hiroki should run this only on data he is allowed to send to the API under his IRB or course rules. Review codebook examples as well as units before sending them.

## Preview without an API key

Run from `llm_coder/`, substituting an available model ID:

```sh
python code_units.py units.jsonl codebook.json \
  --model YOUR_MODEL_ID --anonymize --dry-run
```

Dry-run prints exactly one full prompt as JSON on stdout: the cached system block and one user message for the first pending unit. It prints estimates on stderr. It never imports the SDK, reads a key, asks for confirmation, or writes outputs or a speaker map. The preview contains participant text, so treat it as sensitive.

## Run and estimate costs

Provide `ANTHROPIC_API_KEY` through your environment using your usual secure method. The CLI accepts no key argument, does not load `.env` files, and never writes the key to disk.

```sh
python code_units.py units.jsonl codebook.json \
  --model YOUR_MODEL_ID --temperature 0 --anonymize \
  --out codings_llm.jsonl
```

Before sending, the CLI prints the number of pending units and offline token estimates based on characters divided by four. It separates uncached unit input, the system/codebook prefix, a possible first cache write, and potential subsequent cached reads. Output is estimated at 512 tokens per unit with a configured ceiling of 4,096 per attempt. One retry can double requests. These are planning estimates, especially approximate for multilingual text, not exact token counts or a price quote. Use current model pricing for a dollar estimate. Cache minimum lengths, expiration, and model support can prevent cache hits. The CLI asks for confirmation unless `--yes` is supplied.

The full system instructions and codebook use a text block with `cache_control: {"type":"ephemeral"}`; each request's user message contains one unit. The implementation follows the official [Python SDK documentation](https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/python) and [Messages API cache-control schema](https://platform.claude.com/docs/en/api/python/messages/create). The SDK also offers [`messages.count_tokens`](https://platform.claude.com/docs/en/api/python/messages/count_tokens), which is a remote API endpoint. This CLI deliberately uses an offline estimate, so estimating never uploads data. No live API request was made during development.

## Anonymization

`--anonymize` assigns speaker names `P1`, `P2`, and so on in order of first appearance across the full input, before filtering pending units. It replaces complete, case-sensitive speaker names in the speaker field and as whole names in text. Overlapping names use the longest match, and replacement is simultaneous. It does not identify other names, locations, or identifying context and does not alter codebook examples. Review the dry-run accordingly.

A real anonymized run writes `speaker_map.local.json` beside `--out` with owner-only permissions. **This map is sensitive: it links real names to pseudonyms.** The `llm_coder/.gitignore` excludes `*.local.json`, JSONL outputs, and the downloaded `codebook.json`. Run inside this directory as shown. If you put the output elsewhere, ensure that directory also ignores the map and codebook; the root repository does not ignore every JSON file. Dry-run does not write the mapping. Evidence is checked against the anonymized text actually sent and stays anonymized in the output.

## Validation, failures, and resuming

Responses must be JSON arrays; a surrounding Markdown code fence is tolerated. Each applied code must exist, appear only once per unit, and include a non-empty evidence quote found in the sent unit after whitespace normalization. Nominal values must be `null`; ratings must be integers from 1 through `scale_max`. Invalid, truncated, or failed requests receive one retry with the validation error appended. SDK retries are disabled, bounding each unit to two request attempts. After a second failure, the CLI appends a record to `codings_llm.failures.jsonl` and continues. Failures include unit IDs and error summaries, not raw responses or API exception payloads.

Successful codings append one JSONL line per code with `coder: "llm"`, evidence, value, a UTC timestamp, and metadata containing model, temperature, prompt-template SHA-256, codebook version, and timestamp. An empty array produces one `code_id: null` marker with `value: null`, empty evidence, and `meta.reviewed: true`. That marker records review coverage for reliability calculations.

The template hash covers the system and user template texts before inserting the codebook or unit. Extra metadata hashes the code definitions and sent unit, and records the number of applied codes, allowing resume to reject changed inputs or partial unit records.

```sh
python code_units.py units.jsonl codebook.json \
  --model YOUR_MODEL_ID --anonymize --resume --limit 10 \
  --out codings_llm.jsonl
```

`--resume` skips unit IDs already completed in the output, including empty-list markers. Failed units remain pending. `--limit N` selects the first N pending units. Keep the same input order, codebook, model, temperature, anonymization option, and speaker map. A changed input or incomplete output is rejected; use a new output path for a fresh run. Without `--resume`, existing output is refused. Failure records append across runs, so an old failure can remain after a later successful retry. Files are never automatically deleted.

Exit status is 0 on success, no pending units, or declined confirmation; 1 when any unit failed; and 2 for input or setup errors. The CLI does not create missing output directories.

## Import machine codings

Open the original project in the UI, return to **Export**, and choose `codings_llm.jsonl` under **Import machine codings**. Select **Preview import**, inspect skipped lines and version warnings, then select **Commit valid machine records**. Save the project file afterward.

The import retains the `llm` label, evidence, provenance, and empty-review markers. It preserves human A codings and replaces only matching machine unit/code records. An empty-review marker does not clear older machine codes. Review or remove unwanted machine codes explicitly in the UI. Anonymized evidence can contain `P1` labels while the project's original text still uses speaker names; keep the sensitive map locally for your own review.

## Offline checks

From the repository root:

```sh
python3 -m unittest discover llm_coder
npx markdownlint-cli2 "llm_coder/README.md"
```

Tests use invented text and a fake SDK client, make no network requests, and require no key. Ignored test fixtures stay within `llm_coder/.test-tmp/` so they never touch research data or other workers' files.
