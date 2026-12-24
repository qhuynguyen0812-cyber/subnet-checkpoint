"""Offline regressions for the public walkthrough and sample handoff."""
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import unittest
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"


class Library(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.ids = set()
        self.positions = []
        self.transcript = []
        self.reading = False
        self.feed((DOCS / "library.html").read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if "id" in fields:
            self.ids.add(fields["id"])
        for key in ("href", "poster", "src"):
            if key in fields:
                self.links.append(fields[key])
        if "data-start" in fields:
            self.positions.append(float(fields["data-start"]))
        if tag == "details" and fields.get("class") == "transcript":
            self.reading = True

    def handle_endtag(self, tag):
        if tag == "details":
            self.reading = False

    def handle_data(self, data):
        if self.reading:
            self.transcript.append(data)


class TestLibrary(unittest.TestCase):
    def test_walkthrough_target(self):
        self.assertIn("walkthrough", Library().ids)
        for file in (ROOT / "README.md", DOCS / "workbench.html"):
            text = file.read_text(encoding="utf-8")
            self.assertIn("library.html#walkthrough", text)
            self.assertNotIn("/#walkthrough", text)

    def test_local_resources(self):
        page = Library()
        for ref in page.links:
            with self.subTest(ref=ref):
                url = urlsplit(ref)
                if url.scheme or url.netloc:
                    continue
                if url.path:
                    self.assertTrue((DOCS / url.path).is_file())
                elif url.fragment:
                    self.assertIn(url.fragment, page.ids)
        for ext in ("mp4", "webm"):
            self.assertIn("subnet-checkpoint." + ext, page.links)
        self.assertIn("handoff-original.json", page.links)

    def test_transcript_and_chapters_match_captions(self):
        page = Library()
        cues = (DOCS / "walkthrough.vtt").read_text(encoding="utf-8-sig").strip().split("\n\n")[1:]
        transcript = " ".join(" ".join(page.transcript).split())
        starts = set()
        self.assertTrue(cues)
        for cue in cues:
            timing, *words = cue.splitlines()
            h, m, s = timing.split(" --> ")[0].split(":")
            starts.add(3600 * int(h) + 60 * int(m) + float(s))
            self.assertIn(" ".join(words), transcript)
        self.assertGreater(len(page.positions), 1)
        self.assertEqual(page.positions, sorted(set(page.positions)))
        self.assertEqual(page.positions[0], 0)
        self.assertTrue(set(page.positions[1:]).issubset(starts))

    def test_recheck_is_bound_to_the_distributed_sample(self):
        log = json.loads((DOCS / "handoff-recheck.json").read_bytes())
        self.assertEqual(log["case"], sha256((DOCS / "handoff-original.json").read_bytes()).hexdigest())
        result = log["result"]
        self.assertEqual(log["rc"], 0)
        self.assertEqual(result["heights"], [9781143, 9781144])
        self.assertEqual(result["matching_heights"], [9781144])
        self.assertTrue(result["fresh_parent_link"])
        self.assertTrue(result["fresh_pair_agrees"])
        self.assertTrue(result["simulated"])
        self.assertFalse(result["recordings_authenticated"])
        self.assertFalse(result["report_origin_verified"])


if __name__ == "__main__":
    unittest.main()
