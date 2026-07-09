# Changelog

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
