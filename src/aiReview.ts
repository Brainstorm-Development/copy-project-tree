import { randomBytes } from 'node:crypto';
import type * as vscode from 'vscode';
import type { ContextResult } from './aiContext';

function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function reviewHtml(result: ContextResult, budget: number): string {
    const nonce = randomBytes(18).toString('base64');
    const skipped = result.skipped.map(({ path, reason }) =>
        `<li><code>${escapeHtml(path)}</code> · ${reason}</li>`).join('');
    return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Review project context</title>
<style nonce="${nonce}">
body { margin: 0 auto; padding: 0 20px 24px; max-width: 980px; color: var(--vscode-foreground); }
header { position: sticky; top: 0; background: var(--vscode-editor-background); padding: 18px 0 14px; }
nav { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
h1 { font-size: 1.3em; font-weight: 600; margin: 0 auto 0 0; }
button { font: inherit; border: 0; border-radius: 3px; cursor: pointer; padding: 6px 12px;
  color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button:hover { background: var(--vscode-button-hoverBackground); }
button:focus-visible, summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 3px; }
#close { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
p { line-height: 1.5; margin: 9px 0 0; }
small { color: var(--vscode-descriptionForeground); font-size: 1em; }
details { padding: 10px 0; color: var(--vscode-editorWarning-foreground); overflow-wrap: anywhere; }
summary { cursor: pointer; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4; padding: 16px; line-height: 1.55;
  border: 1px solid var(--vscode-panel-border); font-family: var(--vscode-editor-font-family); background: var(--vscode-textCodeBlock-background); }
</style></head>
<body><header><nav><h1>Review project context</h1>
<button id="close">Cancel</button><button id="copy">Copy to clipboard</button></nav>
<p>~${result.tokens.toLocaleString('en-US')} of ${budget.toLocaleString('en-US')} tokens · ${result.files} file bodies · ${result.omittedPaths} paths omitted</p>
<p><small>Check the exact text below for private data. Secret detection can miss matches. Nothing is sent to an AI service.</small></p></header>
${skipped ? `<details open><summary>Skipped file contents (${result.skipped.length})</summary><ul>${skipped}</ul></details>` : ''}
<pre tabindex="0">${escapeHtml(result.text)}</pre>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.getElementById('copy').addEventListener('click', () => vscode.postMessage('copy'));
document.getElementById('close').addEventListener('click', () => vscode.postMessage('cancel'));
</script></body></html>`;
}

export function reviewContext(api: typeof vscode, result: ContextResult, budget: number) {
    const panel = api.window.createWebviewPanel('copyProjectTree.contextReview', 'Review project context',
        api.ViewColumn.Active, { enableScripts: true, localResourceRoots: [], enableCommandUris: false });
    let busy = false;
    const listener = panel.webview.onDidReceiveMessage(async (message: unknown) => {
        if (message === 'cancel') {
            panel.dispose();
            return;
        }
        if (message !== 'copy' || !panel.active || busy) {
            return;
        }
        if (result.files > 0 && !api.workspace.isTrusted) {
            panel.dispose();
            void api.window.showErrorMessage('Copying file contents requires a trusted workspace.');
            return;
        }
        busy = true;
        try {
            // The webview can request a copy but never supply or modify its payload.
            await api.env.clipboard.writeText(result.text);
            panel.dispose();
            void api.window.showInformationMessage(`Copied project context · ~${result.tokens.toLocaleString()} tokens.`);
        } catch {
            busy = false;
            void api.window.showErrorMessage('Could not write to the clipboard. Try again.');
        }
    });
    panel.onDidDispose(() => listener.dispose());
    panel.webview.html = reviewHtml(result, budget);
}
