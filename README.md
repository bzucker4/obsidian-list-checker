# List Checker

A list item only counts when it is written exactly right: a bullet sign or a number, a space and the text. `-Milk` has no space, so Obsidian shows it as plain text. `• Milk`, pasted from a PDF, a chat or Word, looks like a list but isn't one. A list pasted from a web page can have a non-breaking space after each sign, which looks the same but doesn't count.

Real lists can go wrong too. A numbered list that says 1, 2, 2, 5 while you edit shows as 1, 2, 3, 4 in reading view, because reading view counts up from the first number. And a `*` item right under a `-` item starts a new list, so one list turns into two.

This plugin checks every note, lists these problems, and fixes each one, or all of them at once.

## Features

- **Finds three kinds of list problems:**
  - **Lines that look like list items but are not**, and says why:
    - a pasted bullet character: `• Milk`, `◦ Milk`, `▪ Milk`
    - no space after the sign or number: `-Milk`, `1.Milk`
    - a non-breaking or other unusual space after the sign or number. The report writes these characters out, like `‹U+00A0›`, so you can see them.
  - **Numbered lists that are out of order:** `1, 2, 2, 5`. The fix writes the numbers reading view shows, for the whole list. When a number gets longer, like 9 to 10, lines under it that are indented with spaces move along, so they stay under it.
  - **Lists split by mixed bullet signs:** a `*` or `+` item right under a `-` item. The fix uses the sign the list starts with.
- **Asks Obsidian first:** before listing a line, the plugin checks Obsidian's own index of the note. A line Obsidian reads as a list item is never listed as "not a list item", and the other kinds are only listed for lines Obsidian reads as list items.
- **Leaves alone what people do on purpose:**
  - lists that start at another number, lists where every number is the same (`1. 1. 1.`), countdowns, and lists that start again at 1
  - `-Anna` on its own, such as a signature: a missing space only counts next to another list item
  - `-5 degrees`, `--flag`, `-v`, `*emphasis*`, `1.5 kg` and labels like `1.a.`
  - a new bullet sign after a blank line, which starts a new list on purpose
- **Shows each line as it is now and as it will be after the fix**, with its note and line number.
- **Fixes in place:** one problem at a time, or **Fix all** for a whole group. Windows line breaks are kept.
- **Leaves out** code blocks (fenced or indented), properties, `%% comments %%`, HTML comments, math blocks, quotes and callouts.
- **Safe to use:** each fix reads the note again first and saves nothing for a line that changed since the check. A line that only moved is still fixed.
- **Mark as fine** for anything you want to keep as it is. It is not listed again, and you can forget these in settings.
- **Status bar count** for the current note. Click it to open the report for that note.

## Usage

- **List Checker: Check lists in all notes**, from the command palette or the ribbon icon.
- **List Checker: Check lists in the current note**, or click the count in the status bar.

Click a note's name in the report to open the note at that line.

Fixing a line can change the list around it. For example, once `2.Milk` is a real item, its number counts too. Run the check again after fixing to see the note as it is now.

## Settings

- **Flag numbered lists that are out of order:** on by default.
- **Flag lists split by mixed bullet signs:** on by default. Turn it off if you switch signs on purpose to start a new list.
- **Folders to skip:** such as your templates folder.
- **Show count in the status bar:** on by default. Desktop only.
- **List items marked as fine:** see how many you have marked, and forget them.

## Privacy and network use

This plugin makes no network requests and has no telemetry. It reads your notes and Obsidian's own index of them only to find list problems. Notes are changed only when you click a fix in the report.

## Installation

### Manual

Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/list-checker/`, then enable the plugin in Settings → Community plugins.

### Development

```bash
npm install
npm test        # unit tests for finding list problems, fixing them and saving into a fake vault
npm run lint    # ESLint with eslint-plugin-obsidianmd
npm run build   # type-check and build main.js
```

## Releases

Publishing a GitHub release tagged with the version in `manifest.json` (for example `1.0.0`) runs the Release workflow. It lints, tests and builds the plugin, attests build provenance for `main.js` and `styles.css`, and attaches `main.js`, `manifest.json` and `styles.css` to the release. A draft release gets no files until it is published.

## Support

If this plugin saves you time, you can [sponsor me on GitHub](https://github.com/sponsors/bzucker4). Obsidian also shows a support link to the same page on the plugin's listing.

## License

0BSD
