import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type * as vscode from 'vscode';
import { formatTrees, TreeOutputLimitError } from '../format';
import { managePresets, withActivePreset, ExtensionSettings } from '../presets';
import { PreviewRow, previewRows, selectedRoots, showPreview, stats, updateSelection } from '../preview';
import { scanTrees, TreeEntryLimitError, TreeFileSystem, TreeNode } from '../treeGenerator';

const roots: TreeNode[] = [{
    name: 'app', type: 'directory', path: '', children: [
        { name: 'src', type: 'directory', path: 'src', children: [
            { name: 'main.ts', path: 'src/main.ts', type: 'file' },
            { name: 'other.ts', path: 'src/other.ts', type: 'file' }
        ] },
        { name: 'README.md', type: 'file', path: 'README.md' }
    ]
}, {
    name: 'docs', path: '', type: 'directory', children: [
        { name: 'start.md', type: 'file', path: 'start.md' }
    ]
}];

describe('interactive preview', () => {
    it('toggles branches and restores only the parents of a newly checked file', () => {
        const rows = previewRows(roots);
        const all = new Set(rows);
        const noSrc = updateSelection(rows, all, rows.filter(row => row.node.name !== 'src'));
        assert.equal(stats(selectedRoots(rows, noSrc)), '2 files · 2 folders');
        const oneFile = updateSelection(rows, noSrc, [...noSrc, rows[2]]);
        assert.deepEqual(selectedRoots(rows, oneFile)[0].children?.[0].children?.map(file => file.name), ['main.ts']);
        const source = updateSelection(rows, new Set(), [rows[1]]);
        assert.equal(stats(selectedRoots(rows, source)), '2 files · 2 folders');
        assert.equal(stats(roots), '4 files · 3 folders');
    });

    it('applies search to checked paths and cycles the format before accepting', async () => {
        const { api, picker } = mockPicker();
        const result = showPreview(api, roots, 'json', false);
        assert.equal(picker.selectedItems.length, 7);
        picker.value = 'MAIN';
        picker.trigger(picker.buttons[0]);
        picker.trigger(picker.buttons[1]);
        assert.equal(picker.title, 'Copy tree · mermaid · 1 file · 2 folders');
        picker.accept();
        const selection = await result;
        assert.equal(selection?.format, 'mermaid');
        assert.equal(selection?.roots.length, 1);
        assert.equal(selection?.roots[0].children?.[0].children?.[0].name, 'main.ts');
        assert.equal(picker.disposed, true);
    });

    it('discards the preview without a result on Escape', async () => {
        const { api, picker } = mockPicker();
        const result = showPreview(api, roots, 'plain', true);
        picker.hide();
        assert.equal(await result, undefined);
        assert.equal(picker.disposed, true);
    });

    it('selects no files when the filter has no matches', async () => {
        const { api, picker } = mockPicker();
        const result = showPreview(api, roots, 'plain', false);
        picker.value = 'does-not-exist';
        picker.trigger(picker.buttons[0]);
        assert.equal(picker.selectedItems.length, 0);
        picker.accept();
        assert.equal(picker.disposed, false);
        picker.hide();
        assert.equal(await result, undefined);
    });
});

