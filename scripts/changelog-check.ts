import is from "@rcompat/is";

type Candidate = {
  changelog?: string;
  manifestVersion: string;
  name: string;
  version: string;
};

function verify(candidate: Candidate, exception?: string): string[] {
  const { changelog, manifestVersion, name, version } = candidate;
  const errors: string[] = [];
  if (manifestVersion !== version) {
    errors.push(`${name}: publish plan ${version} does not match package.json `
      + manifestVersion);
  }
  if (is.undefined(changelog) || is.defined(exception)) return errors;

  const headings = [...changelog.matchAll(/^## (\S+) \(([^\n)]+)\)[ \t]*$/gm)];
  const heading = headings.find(match => match[1] === version);
  if (is.undefined(heading)) {
    errors.push(`${name}: CHANGELOG.md needs a ## ${version} `
      + "(YYYY-MM-DD) entry before publication");
    return errors;
  }
  const date = heading[2];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || Number.isNaN(Date.parse(`${date}T00:00:00Z`))
    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    errors.push(`${name}: ${version} needs a valid release date, not ${date}`);
  }
  const next = changelog.indexOf("\n## ", heading.index! + heading[0].length);
  const content = changelog.slice(heading.index! + heading[0].length,
    next === -1 ? undefined : next).replace(/<!--[\s\S]*?-->/g, "");
  if (!content.split("\n").some(line => {
    const text = line.trim();
    return text !== "" && !text.startsWith("###")
      && !text.startsWith("<!--");
  })) {
    errors.push(`${name}: ${version} changelog entry has no release notes`);
  }
  return errors;
}

const changelog_check = { verify };

export default changelog_check;
