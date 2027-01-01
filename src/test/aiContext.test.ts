import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type * as vscode from 'vscode';
import { changedPaths, prepareContext } from '../aiCommand';
import {
    buildContext, canIncludeText, ContextResult, eligiblePath, estimateTokens, filePaths,
    MAX_FILE_BYTES, possibleSecret
} from '../aiContext';
import { reviewContext, reviewHtml } from '../aiReview';
import { TreeFileSystem, TreeGenerationCancelledError } from '../treeGenerator';

function fixture(contents: Record<string, string | Buffer> = {}) {
    const reads: string[] = [];
    const fs: TreeFileSystem<string> = {
        readDirectory: async () => [],
        stat: async location => ({
            isFile: Object.hasOwn(contents, location),
            isSymbolicLink: false,
            size: Buffer.byteLength(contents[location] ?? '')
        }),
        async readFile(location) {
            reads.push(location);
            return Buffer.from(contents[location]);
        },
        joinPath: (location, name) => location ? location + '/' + name : name,
        displayPath: location => location
    };
    return {
        reads, fs, root: '', paths: Object.keys(contents), selected: [] as string[],
        mode: 'selected' as const, budget: 8000, maxBytes: 8388608
    };
}

describe('offline AI context', () => {
    it('derives an overview without reading any file contents, even if passed a selection', async () => {
        const input = fixture({ 'tsconfig.json': '{}', 'src/main.ts': 'not included', '.env': 'private' });
        const output = await buildContext({ ...input, mode: 'overview', selected: ['src/main.ts'] });
        assert.match(output.text, /TypeScript/);
        assert.match(output.text, /src\/main\.ts/);
        assert.doesNotMatch(output.text, /not included|\.env|private/);
        assert.deepEqual(input.reads, []);
        assert.equal(output.files, 0);
    });

    it('reads only checked files and fences nested Markdown safely', async () => {
        const input = fixture({ 'docs/a.md': '```js\nexample\n```', 'docs/b.ts': 'unselected text' });
        const output = await buildContext({ ...input, selected: ['docs/a.md', 'docs/a.md'] });
        assert.deepEqual(input.reads, ['docs/a.md']);
        assert.match(output.text, /````\ndocs\/a.md/);
        assert.doesNotMatch(output.text, /unselected text/);
        assert.equal(output.files, 1);
    });

    it('never accepts paths outside the scan, hidden files, unsafe segments or credential names', async () => {
        const input = fixture({ 'main.ts': 'hello' });
        for (const path of ['../test.js', 'src//index.md', 'src/../file.js', 'bad\nfile.ts', '/abs.ts', 'D:\\x.js',
            'secrets.json', '.git/config', '.env.local', 'src/.hidden.ts', 'src/key.pem', 'src/\u202e.md']) {
            assert.equal(eligiblePath(path), false, path);
        }
        assert.equal(canIncludeText('icon.png'), false);
        await assert.rejects(buildContext({ ...input, selected: ['missing.ts'] }), /eligible/);
        assert.deepEqual(input.reads, []);
    });

    it('skips suspected credentials without including their contents or values in diagnostics', async () => {
        const examples = ['password = "example-test-value"', '{"api_key":"example-test-value"}',
            '-----BEGIN PRIVATE KEY-----', 'Authorization: Bearer abcdefghijklmnop',
            'postgres://sample:example@localhost', 'github_pat_abcdefghijklmn'];
        examples.forEach(example => assert.ok(possibleSecret(example)));
        const input = fixture({ 'app.ts': examples.join('\n'), 'public.ts': 'export const ok = true;' });
        const output = await buildContext({ ...input, selected: input.paths });
        assert.deepEqual(output.skipped, [{ path: 'app.ts', reason: 'possible secret' }]);
        assert.doesNotMatch(JSON.stringify(output), /example-test-value|PRIVATE KEY/);
        assert.match(output.text, /export const ok/);
    });

    it('checks size before reading and validates UTF-8 bytes after reading', async () => {
        const input = fixture({ 'a.md': 'a'.repeat(MAX_FILE_BYTES + 1), 'b.ts': Buffer.from([255]), 'c.py': 'a\0b' });
        const output = await buildContext({ ...input, selected: input.paths });
        assert.deepEqual(input.reads, ['b.ts', 'c.py']);
        assert.equal(output.skipped.length, 3);
        assert.equal(output.files, 0);
    });

    it('checks ancestors for links after selection and before content reads', async () => {
        const input = fixture({ 'src/main.ts': 'hidden' });
        input.fs.stat = async path => ({ size: 5, isSymbolicLink: path === 'src', isFile: path.endsWith('ts') });
        const output = await buildContext({ ...input, selected: input.paths });
        assert.deepEqual(input.reads, []);
        assert.equal(output.skipped[0].reason, 'unavailable or linked');
    });

    it('prioritizes whole files and enforces token and byte budgets with Unicode', async () => {
        const input = fixture({ 'big.ts': '🍊'.repeat(1000), 'ok.ts': 'const works = true;' });
        const paths = [...input.paths, ...Array.from({ length: 200 }, (_, i) => `lib/file-${i}.ts`)];
        const output = await buildContext({ ...input, paths, selected: input.paths, maxBytes: 1400, budget: 512 });
        assert.ok(output.tokens <= 512 && output.tokens === estimateTokens(output.text));
        assert.ok(Buffer.byteLength(output.text) <= 1400);
        assert.ok(output.omittedPaths > 0);
        assert.equal(output.skipped[0].reason, 'budget');
        assert.match(output.text, /const works/);
        assert.doesNotMatch(output.text, /🍊/);
        await assert.rejects(buildContext({ ...input, maxBytes: 5 }), /too small/);
        await assert.rejects(buildContext({ ...input, budget: NaN }), /budget/);
        await assert.rejects(buildContext({ ...input, selected: paths, paths }), /up to 50/);
    });

    it('honors cancellation during file reads', async () => {
        const input = fixture({ 'main.ts': 'content' });
        await assert.rejects(buildContext({ ...input, selected: input.paths, cancelled: () => input.reads.length > 0 }),
            TreeGenerationCancelledError);
    });

    it('intersects Git paths with the eligible tree and never falls back to unrelated files', () => {
        const uri = (path: string, authority = 'dev') => ({ scheme: 'remote', path, authority }) as vscode.Uri;
        const changes = changedPaths(uri('/repo'), {
            indexChanges: [{ uri: uri('/repo/app.ts') }, { uri: uri('/repository/b.ts') }],
            workingTreeChanges: [{ uri: uri('/repo/app.ts') }, { uri: uri('/repo/d.ts', 'other') }],
            mergeChanges: [{ uri: uri('/repo/gone.js') }], untrackedChanges: [{ uri: uri('/repo/new.py') }]
        });
        assert.deepEqual([...changes], ['app.ts', 'gone.js', 'new.py']);
        const files = ['app.ts', 'b.ts', 'new.py', 'd.ts'].map(path => ({ type: 'file' as const, path, name: path }));
        const root = { type: 'directory' as const, name: 'repo', path: '', children: files };
        assert.deepEqual(filePaths(root, changes), ['app.ts', 'new.py']);
        assert.deepEqual(filePaths(root, new Set()), []);
    });
});

