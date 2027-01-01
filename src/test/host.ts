import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { vscodeFileSystem } from '../commands';
import { generateTreeStructureForLocation } from '../treeGenerator';

// Launched in a clean Extension Development Host, without touching the user's clipboard.
export async function run(): Promise<void> {
    const extension = vscode.extensions.getExtension('BrainstormDevelopment.copy-project-tree');
    assert.ok(extension);
    await extension.activate();
    const commands = await vscode.commands.getCommands(true);
    for (const { command } of extension.packageJSON.contributes.commands) {
        assert.ok(commands.includes(command), command);
    }
    const root = await fs.mkdtemp(join(tmpdir(), 'tree-adapter-'));
    try {
        await fs.mkdir(join(root, 'src'));
        await fs.writeFile(join(root, 'src', '.gitignore'), '*.log');
        await fs.writeFile(join(root, 'src', 'trace.log'), '');
        await fs.writeFile(join(root, 'src', 'index.ts'), '');
        await fs.writeFile(join(root, 'auth.pem'), '');
        if (process.platform !== 'win32') {
            await fs.symlink(join(root, 'src'), join(root, 'linked'));
        }
        const text = await generateTreeStructureForLocation(vscode.Uri.file(root), 'root', vscodeFileSystem);
        assert.equal(text, '└── src/\n    └── index.ts\n');
        if (process.env.CPT_HOST_CHECK) {
            await fs.writeFile(process.env.CPT_HOST_CHECK, 'passed', { flag: 'wx' });
        }
        console.log('Copy Project Tree host checks passed.');
    } finally {
        await fs.rm(root, { recursive: true, force: true });
    }
}
