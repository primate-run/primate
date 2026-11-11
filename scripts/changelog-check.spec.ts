import changelog_check from "./changelog-check.ts";
import test from "@rcompat/test";

const candidate = {
  changelog: "# Changelog\n\n## 0.44.0 (2026-11-01)\n\n- Earlier change\n",
  manifestVersion: "0.45.0",
  name: "primate",
  version: "0.45.0",
};

test.case("selected documented package needs notes for its exact version",
  assert => {
    assert(changelog_check.verify(candidate)).equals([
      "primate: CHANGELOG.md needs a ## 0.45.0 (YYYY-MM-DD) entry "
        + "before publication",
    ]);
    assert(changelog_check.verify({
      ...candidate,
      changelog: candidate.changelog
        + "\n## 0.45.0 (2026-11-11)\n\n- Fixed route handling.\n",
    })).equals([]);
    assert(changelog_check.verify({
      ...candidate,
      changelog: "## 0.45.0 (unreleased)\n\n- Work in progress\n",
    })).equals(["primate: 0.45.0 needs a valid release date, "
      + "not unreleased"]);
  });

test.case("empty and mismatched entries cannot pass", assert => {
  assert(changelog_check.verify({
    ...candidate, changelog: "## 0.45.0 (2026-11-11)\n\n### Changes\n",
  })).equals(["primate: 0.45.0 changelog entry has no release notes"]);
  assert(changelog_check.verify({
    ...candidate, manifestVersion: "0.45.1",
  })).equals([
    "primate: publish plan 0.45.0 does not match package.json 0.45.1",
    "primate: CHANGELOG.md needs a ## 0.45.0 (YYYY-MM-DD) entry "
      + "before publication",
  ]);
});

test.case("multiline HTML comments do not count as release notes", assert => {
  const placeholder = "## 0.45.0 (2026-11-11)\n\n"
    + "<!--\nTODO: add release notes\n-->\n";
  assert(changelog_check.verify({
    ...candidate, changelog: placeholder,
  })).equals(["primate: 0.45.0 changelog entry has no release notes"]);
  assert(changelog_check.verify({
    ...candidate,
    changelog: placeholder + "\n- Fixed route handling.\n",
  })).equals([]);
});

test.case("unpublished packages and metadata-only exceptions stay optional",
  assert => {
    assert(changelog_check.verify({
      ...candidate, changelog: undefined,
    })).equals([]);
    assert(changelog_check.verify(candidate, "metadata-only correction"))
      .equals([]);
  });
