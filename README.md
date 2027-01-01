# Copy Project Tree

[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version-short/BrainstormDevelopment.copy-project-tree.svg)](https://marketplace.visualstudio.com/items?itemName=BrainstormDevelopment.copy-project-tree)
[![Visual Studio Marketplace Installs](https://vsmarketplacebadges.dev/installs-short/BrainstormDevelopment.copy-project-tree.svg)](https://marketplace.visualstudio.com/items?itemName=BrainstormDevelopment.copy-project-tree)
[![CI](https://github.com/Brainstorm-Development/copy-project-tree/actions/workflows/ci.yml/badge.svg)](https://github.com/Brainstorm-Development/copy-project-tree/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/Brainstorm-Development/copy-project-tree)](LICENSE.md)

Copy a folder tree for a README, turn it into a diagram, or prepare a project overview for an AI conversation. Work inside VS Code without an account or API key.

[Install from Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=BrainstormDevelopment.copy-project-tree)

## Copy Project for AI

Open the Command Palette, run **Copy Project for AI**, and choose a workspace folder if prompted.

| Mode | What appears in the review |
| --- | --- |
| Project overview | A short prompt, a filename-based summary and eligible relative paths. |
| Choose files for review | The project summary and paths, plus only the saved text files you check. |
| Review Git changes | Existing changed paths reported by VS Code Git and any working copies you check. |

Choose a token budget, then review the exact text. **Copy to clipboard** copies the reviewed prompt. **Cancel** or close the tab to discard it. Nothing is submitted to a model. You decide where to paste it.

### What gets included

- Only **Project overview** is available in Restricted Mode. Source selection requires a trusted workspace. The regular tree commands remain names-only.
- AI context always excludes dotfiles, sensitive names and ignored paths. It uses the configured depth, entry and byte limits and your custom exclusions. Tree display presets and file-save settings apply to regular exports only.
- Select up to 50 supported UTF-8 files of up to 256 KiB each. Unsaved editor changes are excluded. The Git option uses current saved files, including untracked files reported by Git. It does not generate patches or include deleted files.
- Estimates use one token per three UTF-8 bytes, rounded up. Real model counts vary. The default is 8,000 estimated tokens, adjustable from 512 to 128,000. Files are considered in selection order. A file that cannot fit is skipped in full, and spare space goes to paths.
- The extension checks selected text for common credential patterns before including it. If a file is skipped, its path may still appear in the overview. Checks can miss secrets or flag harmless text. Review both names and contents before sharing.

## Tree features

- Copy a workspace tree or multiple selected folders from the Explorer.
- Preview a tree with checkboxes, search by path and view file and folder counts.
- Save display presets for different workflows.
- Export plain text, Markdown, JSON or a Mermaid flowchart.
- Generate stable output with predictable sorting.
- Exclude common dependency, build, cache, and IDE folders by default.
- Apply root and nested `.gitignore` rules from the selected folder down.
- Add custom exact-name exclusions or gitignore-style patterns, including negations.
- Choose whether to include hidden entries, files, and the selected root folder.
- Scan asynchronously with visible progress and cancellation for large projects.
- Work with local, remote, and supported virtual workspace filesystems through desktop VS Code.
- Protect VS Code from unexpectedly large output with a configurable entry limit.

## Usage

In the Explorer, right-click empty space and choose **Copy Project Tree Structure**, or select one or more folders and choose **Copy Folder Tree Structure**. You can also run the folder command from the Command Palette to open the folder picker.

| Command | macOS | Windows and Linux |
| --- | --- | --- |
| Copy Project Tree Structure | `⌘K` then `⌘⌥T` | `Ctrl+K` then `Ctrl+Alt+T` |
| Preview and Filter Tree | `⌘K` then `⌘⌥P` | `Ctrl+K` then `Ctrl+Alt+P` |

### Preview and filter

1. Choose **Preview and Filter Tree** from the Explorer or the Command Palette. The preview starts with every eligible entry checked.
2. Type to find entries. Search changes what you see. Click the **filter** icon to select only paths containing the typed text. The checkboxes and counts show what will be exported.
3. Press **Space** on a folder to toggle its branch. Selecting an individual file keeps its parent path. Folder counts include the selected roots.
4. Use **Cycle output format** to change the format for this export. Press **Enter** to export all checked entries or **Escape** to cancel. Enable `copyProjectTree.copyToFile` for a save dialog.

With multiple roots, the plain text and Markdown outputs show each root. JSON returns an array of root objects and Mermaid produces one graph. The entire selection shares a single entry and output budget. Each selected folder starts its own ignore scope.

### Save a preset

Set up the format, depth, file visibility, root visibility and sorting in VS Code Settings. Run **Manage Tree Presets** and choose **Save current VS Code settings as a preset**. Give the preset a name. It stays active for future exports in this VS Code profile.

Use **Manage Tree Presets** to switch, delete or return to **Use VS Code settings**. Presets store display options only. Exclusions, hidden entries, byte limits and the save destination always use the current settings.

## Privacy and limits

Tree commands read names and applicable `.gitignore` rules. Only the separate AI command reads selected source contents. The extension sends no telemetry and makes no requests to model providers. VS Code remote workspaces use the configured filesystem provider. Clipboard managers and clipboard sync may retain anything you copy.

- Common credential names such as `.env.local`, `.npmrc`, `id_rsa`, `credentials.json` and private key extensions are filtered by default. This is a filename heuristic.
- Scans skip links reported by your filesystem provider. Select the original directory when a root is a symbolic link. Unreadable subdirectories receive a generic label.
- Custom exclusions are independent of project rules. Negations work within each group. Ignore rules start at the selected root, so a parent outside the selection is not read. A present, unreadable rules file or more than 1 MiB of combined rules stops the scan.
- Restricted Mode uses user settings for this extension. Project overrides apply in trusted workspaces.
- Trees stop at a safety limit of 256 levels. If the entry or byte budget is exceeded, narrow the selection or adjust your limits. No partial output is written.

## Output

Plain text

```txt
├── src/
│   ├── commands.ts
│   └── treeGenerator.ts
├── package.json
└── README.md
```

Markdown

```md
- src/
  - commands.ts
  - treeGenerator.ts
- package.json
- README.md
```

JSON

```json
{
  "name": "copy-project-tree",
  "path": "",
  "type": "directory",
  "children": []
}
```

Mermaid flowchart output (`.mmd`)

```mermaid
flowchart TD
  n0("app/")
  n0 --> n1("src/")
  n1 --> n2["index.ts"]
  n0 --> n3["README.md"]
```

## Settings

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `copyProjectTree.aiTokenBudget` | `integer` | `8000` | Default estimated token budget for the local AI prompt. |
| `copyProjectTree.useDefaultExclusions` | `boolean` | `true` | Exclude common dependency, build, cache, and IDE entries. Sensitive name filtering is independent. |
| `copyProjectTree.excludedFolders` | `string[]` | `[]` | Additional file or folder names to exclude. Built-in exclusions already cover common dependency, build, cache, and IDE folders. |
| `copyProjectTree.excludedPatterns` | `string[]` | `[]` | Additional gitignore-style patterns such as `docs/`, `**/*.log`, or `!important.log`. |
| `copyProjectTree.respectGitignore` | `boolean` | `true` | Respect root and nested rules within the selected tree. |
| `copyProjectTree.maxDepth` | `number` | `-1` | Maximum depth. Use `-1` for automatic depth, up to 256 levels. |
| `copyProjectTree.maxEntries` | `number` | `100000` | Maximum included files and folders. Use `-1` for no limit. |
| `copyProjectTree.excludeSensitive` | `boolean` | `true` | Skip common credential names independently of hidden entries. |
| `copyProjectTree.maxOutputBytes` | `number` | `8388608` | Limit the UTF-8 output to 8 MiB by default. |
| `copyProjectTree.includeHidden` | `boolean` | `false` | Include hidden files and folders. |
| `copyProjectTree.includeFiles` | `boolean` | `true` | Include files. Disable this for a folders-only tree. |
| `copyProjectTree.includeRoot` | `boolean` | `false` | Include the selected project or folder name as the first line in plain text and Markdown output. |
| `copyProjectTree.sortOrder` | `string` | `foldersFirst` | Use `foldersFirst` or `alphabetical`. |
| `copyProjectTree.outputFormat` | `string` | `plain` | Use `plain`, `markdown`, `json` or `mermaid`. |
| `copyProjectTree.copyToFile` | `boolean` | `false` | Save the tree to a file instead of copying it to the clipboard. |

## Development

Use Node.js 22 or newer and the VS Code `code` command for host tests.

```sh
npm ci
npm test
npm run test:host
npm run package
```

Release notes and publishing steps live in [RELEASE.md](RELEASE.md).
