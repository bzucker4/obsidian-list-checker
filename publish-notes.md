# List Checker: release notes and Obsidian submission

## Release notes for 1.0.1 (paste into the release's description)

- The plugin's settings now show up in Obsidian's settings search (Obsidian 1.13 and later). Older versions keep the same settings tab.
- `styles.css` now has a build attestation, like `main.js`, so you can verify it was built from this repository.

## Release notes for 1.0.0 (paste into the release's description)

First release.

- Checks every note, or just the current one, for lines that look like list items but are not read as list items, and says why: a pasted bullet character (`• Milk`), no space after the sign or number (`-Milk`, `1.Milk`) and a non-breaking or other unusual space after it.
- Finds numbered lists that are out of order, like 1, 2, 2, 5. The fix renumbers the whole list to match reading view and keeps nested lines under their item.
- Finds lists split in two by mixed bullet signs, like a `*` item right under a `-` item. The fix uses the sign the list starts with.
- Asks Obsidian's own index before listing a line, so the report never argues with Obsidian about what a list item is.
- Leaves alone lists that start at another number, lists where every number is the same, countdowns, signatures like `-Anna`, negative numbers, command options and emphasis.
- Shows each line as it is now and as it will be after the fix. Fixes one problem at a time, or all of a group at once.
- Leaves out code blocks, properties, comments, HTML comments, math, quotes and callouts.
- Reads each note again before saving and saves nothing for a line that changed since the check.
- "Mark as fine", folders to skip, and a count in the status bar for the current note.
- No network use at all.

Requires Obsidian 1.5.7 or later. Works on desktop and mobile.

## Obsidian community submission (community.obsidian.md)

- Repository: bzucker4/obsidian-list-checker
- Plugin ID: list-checker (not in the community list as of Dec 30, 12,502 plugins; the name "List Checker" is not taken either)
- The form asks only for the repository URL, the owner and two agreements. The rest comes from manifest.json.
- Release 1.0.0 needs main.js, manifest.json and styles.css attached (the Release workflow does this when the release is published).
