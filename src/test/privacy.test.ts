import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TreeOutputLimitError } from '../format';
import {
    generateTreeStructure, generateTreeStructureForLocation, TreeFileSystem,
    TreeGenerationCancelledError, TreeEntry
} from '../treeGenerator';

function fakeFs(entries: TreeEntry[]): TreeFileSystem<string> {
    return {
        async readDirectory(location) {
            if (location !== 'root') {
                throw new Error('Permission denied in /home/private/secret-project');
            }
            return entries;
        },
        async readFile() { throw new Error('Unreadable file'); },
        joinPath: (location, name) => location + '/' + name,
        displayPath: location => location
    };
}

describe('privacy and limits', () => {
    it('applies scoped ignore rules, preserving user exclusions and nested negations', async t => {
        const root = await mkdtemp(join(tmpdir(), 'nested-ignore-'));
        t.after(() => rm(root, { recursive: true, force: true }));
        await mkdir(join(root, 'src', 'sub'), { recursive: true });
        await writeFile(join(root, '.gitignore'), '*.log\n!private.txt\n');
        await writeFile(join(root, 'src', '.gitignore'), '!keep.log\n!private.txt\n/only-here.txt\n');
        for (const file of ['private.txt', 'src/private.txt', 'src/keep.log', 'src/drop.log', 'keep.log',
            'src/only-here.txt', 'src/sub/only-here.txt']) {
            await writeFile(join(root, file), '');
        }
        const output = await generateTreeStructure(root, { excludedPatterns: ['private.txt'] });
        assert.equal(output, '└── src/\n    ├── sub/\n    │   └── only-here.txt\n    └── keep.log\n');
        const all = await generateTreeStructure(root, { respectGitignore: false });
        assert.match(all, /drop\.log/);
    });

    it('skips directory links, file links and linked ignore rules', async t => {
        if (process.platform === 'win32') {
            t.skip('Creating links may require elevation on Windows');
            return;
        }
        const root = await mkdtemp(join(tmpdir(), 'links-'));
        t.after(() => rm(root, { recursive: true, force: true }));
        await writeFile(join(root, 'file.txt'), '*.txt');
        await symlink(root, join(root, 'loop'));
        await symlink(join(root, 'file.txt'), join(root, 'alias'));
        await symlink(join(root, 'file.txt'), join(root, '.gitignore'));
        assert.equal(await generateTreeStructure(root, { includeHidden: true }), '└── file.txt\n');
        await assert.rejects(generateTreeStructure(join(root, 'loop')), /symbolic link/);
    });

    it('rejects invalid provider segments and skips links without following them', async () => {
        const adapter = fakeFs([
            { name: 'linked', type: 'directory', isSymbolicLink: true },
            { name: 'nested/name', type: 'directory' },
            { name: '..', type: 'directory' },
            { name: '.', type: 'directory' }
        ]);
        assert.equal(await generateTreeStructureForLocation('root', 'root', adapter, { includeHidden: true }), '');
    });

    it('filters credential names independently of hidden files and custom negations', async () => {
        const adapter = fakeFs(['.env', '.env.local', 'cert.PEM', 'id_rsa', '.npmrc', '.example', 'secrets.json']
            .map(name => ({ name, type: 'file' })));
        const options = { includeHidden: true, excludedPatterns: ['!*.PEM'] };
        assert.equal(await generateTreeStructureForLocation('root', 'root', adapter, options), '└── .example\n');
        assert.match(await generateTreeStructureForLocation('root', 'root', adapter,
            { ...options, excludeSensitive: false }), /cert.PEM/);
    });

    it('keeps newlines, bidi control characters and Markdown syntax from changing labels', async () => {
        const name = '[file](notes)`\n\u202e';
        const adapter = fakeFs([{ name, type: 'file' }]);
        const markdown = await generateTreeStructureForLocation('root', 'root', adapter, {}, 'markdown');
        assert.equal(markdown, '- `` [file](notes)`\\u000a\\u202e ``\n');
        const json = await generateTreeStructureForLocation('root', 'root', adapter, {}, 'json');
        assert.equal(JSON.parse(json).children[0].name, name);
    });

    it('stops if a present .gitignore cannot be read safely', async () => {
        const adapter = fakeFs([{ name: '.gitignore', type: 'file' }]);
        await assert.rejects(generateTreeStructureForLocation('root', 'root', adapter), /Cannot apply/);
        let reads = 0;
        adapter.readFile = async () => { reads++; return Buffer.alloc(0); };
        adapter.stat = async location => ({ size: 2_000_000, isFile: location !== 'root', isSymbolicLink: false });
        await assert.rejects(generateTreeStructureForLocation('root', 'root', adapter), /1 MiB/);
        assert.equal(reads, 0);
    });

    for (const format of ['plain', 'markdown', 'json', 'mermaid'] as const) {
        it(`bounds UTF-8 bytes and removes provider errors from ${format}`, async () => {
            const adapter = fakeFs([{ name: 'test-🍊', type: 'directory' }]);
            const run = (maxOutputBytes: number) => generateTreeStructureForLocation('root', 'root', adapter,
                { maxOutputBytes }, format);
            const output = await run(500);
            assert.match(output, /unreadable/);
            assert.doesNotMatch(output, /private|home|secret-project/);
            assert.equal(await run(Buffer.byteLength(output)), output);
            await assert.rejects(run(Buffer.byteLength(output) - 1), TreeOutputLimitError);
        });
    }

    it('cancels before starting or during the last empty read', async () => {
        const adapter = fakeFs([]);
        let cancelled = true;
        let reads = 0;
        adapter.readDirectory = async () => { reads++; cancelled = true; return []; };
        const run = () => generateTreeStructureForLocation('root', 'root', adapter, {}, 'plain', {
            isCancellationRequested: () => cancelled
        });
        await assert.rejects(run(), TreeGenerationCancelledError);
        assert.equal(reads, 0);
        cancelled = false;
        await assert.rejects(run(), TreeGenerationCancelledError);
        assert.equal(reads, 1);
    });
});
