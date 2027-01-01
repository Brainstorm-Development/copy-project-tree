import type * as vscode from 'vscode';
import type { OutputFormat, TreeNode } from './treeGenerator';
import { outputFormats } from './treeGenerator';
import { visibleName } from './format';

export interface PreviewRow extends vscode.QuickPickItem {
    node: TreeNode;
    parent?: PreviewRow;
}

function quickPickText(text: string): string {
    return visibleName(text).replace(/\$\(/g, '\\$(');
}

export function previewRows(roots: TreeNode[]): PreviewRow[] {
    const rows: PreviewRow[] = [];
    function add(node: TreeNode, root: string, depth: number, parent?: PreviewRow) {
        const directory = node.type === 'directory';
        const indent = '\u2002'.repeat(Math.min(depth, 12) * 2);
        const row: PreviewRow = {
            label: `${indent}$(${directory ? 'folder' : 'file'}) ${quickPickText(node.name)}${directory ? '/' : ''}`,
            description: (node.error ? 'Unreadable · ' : '') + (parent ? quickPickText(root + '/' + node.path) : 'Root'),
            node,
            parent
        };
        rows.push(row);
        node.children?.forEach(child => add(child, root, depth + 1, row));
    }
    roots.forEach(root => add(root, root.name, 0));
    return rows;
}

// Rows are in preorder. Propagate only explicit folder toggles, then restore the
// parents of checked children. A partial selection never reselects its siblings.
export function updateSelection(rows: PreviewRow[], previous: Set<PreviewRow>, proposed: readonly PreviewRow[]) {
    const next = new Set(proposed);
    const changed = new Set<PreviewRow>();
    for (const row of rows) {
        if (row.parent && changed.has(row.parent)) {
            if (next.has(row.parent)) {
                next.add(row);
            } else {
                next.delete(row);
            }
            changed.add(row);
        } else if (previous.has(row) !== next.has(row)) {
            changed.add(row);
        }
    }
    for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        if (next.has(row) && row.parent) {
            next.add(row.parent);
        }
    }
    return next;
}

export function selectedRoots(rows: PreviewRow[], selected: Set<PreviewRow>): TreeNode[] {
    const roots: TreeNode[] = [];
    const folders = new Map<PreviewRow, TreeNode>();
    for (const row of rows) {
        if (!selected.has(row)) {
            continue;
        }
        const node = row.node.children ? { ...row.node, children: [] } : row.node;
        if (node.type === 'directory') {
            folders.set(row, node);
        }
        if (row.parent) {
            folders.get(row.parent)?.children?.push(node);
        } else {
            roots.push(node);
        }
    }
    return roots;
}

export function stats(roots: TreeNode[]): string {
    let files = 0;
    let folders = 0;
    function count(node: TreeNode) {
        if (node.type === 'directory') {
            folders++;
            node.children?.forEach(count);
        } else {
            files++;
        }
    }
    roots.forEach(count);
    return counts(files, folders);
}

function counts(files: number, folders: number) {
    return `${files.toLocaleString()} file${files === 1 ? '' : 's'} · ${folders.toLocaleString()} folder${folders === 1 ? '' : 's'}`;
}

export interface Selection {
    roots: TreeNode[];
    format: OutputFormat;
}

export function showPreview(api: typeof vscode, roots: TreeNode[], format: OutputFormat, save: boolean): Promise<Selection | undefined> {
    const rows = previewRows(roots);
    const picker = api.window.createQuickPick<PreviewRow>();
    const cycle = { iconPath: new api.ThemeIcon('symbol-enum'), tooltip: 'Cycle output format' };
    const matches = { iconPath: new api.ThemeIcon('filter'), tooltip: 'Select only paths containing the typed text' };
    picker.buttons = [matches, cycle];
    picker.canSelectMany = true;
    picker.matchOnDescription = true;
    picker.keepScrollPosition = true;
    picker.placeholder = 'Search names or paths. Space toggles a branch. Enter exports all checked entries.';
    picker.items = rows;
    let checked = new Set(rows);
    picker.selectedItems = rows;
    const updateTitle = () => {
        let files = 0;
        for (const row of checked) {
            if (row.node.type === 'file') {
                files++;
            }
        }
        picker.title = `${save ? 'Save' : 'Copy'} tree · ${format} · ${counts(files, checked.size - files)}`;
    };
    updateTitle();

    return new Promise(resolve => {
        let finished = false;
        const finish = (selection?: Selection) => {
            if (!finished) {
                finished = true;
                picker.dispose();
                resolve(selection);
            }
        };
        picker.onDidHide(() => finish());
        picker.onDidChangeSelection(items => {
            const next = updateSelection(rows, checked, items);
            checked = next;
            if (items.length !== next.size || items.some(item => !next.has(item))) {
                picker.selectedItems = [...next];
            }
            updateTitle();
        });
        picker.onDidTriggerButton(button => {
            if (button === cycle) {
                format = outputFormats[(outputFormats.indexOf(format) + 1) % outputFormats.length];
            } else if (button === matches) {
                const query = picker.value.trim().toLowerCase();
                if (query) {
                    const hits = rows.filter(row => (row.node.path || row.node.name).toLowerCase().includes(query));
                    checked = updateSelection(rows, new Set(), hits);
                    picker.selectedItems = [...checked];
                    picker.value = '';
                }
            }
            updateTitle();
        });
        picker.onDidAccept(() => {
            if (checked.size) {
                finish({ roots: selectedRoots(rows, checked), format });
            }
        });
        picker.show();
    });
}
