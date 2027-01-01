import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, it } from 'node:test';

// Execute the compiled command layer with a fake VS Code API, keeping all I/O in memory.
function setup(settings: Record<string, unknown> = {}) {
    const file = join(__dirname, '../commands.js');
    const localRequire = createRequire(file);
    const commands = {} as typeof import('../commands');
    const output: string[] = [];
    const errors: string[] = [];
    const token = { isCancellationRequested: false };
    const root = { path: '/project', scheme: 'file', fsPath: '/project' };
    const api = {
        FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
        ProgressLocation: { Notification: 1 },
        Uri: { joinPath: (uri: typeof root, name: string) => ({ ...uri, path: uri.path + '/' + name }) },
        FileSystemError: class extends Error {},
        workspace: {
            workspaceFolders: [{ uri: root, name: 'project' }],
            getConfiguration: () => ({ get: (name: string) => settings[name] }),
            fs: {
                stat: async (uri: typeof root) => ({ type: uri.path === '/save' ? 65 : 2, size: 0 }),
                readDirectory: async (uri: typeof root) => {
                    assert.equal(uri.path, root.path);
                    return [['docs', 66], ['notes.md', 1], ['private.key', 1]];
                },
                writeFile: async (_uri: unknown, data: Uint8Array) => output.push(Buffer.from(data).toString())
            }
        },
        window: {
            withProgress: async (_options: unknown, run: (progress: object, token: object) => unknown) =>
                run({ report: () => {} }, token),
            showSaveDialog: async () => ({ ...root, path: '/save' }),
            showInformationMessage: () => {},
            showErrorMessage: (message: string) => errors.push(message)
        },
        env: { clipboard: { writeText: async (text: string) => output.push(text) } }
    };
    runInNewContext(readFileSync(file, 'utf8'), {
        exports: commands, TextEncoder, Buffer,
        require: (id: string) => id === 'vscode' ? api : localRequire(id)
    });
    return { commands, api, output, token, errors };
}

describe('VS Code commands', () => {
    it('never descends into Directory | SymbolicLink entries', async () => {
        const { commands, output, errors } = setup();
        await commands.copyProjectTree();
        assert.deepEqual(errors, []);
        assert.deepEqual(output, ['└── notes.md\n']);
    });

    it('preserves the clipboard after late cancellation', async () => {
        const { api, commands, token, output, errors } = setup();
        const run = api.window.withProgress;
        api.window.withProgress = async (...args) => {
            const result = await run(...args);
            token.isCancellationRequested = true;
            return result;
        };
        await commands.copyProjectTree();
        assert.deepEqual(output, []);
        assert.deepEqual(errors, []);
    });

    it('does not save over symbolic links', async () => {
        const { commands, output, errors } = setup({ copyToFile: true });
        await commands.copyProjectTree();
        assert.deepEqual(output, []);
        assert.match(errors[0], /symbolic link/);
    });

    it('keeps the previous clipboard when output exceeds the byte limit', async () => {
        const { commands, output, errors } = setup({ maxOutputBytes: 3 });
        await commands.copyProjectTree();
        assert.deepEqual(output, []);
        assert.match(errors[0], /exceeds/);
    });
});
