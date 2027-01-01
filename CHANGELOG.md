# Changelog

## [3.0.0] - 2027-01-01

### Copy Project for AI

Prepare a Markdown prompt inside VS Code, review the exact text and copy it when ready. The extension requires no account, API key or AI service.

- **Project overview.** Get relative paths, file counts, common extensions and tooling clues inferred from filenames, without reading source contents.
- **Selected files.** In a trusted workspace, choose the saved text files to include. All file checkboxes start clear.
- **Git changes.** Focus on existing changed files reported by VS Code's Git extension. Choose which current working copies to include. Deleted paths and staged-only snapshots are omitted.
- **Token budget.** Start at 8,000 estimated tokens or set `copyProjectTree.aiTokenBudget`. Complete selected files take priority over extra paths. The review shows omissions and the estimated total.
- **Local safeguards.** Hidden paths, common credential names and ignored entries stay out of AI exports. Files with likely secrets, binary data, unsupported encoding or more than 256 KiB are skipped. The preview explains each skipped selection.
- **Review before copying.** Read the prompt and choose **Copy to clipboard**. Closing the preview or cancelling leaves the clipboard unchanged.

**Privacy and compatibility.** The original tree commands remain names-only. Restricted Mode supports the overview only. Secret detection and token estimates are approximate. Always review the prompt before sharing it.

## [2.3.0] - 2027-01-01

### Preview, select and export

Use **Preview and Filter Tree** to choose what goes into a README, issue or review. One-click copying still works.

- **Interactive preview.** Search names and paths, use Space to toggle a branch and check file and folder counts before exporting. Use the filter button to keep only matching paths. Escape cancels.
- **Multiple folders.** Select several folders in the Explorer and copy them together. Each folder applies its own ignore rules. Output limits cover the entire selection.
- **Mermaid diagrams.** Choose `mermaid` for a flowchart, or save a diagram as `.mmd`. You can also switch formats directly from the preview.
- **Saved presets.** Save and reuse format, depth, sorting, file visibility and root visibility with **Manage Tree Presets**. Exclusions and privacy controls always follow your current settings.
- **Shortcuts.** On macOS press Cmd+K then Cmd+Option+P for preview or Cmd+Option+T to copy. On Windows and Linux use Ctrl+K then Ctrl+Alt+P or Ctrl+Alt+T.
- **Safer folder selection.** The sensitive name filter also checks explicitly selected roots.

**Compatibility.** Single-folder JSON keeps its existing object format. Multi-folder JSON returns an array of root objects.

## [2.2.0] - 2027-01-01

### Safer tree exports

This release tightens what goes into the clipboard and saved trees. Your existing commands and shortcuts continue to work.

- **Nested ignore files.** Rules in subfolders now apply relative to those folders. A project's negated rule can no longer bring back a path you excluded in your own settings.
- **Private names.** Common credential filenames and key folders stay hidden by default, even with hidden files enabled. The new `copyProjectTree.excludeSensitive` setting controls this filter.
- **Workspace boundaries.** Scans skip reported symbolic links, saves reject linked destinations, and Restricted Mode uses your user settings.
- **Cleaner output.** Unreadable folders have a generic label. Local error paths stay out of exports. Control characters display visibly and Markdown formatting is protected.
- **Predictable limits.** The new `copyProjectTree.maxOutputBytes` setting defaults to 8 MiB. Cancelling a scan or exceeding the limit leaves the clipboard unchanged.

**Upgrade note.** Trees can be smaller than before. Check nested ignore files and the sensitive name filter if a filename disappears. Scans stop if a present rules file cannot be read, combined rules exceed 1 MiB or traversal exceeds 256 levels.

## [2.1.0] - 2026-07-10
### Added
- Added asynchronous tree traversal with a cancellable VS Code progress notification.
- Added root `.gitignore` support, enabled by default, with gitignore-style custom patterns and negations.
- Added `useDefaultExclusions` so projects can opt out of the built-in exclusion list.
- Added a configurable `maxEntries` safety limit, defaulting to 100,000 included entries.
- Added URI-based filesystem support for local, remote, and virtual VS Code workspaces.
- Added coverage for case and accent sorting, numeric names, ignore rules, limits, progress, cancellation, and filesystem adapters.

### Changed
- Changed filesystem access to use asynchronous adapters and cooperative event-loop yielding instead of blocking recursive reads.
- Changed custom exclusion patterns to use established gitignore matching semantics.
- Changed command IDs to the extension-specific `copyProjectTree.*` namespace while retaining the original IDs as compatibility aliases.
- Changed saved-file writes to use the VS Code filesystem API so non-local destinations are supported.
- Expanded the test suite from 5 to 11 focused generator tests.

### Fixed
- Fixed root-level files not matching patterns such as `**/*.log`.
- Fixed `docs/**`-style exclusions leaving an unwanted empty directory in generated output.
- Fixed nondeterministic ordering when different names compare equally by case, accents, or numeric value.
- Fixed empty root names for filesystem-root workspaces by using the workspace or URI display name.

## [2.0.1] - 2026-06-29
### Changed
- Refreshed the Marketplace icon with a simpler project-tree mark that keeps the original green palette.
- Replaced retired Marketplace Shields badges with current Visual Studio Marketplace badge URLs.

## [2.0.0] - 2026-06-29
### Added
- Added deterministic tree sorting with folders-first and alphabetical modes.
- Added `includeFiles`, `includeRoot`, `sortOrder`, and `excludedPatterns` settings.
- Added structured JSON output with the selected folder as the root node.
- Added unit tests for tree generation behavior.
- Added release scripts and documentation for Marketplace and GitHub publishing.

### Changed
- Markdown output now renders as proper nested Markdown lists.
- Clipboard and file writes now report failures instead of failing silently.
- Multi-root workspaces now prompt for the workspace folder to copy.
- Folder copy can now be launched without an Explorer folder argument and will prompt for a folder.
- Development tests now use Node's built-in test runner.

### Fixed
- Fixed `maxDepth: 0` being ignored by fallback logic.
- Fixed unstable filesystem ordering in generated trees.
- Fixed command failures when run from the Command Palette without a selected folder.
- Fixed package metadata and lockfile version drift.

## [1.0.2] - 2024-12-17
### Added
- Fixed Git repository link.

## [1.0.1] - 2024-12-17
### Added
- Added Git repository.

## [1.0.0] - 2024-12-13
### Added
- Initial release with following features:
  - Copy project/folder tree structure.
  - Customizable exclusion list.
  - Output formats (plain, markdown, JSON).
  - Copy to clipboard or save to file.
