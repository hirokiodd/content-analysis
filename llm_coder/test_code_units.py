"""Offline contract tests. All participant names and text here are invented."""

import builtins
import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

try:
    from llm_coder import code_units as coder
except ImportError:
    import code_units as coder


UNIT = {"unit_id": "u1", "source_id": "s1", "source_type": "focus_group",
        "speaker": "Avery", "text": "Avery shared a quiet reading room.", "word_count": 7}
BOOK = {"codebook_version": "v1", "exported_at": "2026-11-26T00:00:00Z", "codes": [
    {"id": "c1", "name": "Shared space", "parent_id": None, "kind": "nominal",
     "scale_max": None, "definition": "Explicitly shared space", "include": "A shared room",
     "exclude": "Private space", "example": "We shared the room."},
    {"id": "c2", "name": "Quietness", "parent_id": "c1", "kind": "rating",
     "scale_max": 3, "definition": "Stated quietness, 1 low to 3 high", "include": "Explicit quietness",
     "exclude": "No stated quietness", "example": "A quiet room: 3"}]}
VALID = [{"code_id": "c1", "value": None, "evidence": "shared a quiet reading room"}]


class FakeClient:
    def __init__(self, *responses):
        self.responses = iter(responses)
        self.calls = []
        self.messages = self

    def create(self, **kwargs):
        self.calls.append(copy.deepcopy(kwargs))
        result = next(self.responses)
        if isinstance(result, Exception):
            raise result
        if isinstance(result, SimpleNamespace):
            return result
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=result)], stop_reason="end_turn")