describe('multiple roots and diagrams', () => {
    it('preserves roots in each format, using one byte budget across folders', () => {
        assert.match(formatTrees(roots, 'plain', false), /^app\/\n[\s\S]*\n\ndocs\/\n/);
        assert.match(formatTrees(roots, 'markdown', false), /^- app\/\n[\s\S]*\n- docs\/\n/);
        assert.deepEqual(JSON.parse(formatTrees(roots, 'json', false)), roots);
        for (const format of ['plain', 'markdown', 'json', 'mermaid'] as const) {
            const size = Buffer.byteLength(formatTrees([roots[0]], format, false));
            assert.throws(() => formatTrees(roots, format, false, size), TreeOutputLimitError);
        }
    });

    it('uses stable generated IDs and escapes diagram syntax and line breaks', () => {
        const text = formatTrees([{ ...roots[0], name: 'A"]\n<test>#', children: [roots[0].children![1]] },
            roots[1]], 'mermaid', false);
        assert.equal(text, [
            'flowchart TD',
            '  n0("A#34;#93;#92;u000a#60;test#62;#35;/")',
            '  n0 --> n1["README.md"]',
            '  n2("docs/")',
            '  n2 --> n3["start.md"]',
            ''
        ].join('\n'));
    });

    it('shares entry limits and isolates ignore rules between selected directories', async () => {
        const adapter: TreeFileSystem<string> = {
            readDirectory: async () => [{ name: '.gitignore', type: 'file' }, { name: 'main.ts', type: 'file' }],
            readFile: async location => Buffer.from(location === 'app/.gitignore' ? 'main.ts' : ''),
            displayPath: location => location,
            joinPath: (location, name) => location + '/' + name
        };
        const dirs = roots.map(({ name }) => ({ location: name, name }));
        const output = await scanTrees(dirs, adapter, { maxEntries: 1 });
        assert.deepEqual(output.map(tree => tree.children?.length), [0, 1]);
        await assert.rejects(scanTrees(dirs, adapter, { maxEntries: 1, respectGitignore: false }), TreeEntryLimitError);
    });
});

describe('presets', () => {
    it('saves display preferences only, applies them without weakening current privacy, then deletes them', async () => {
        const storage = new Map<string, unknown>();
        const state = {
            get: (key: string) => storage.get(key),
            update: (key: string, value: unknown) => storage.set(key, value)
        } as unknown as vscode.Memento;
        let action = 'save';
        const api = {
            window: {
                showQuickPick: async (items: Array<string | { action: string }>) =>
                    items.find(item => typeof item === 'string' || item.action === action),
                showInputBox: async () => 'Docs',
                showInformationMessage: () => {}
            }
        } as unknown as typeof vscode;
        const settings: ExtensionSettings = {
            outputFormat: 'plain', copyToFile: false, treeOptions: { includeHidden: false, excludeSensitive: true, maxOutputBytes: 300 }
        };
        await managePresets(api, state, {
            outputFormat: 'mermaid', copyToFile: true,
            treeOptions: { includeRoot: true, includeHidden: true, excludeSensitive: false, maxDepth: 3, maxOutputBytes: 9999 }
        });
        const applied = withActivePreset(settings, state);
        assert.equal(applied.outputFormat, 'mermaid');
        assert.equal(applied.copyToFile, false);
        assert.equal(applied.treeOptions.includeHidden, false);
        assert.equal(applied.treeOptions.excludeSensitive, true);
        assert.equal(applied.treeOptions.maxDepth, 3);
        assert.equal(applied.treeOptions.maxOutputBytes, 300);
        action = 'reset';
        await managePresets(api, state, settings);
        assert.deepEqual(withActivePreset(settings, state), settings);
        action = 'select';
        await managePresets(api, state, settings);
        assert.equal(withActivePreset(settings, state).outputFormat, 'mermaid');
        action = 'delete';
        await managePresets(api, state, settings);
        assert.deepEqual(withActivePreset(settings, state), settings);
    });
});

function mockPicker() {
    const picker = {
        value: '', title: '', buttons: [] as object[], selectedItems: [] as PreviewRow[],
        disposed: false,
        trigger: (_button: object) => {}, accept: () => {}, hide: () => {},
        onDidChangeSelection: () => {},
        onDidTriggerButton(cb: (button: object) => void) { this.trigger = cb; },
        onDidAccept(cb: () => void) { this.accept = cb; },
        onDidHide(cb: () => void) { this.hide = cb; },
        show() {},
        dispose() { this.disposed = true; }
    };
    const api = { window: { createQuickPick: () => picker }, ThemeIcon: class {} } as unknown as typeof vscode;
    return { api, picker };
}
