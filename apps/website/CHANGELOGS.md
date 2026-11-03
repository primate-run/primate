# Package changelogs

Application-facing package changelogs live with their package as
`packages/<name>/CHANGELOG.md`. The website imports the package-owned file
directly from its changelog route, so a changed or missing source is reflected
by the same website build and cannot leave a stale copied page.

To publish another package changelog in the API reference:

1. Verify every listed version, date, and noteworthy change against registry
   metadata, release history, and source history. Do not invent older entries
   or create an empty placeholder changelog.
2. Add the package-owned `CHANGELOG.md`, using version headings so the Markdown
   table of contents provides stable anchors.
3. Add a dedicated API route that imports that file directly and renders its
   `html` and `toc` with the API layout.
4. Link the changelog from the corresponding substantive API page and package
   navigation. Packages without a changelog must continue to return 404.
5. Test the route, heading anchors, source link, unknown-package 404, responsive
   layout, and the production-only website build and final image runtime.
