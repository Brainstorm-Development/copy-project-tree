# Release Guide

This project publishes as `BrainstormDevelopment.copy-project-tree`.

Marketplace URL:

https://marketplace.visualstudio.com/items?itemName=BrainstormDevelopment.copy-project-tree

## Release checklist

Use Node.js 22 or newer. Confirm the same version appears in both package files and the changelog. Keep the extension ID unchanged.

1. Run `npm ci`, `npm test`, `npm run test:host` and `npm audit`. The host check needs the VS Code CLI or a path to the executable in `VSCODE_BIN`.
2. Run `npm run package` and review the VSIX contents. Keep only the runtime, manifest, PNG icon, license and documentation. Confirm the icon path in both manifests points to the packaged PNG.
3. In a clean VS Code profile, test the project and folder commands, cancellation, clipboard and file output, and Restricted Mode. Check nested ignore rules and confirm linked folders and credential names stay out of exports.
4. Preview two folders, toggle a branch and filter by path. Verify all four formats and preset selection. Check that Escape leaves the clipboard unchanged.
5. Run **Copy Project for AI** in trusted and restricted workspaces. Confirm the preview and clipboard agree, flagged contents are skipped, Git mode is scoped to the chosen folder, and cancelling leaves the clipboard unchanged.
6. Verify CI and publish the selected build once. Use `npx vsce publish --packagePath copy-project-tree-VERSION.vsix` with the approved version.
7. Verify the Marketplace version and listing. Tag the matching commit and attach the VSIX and changelog to the GitHub release.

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