const review: ContextResult = {
    text: 'Example </pre><script>doNotRun()</script>', files: 1, tokens: 15,
    omittedPaths: 0, skipped: [{ path: '<img src=x>', reason: 'budget' }]
};

function fakeReview() {
    const copied: string[] = [];
    const panel = {
        active: true, closed: false,
        receive: async (_message: unknown) => {},
        dispose() { this.closed = true; },
        onDidDispose: () => {},
        webview: {
            html: '',
            onDidReceiveMessage(cb: (message: unknown) => Promise<void>) {
                panel.receive = cb;
                return { dispose() {} };
            }
        }
    };
    const api = {
        ViewColumn: { Active: 1 }, workspace: { isTrusted: true },
        window: { createWebviewPanel: () => panel, showInformationMessage() {}, showErrorMessage() {} },
        env: { clipboard: { writeText: async (text: string) => copied.push(text) } }
    };
    return { api, copied, panel };
}

describe('context review', () => {
    it('escapes filenames and contents and permits only its own script', () => {
        const html = reviewHtml(review, 8000);
        assert.match(html, /default-src 'none'/);
        assert.match(html, /&lt;img src=x&gt;/);
        assert.match(html, /&lt;script&gt;doNotRun/);
        assert.equal(html.match(/<script/g)?.length, 1);
    });

    it('copies the reviewed payload only after explicit confirmation in the active panel', async () => {
        const { api, copied, panel } = fakeReview();
        reviewContext(api as unknown as typeof vscode, review, 8000);
        await panel.receive({ type: 'copy', text: 'different' });
        panel.active = false;
        await panel.receive('copy');
        assert.deepEqual(copied, []);
        panel.active = true;
        await panel.receive('copy');
        assert.deepEqual(copied, [review.text]);
        assert.equal(panel.closed, true);
    });

    it('preserves the clipboard on cancellation and trust changes', async () => {
        for (const action of ['cancel', 'copy']) {
            const { api, copied, panel } = fakeReview();
            reviewContext(api as unknown as typeof vscode, review, 8000);
            api.workspace.isTrusted = false;
            await panel.receive(action);
            assert.deepEqual(copied, []);
            assert.equal(panel.closed, true);
        }
    });

    it('offers only a names-only overview in an untrusted workspace', async () => {
        const { api } = fakeReview();
        api.workspace.isTrusted = false;
        let modes: string[] = [];
        Object.assign(api.window, {
            showQuickPick: async (items: { mode: string }[]) => { modes = items.map(i => i.mode); }
        });
        await prepareContext(api as unknown as typeof vscode, {} as vscode.WorkspaceFolder, {} as TreeFileSystem<vscode.Uri>, {});
        assert.deepEqual(modes, ['overview']);
    });
});