class CoderTests(unittest.TestCase):
    def setUp(self):
        # Keep all test-created files within this worker's directory. They are ignored.
        root = Path(__file__).resolve().parent / ".test-tmp"
        root.mkdir(exist_ok=True)
        self.folder = Path(tempfile.mkdtemp(dir=root))
        self.units = self.folder / "units.jsonl"
        self.book = self.folder / "codebook.json"
        self.out = self.folder / "codings_llm.jsonl"
        self.failures = self.out.with_suffix(".failures.jsonl")
        self.write_units([UNIT])
        self.book.write_text(json.dumps(BOOK), encoding="utf-8")
        self.codes = {code["id"]: code for code in BOOK["codes"]}

    def write_units(self, units):
        self.units.write_text("".join(json.dumps(unit) + "\n" for unit in units), encoding="utf-8")

    def args(self, *extra):
        return [str(self.units), str(self.book), "--out", str(self.out), "--model", "test-model", *extra]

    def run_main(self, *extra):
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch("sys.stdout", stdout), patch("sys.stderr", stderr):
            status = coder.main(self.args(*extra))
        return status, stdout.getvalue(), stderr.getvalue()

    def run_fake(self, client, units=None):
        return coder.run_units(client, units or [UNIT], BOOK, self.out, self.failures, "test-model", 0)

    def test_blind_fields_refused_even_on_later_lines(self):
        for key in ("codes", "codings", "coder", "CoDeR"):
            with self.subTest(key=key):
                unit = dict(UNIT, unit_id="u2", **{key: []})
                self.write_units([UNIT, unit])
                with self.assertRaisesRegex(coder.InputError, "coding fields forbidden"):
                    coder.load_units(self.units)
                with patch.object(coder, "create_client") as create:
                    self.assertEqual(self.run_main("--dry-run", "--limit", "1")[0], 2)
                    create.assert_not_called()

    def test_nested_coding_fields_refused(self):
        self.write_units([dict(UNIT, metadata={"coder": "A"})])
        with self.assertRaisesRegex(coder.InputError, "coding fields forbidden"):
            coder.load_units(self.units)

    def test_unknown_fields_and_duplicate_ids_refused(self):
        for units in ([dict(UNIT, memo="human interpretation")], [UNIT, UNIT]):
            self.write_units(units)
            with self.assertRaises(coder.InputError):
                coder.load_units(self.units)

    def test_codebook_validation(self):
        for update in ({"kind": "other"}, {"kind": "rating", "scale_max": True},
                       {"scale_max": {"codings": []}},
                       {"parent_id": "missing"}, {"definition": {"coder": "A"}}):
            book = copy.deepcopy(BOOK)
            book["codes"][0].update(update)
            self.book.write_text(json.dumps(book), encoding="utf-8")
            with self.assertRaises(coder.InputError):
                coder.load_codebook(self.book)

    def test_anonymization_order_whole_words_and_no_mutation(self):
        units = [dict(UNIT, text="Avery saw Averyton and Bea. Bea's room."),
                 dict(UNIT, unit_id="u2", speaker="Bea", text="Bea thanked Avery."),
                 dict(UNIT, unit_id="u3", speaker=None, text="Avery left.")]
        result, mapping = coder.anonymize_units(units)
        self.assertEqual(mapping, {"Avery": "P1", "Bea": "P2"})
        self.assertEqual(result[0]["text"], "P1 saw Averyton and P2. P2's room.")
        self.assertEqual(result[1]["speaker"], "P2")
        self.assertEqual(result[2]["text"], "P1 left.")
        self.assertEqual(units[0]["speaker"], "Avery")

    def test_anonymization_escapes_names_and_overlapping_names(self):
        units = [dict(UNIT, speaker="A. Lee", text="A. Lee met Lee and P1."),
                 dict(UNIT, unit_id="u2", speaker="Lee"), dict(UNIT, unit_id="u3", speaker="P1")]
        result, _ = coder.anonymize_units(units)
        self.assertEqual(result[0]["text"], "P1 met P2 and P3.")

    def test_parse_json_and_fenced_json(self):
        for text in (json.dumps(VALID), "```json\n" + json.dumps(VALID) + "\n```", "```\n[]\n```"):
            with self.subTest(text=text):
                result = coder.parse_response(text, self.codes, UNIT["text"])
                self.assertEqual(result, VALID if "code_id" in text else [])

    def test_bad_json_unknown_duplicate_and_extra_fields_rejected(self):
        for value in ("not json", "{}", '[{"code_id":[]}]',
                      json.dumps([dict(VALID[0], code_id="missing")]),
                      json.dumps(VALID + VALID), json.dumps([dict(VALID[0], coder="A")])):
            with self.subTest(value=value), self.assertRaises(coder.ValidationError):
                coder.parse_response(value, self.codes, UNIT["text"])

    def test_evidence_normalizes_only_whitespace(self):
        value = [dict(VALID[0], evidence="shared a\nquiet\treading room")]
        self.assertEqual(coder.parse_response(json.dumps(value), self.codes, UNIT["text"]), value)
        for evidence in ("", " \n", "Shared a quiet", "Avery's room", "reading ... room"):
            with self.subTest(evidence=evidence), self.assertRaises(coder.ValidationError):
                coder.parse_response(json.dumps([dict(VALID[0], evidence=evidence)]), self.codes, UNIT["text"])

    def test_evidence_checks_sent_anonymized_text(self):
        units, _ = coder.anonymize_units([UNIT])
        for evidence, valid in (("P1 shared", True), ("Avery shared", False)):
            client = FakeClient(json.dumps([dict(VALID[0], evidence=evidence)]), "[]")
            result, errors = coder.code_unit(client, BOOK, units[0], "test-model", 0)
            self.assertEqual(len(errors), 0 if valid else 1)
            if valid:
                self.assertEqual(result[0]["evidence"], evidence)

    def test_rating_range_integers_and_nominal_null(self):
        for value in (1, 3):
            item = dict(VALID[0], code_id="c2", value=value)
            coder.parse_response(json.dumps([item]), self.codes, UNIT["text"])
        for value in (0, 4, True, 1.5, "2", None):
            with self.subTest(value=value), self.assertRaises(coder.ValidationError):
                coder.parse_response(json.dumps([dict(VALID[0], code_id="c2", value=value)]), self.codes, UNIT["text"])
        with self.assertRaises(coder.ValidationError):
            coder.parse_response(json.dumps([dict(VALID[0], value=1)]), self.codes, UNIT["text"])

    def test_retry_error_appended_and_cached_system_unchanged(self):
        client = FakeClient("invalid", json.dumps(VALID))
        self.assertEqual(self.run_fake(client), (1, 0))
        self.assertEqual(len(client.calls), 2)
        first, second = client.calls
        self.assertEqual(first["system"], second["system"])
        self.assertEqual(first["system"][0]["cache_control"], {"type": "ephemeral"})
        self.assertIn("response must be a JSON array", second["messages"][0]["content"])
        self.assertEqual(first["temperature"], 0)
        self.assertIn('"definition"', first["system"][0]["text"])

    def test_retry_once_then_record_failure_and_continue(self):
        client = FakeClient("invalid", "invalid", "[]")
        self.assertEqual(self.run_fake(client, [UNIT, dict(UNIT, unit_id="u2")]), (1, 1))
        self.assertEqual(len(client.calls), 3)
        failure = json.loads(self.failures.read_text())
        self.assertEqual(failure["unit_id"], "u1")
        self.assertEqual(failure["attempts"], 2)
        self.assertEqual(len(failure["errors"]), 2)
        self.assertEqual(json.loads(self.out.read_text())["unit_id"], "u2")

    def test_api_error_logs_no_payload(self):
        client = FakeClient(RuntimeError("sensitive-request-text"), RuntimeError("sensitive-request-text"))
        self.assertEqual(self.run_fake(client), (0, 1))
        self.assertNotIn("sensitive-request-text", self.failures.read_text())

    def test_truncated_response_retried(self):
        response = SimpleNamespace(content=[SimpleNamespace(type="text", text="[]")], stop_reason="max_tokens")
        client = FakeClient(response, "[]")
        self.assertEqual(self.run_fake(client), (1, 0))
        self.assertEqual(len(client.calls), 2)

    def test_empty_list_marker_and_output_schema(self):
        self.run_fake(FakeClient("[]"))
        row = json.loads(self.out.read_text())
        self.assertEqual(set(row), {"unit_id", "code_id", "coder", "value", "evidence", "meta", "ts"})
        self.assertIsNone(row["code_id"])
        self.assertIsNone(row["value"])
        self.assertEqual(row["evidence"], "")
        self.assertIs(row["meta"]["reviewed"], True)
        self.assertEqual(row["coder"], "llm")
        self.assertEqual(row["meta"]["ts"], row["ts"])

    def test_applied_output_and_template_hash(self):
        self.run_fake(FakeClient(json.dumps(VALID + [dict(VALID[0], code_id="c2", value=3)])))
        rows = [json.loads(line) for line in self.out.read_text().splitlines()]
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["meta"]["codebook_version"], "v1")
        self.assertEqual(rows[0]["meta"]["prompt_template_sha256"],
                         hashlib.sha256(coder.PROMPT_TEMPLATE.encode()).hexdigest())
        self.assertEqual(rows[1]["value"], 3)
        self.assertNotIn("reviewed", rows[0]["meta"])

    def test_resume_skips_completed_units_before_limit(self):
        self.run_fake(FakeClient("[]"))
        self.write_units([UNIT, dict(UNIT, unit_id="u2"), dict(UNIT, unit_id="u3")])
        client = FakeClient("[]")
        with patch.dict("os.environ", {"ANTHROPIC_API_KEY": "invented-test-placeholder"}), patch.object(coder, "create_client", return_value=client):
            status, _, stderr = self.run_main("--resume", "--limit", "1", "--yes")
        self.assertEqual(status, 0, stderr)
        self.assertEqual(len(client.calls), 1)
        self.assertEqual([json.loads(line)["unit_id"] for line in self.out.read_text().splitlines()], ["u1", "u2"])

    def test_resume_refuses_changed_provenance_or_partial_unit(self):
        rows = coder.output_rows(UNIT, VALID + [dict(VALID[0], code_id="c2", value=2)], BOOK, "test-model", 0)
        self.out.write_text(json.dumps(rows[0]) + "\n")
        with self.assertRaisesRegex(coder.InputError, "incomplete"):
            coder.resumed_ids(self.out, BOOK, "test-model", 0, [UNIT])
        self.out.write_text("".join(json.dumps(row) + "\n" for row in rows))
        with self.assertRaisesRegex(coder.InputError, "differs"):
            coder.resumed_ids(self.out, BOOK, "other-model", 0, [UNIT])
        with self.assertRaisesRegex(coder.InputError, "differs"):
            coder.resumed_ids(self.out, BOOK, "test-model", 0, [dict(UNIT, text="A different invented sentence.")])

    def test_dry_run_exactly_one_prompt_no_sdk_key_or_writes(self):
        self.write_units([UNIT, dict(UNIT, unit_id="u2", speaker="Bea", text="Second invented text.")])
        original_import = builtins.__import__

        def no_sdk(name, *args, **kwargs):
            if name == "anthropic":
                raise AssertionError("dry-run imported SDK")
            return original_import(name, *args, **kwargs)

        with patch.dict("os.environ", {}, clear=True), patch("builtins.__import__", side_effect=no_sdk), patch("builtins.input", side_effect=AssertionError("dry-run asked for confirmation")):
            status, stdout, stderr = self.run_main("--dry-run", "--anonymize")
        self.assertEqual(status, 0, stderr)
        prompt = json.loads(stdout)
        self.assertEqual(len(prompt["messages"]), 1)
        self.assertIn("P1 shared", prompt["messages"][0]["content"])
        self.assertNotIn("Second invented text", stdout)
        self.assertIn("Units to code: 2", stderr)
        self.assertFalse(self.out.exists())
        self.assertFalse((self.folder / "speaker_map.local.json").exists())

    def test_missing_key_clear_error(self):
        with patch.dict("os.environ", {}, clear=True), patch.object(coder, "create_client") as create:
            status, _, stderr = self.run_main("--yes")
        self.assertEqual(status, 2)
        self.assertIn("ANTHROPIC_API_KEY is missing", stderr)
        create.assert_not_called()

    def test_anonymized_live_path_writes_map_and_sent_evidence(self):
        client = FakeClient(json.dumps([dict(VALID[0], evidence="P1 shared")]))
        with patch.dict("os.environ", {"ANTHROPIC_API_KEY": "invented-test-placeholder"}), patch.object(coder, "create_client", return_value=client):
            status, _, stderr = self.run_main("--yes", "--anonymize")
        self.assertEqual(status, 0, stderr)
        map_path = self.folder / "speaker_map.local.json"
        self.assertEqual(json.loads(map_path.read_text()), {"Avery": "P1"})
        self.assertEqual(map_path.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("Avery", client.calls[0]["messages"][0]["content"])
        self.assertEqual(json.loads(self.out.read_text())["evidence"], "P1 shared")

    def test_confirmation_decline_has_no_writes_or_requests(self):
        with patch.dict("os.environ", {"ANTHROPIC_API_KEY": "invented-test-placeholder"}), patch("builtins.input", return_value="n"), patch.object(coder, "create_client") as create:
            self.assertEqual(self.run_main("--anonymize")[0], 0)
        create.assert_not_called()
        self.assertFalse(self.out.exists())
        self.assertFalse((self.folder / "speaker_map.local.json").exists())

    def test_existing_output_and_path_collisions_refused(self):
        self.out.write_text("existing\n")
        self.assertEqual(self.run_main("--yes")[0], 2)
        self.assertEqual(self.out.read_text(), "existing\n")
        self.assertEqual(self.run_main("--out", str(self.units), "--dry-run")[0], 2)

    def test_invalid_flags_and_empty_dry_run(self):
        for flags in (("--limit", "0"), ("--temperature", "nan"), ("--temperature", "1.5")):
            self.assertEqual(self.run_main("--dry-run", *flags)[0], 2)
        self.write_units([])
        self.assertEqual(self.run_main("--dry-run")[0], 2)

    def test_stderr_progress_fallback(self):
        original_import = builtins.__import__

        def no_tqdm(name, *args, **kwargs):
            if name == "tqdm":
                raise ImportError("optional dependency unavailable")
            return original_import(name, *args, **kwargs)

        stderr = io.StringIO()
        with patch("builtins.__import__", side_effect=no_tqdm), patch("sys.stderr", stderr):
            self.assertEqual(list(coder.progress_units([UNIT])), [UNIT])
        self.assertIn("Coding 1/1", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
