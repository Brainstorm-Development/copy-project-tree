# Release Guide

This project publishes as `BrainstormDevelopment.copy-project-tree`.

Marketplace URL:

https://marketplace.visualstudio.com/items?itemName=BrainstormDevelopment.copy-project-tree

## 2.1.0 Release Highlights

Version 2.1 makes tree generation safer and more dependable without adding friction to the existing one-click workflow:

- **Responsive on large projects:** traversal is asynchronous, reports progress, and can be cancelled at any time.
- **Project-aware exclusions:** the selected project's root `.gitignore` works automatically alongside custom gitignore-style patterns and negations.
- **User-controlled defaults:** built-in exclusions can now be disabled when a complete tree is required.
- **Safer clipboard output:** a configurable 100,000-entry limit prevents accidental generation of unexpectedly large trees.
- **Consistent results:** case, accents, and numeric filenames now have a deterministic tie-breaker across filesystem orderings.
- **Broader workspace support:** URI-based reads and writes support local, remote, and virtual VS Code filesystems.
- **Backward compatible commands:** new extension-specific command IDs avoid collisions while the original IDs continue to support existing keybindings.
- **Stronger regression protection:** the generator suite now covers ignore behavior, limits, progress, cancellation, adapters, and difficult sorting cases.

## 2.1.0 Checklist

1. Confirm the version in `package.json` and `package-lock.json` is `2.1.0`.
2. Run the validation suite:

   ```sh
   npm ci
   npm test
   npm audit
   ```

3. Confirm GitHub Actions passes on the release branch.
4. Build a local VSIX:

   ```sh
   npm run package
   ```

5. Install the generated VSIX locally in VS Code and test both commands from the Explorer context menu.
6. Publish to Visual Studio Marketplace:

   ```sh
   npm run publish:marketplace
   ```

7. Verify the Marketplace page, version, README rendering, icon, and install button.
8. Create the GitHub release:

   ```sh
   git tag v2.1.0
   git push origin master
   git push origin v2.1.0
   ```

9. Draft a GitHub release named `v2.1.0`, paste the `CHANGELOG.md` notes, and attach the generated VSIX if you want a downloadable artifact.

## Marketplace Notes

- The extension identity is based on `publisher` plus `name`: `BrainstormDevelopment.copy-project-tree`.
- Use the Visual Studio Marketplace publisher management page if you need to create or manage the publisher.
- For manual publishing, authenticate once with:

  ```sh
  npx vsce login BrainstormDevelopment
  ```

- For automated publishing, prefer Microsoft Entra ID based authentication rather than long-lived PATs.
- Publish the version already recorded in `package.json`; do not use a `vsce publish` increment flag after the version has been prepared.

## GitHub Polish

- Add the Marketplace URL to the repository About section.
- Keep the README badge link pointed at the Marketplace item.
- Use `CHANGELOG.md` as the source for release notes.
- Do not commit generated `.vsix` files; attach them to GitHub Releases instead.
