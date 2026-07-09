import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
    generateTreeStructure,
    generateTreeStructureForLocation,
    TreeEntryLimitError,
    TreeFileSystem,
    TreeGenerationCancelledError
} from '../treeGenerator';

describe('treeGenerator', () => {
    let rootPath: string;

    beforeEach(() => {
        rootPath = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-project-tree-'));
    });

    afterEach(() => {
        fs.rmSync(rootPath, { recursive: true, force: true });
    });

    it('generates deterministic plain text with folders first', async () => {
        mkdir('b-folder');
        mkdir('a-folder');
        writeFile('z-file.txt');
        writeFile('a-file.txt');
        writeFile('a-folder/nested.txt');

        const tree = await generateTreeStructure(rootPath);

        assert.strictEqual(tree, [
            '├── a-folder/',
            '│   └── nested.txt',
            '├── b-folder/',
            '├── a-file.txt',
            '└── z-file.txt',
            ''
        ].join('\n'));
    });

    it('uses a deterministic tie-breaker for case, accents, and numeric names', async () => {
        const names = ['a.ts', 'A.ts', 'résumé.ts', 'resume.ts', 'file-2.ts', 'file-02.ts'];
        const adapter: TreeFileSystem<string> = {
            async readDirectory() {
                return names.map(name => ({ name, type: 'file' }));
            },
            async readFile() {
                throw new Error('Not found');
            },
            joinPath: (location, name) => `${location}/${name}`,
            displayPath: location => location
        };

        const tree = await generateTreeStructureForLocation(
            'mem:/project',
            'project',
            adapter,
            { respectGitignore: false }
        );

        assert.strictEqual(tree, [
            '├── A.ts',
            '├── a.ts',
            '├── file-02.ts',
            '├── file-2.ts',
            '├── resume.ts',
            '└── résumé.ts',
            ''
        ].join('\n'));
    });

    it('honors maxDepth values including zero', async () => {
        mkdir('src/components');
        writeFile('src/components/Button.ts');

        assert.strictEqual(
            await generateTreeStructure(rootPath, { maxDepth: 1 }),
            '└── src/\n'
        );
        assert.strictEqual(await generateTreeStructure(rootPath, { maxDepth: 0 }), '');
    });

    it('can include the root folder in markdown output', async () => {
        mkdir('src');
        writeFile('src/index.ts');

        const tree = await generateTreeStructure(
            rootPath,
            { includeRoot: true, rootName: 'sample-project' },
            'markdown'
        );

        assert.strictEqual(tree, [
            '- sample-project/',
            '  - src/',
            '    - index.ts',
            ''
        ].join('\n'));
    });

    it('returns structured JSON with the selected folder as the root node', async () => {
        mkdir('src');
        writeFile('src/index.ts');

        const tree = JSON.parse(await generateTreeStructure(
            rootPath,
            { rootName: 'sample-project' },
            'json'
        ));

        assert.deepStrictEqual(tree, {
            name: 'sample-project',
            path: '',
            type: 'directory',
            children: [
                {
                    name: 'src',
                    path: 'src',
                    type: 'directory',
                    children: [
                        {
                            name: 'index.ts',
                            path: 'src/index.ts',
                            type: 'file'
                        }
                    ]
                }
            ]
        });
    });

    it('supports gitignore-style custom patterns at root and nested levels', async () => {
        writeFile('docs/guide.md');
        writeFile('root.log');
        writeFile('nested/debug.log');
        writeFile('nested/keep.txt');
        writeFile('src/index.ts');

        const tree = await generateTreeStructure(rootPath, {
            excludedPatterns: ['docs/**', '**/*.log']
        });

        assert.strictEqual(tree, [
            '├── nested/',
            '│   └── keep.txt',
            '└── src/',
            '    └── index.ts',
            ''
        ].join('\n'));
    });

    it('respects root .gitignore rules and their negations by default', async () => {
        writeFile('.gitignore', ['*.log', 'coverage/', '!important.log', ''].join('\n'));
        writeFile('debug.log');
        writeFile('important.log');
        writeFile('nested/debug.log');
        writeFile('coverage/report.json');
        writeFile('src/index.ts');

        const tree = await generateTreeStructure(rootPath);

        assert.strictEqual(tree, [
            '├── nested/',
            '├── src/',
            '│   └── index.ts',
            '└── important.log',
            ''
        ].join('\n'));
    });

    it('can disable .gitignore handling and file output independently', async () => {
        writeFile('.gitignore', 'ignored.txt\n');
        writeFile('ignored.txt');
        mkdir('src/components');
        writeFile('src/index.ts');

        assert.strictEqual(
            await generateTreeStructure(rootPath, { respectGitignore: false }),
            [
                '├── src/',
                '│   ├── components/',
                '│   └── index.ts',
                '└── ignored.txt',
                ''
            ].join('\n')
        );
        assert.strictEqual(
            await generateTreeStructure(rootPath, { includeFiles: false }),
            [
                '└── src/',
                '    └── components/',
                ''
            ].join('\n')
        );
    });

    it('stops when the configured entry limit is exceeded', async () => {
        writeFile('one.txt');
        writeFile('two.txt');

        await assert.rejects(
            generateTreeStructure(rootPath, { maxEntries: 1 }),
            TreeEntryLimitError
        );
    });

    it('reports progress and supports cancellation', async () => {
        for (let index = 0; index < 300; index += 1) {
            writeFile(`file-${index}.txt`);
        }

        let lastProgress = 0;

        await assert.rejects(
            generateTreeStructure(rootPath, {}, 'plain', {
                isCancellationRequested: () => lastProgress >= 250,
                onProgress: ({ entriesScanned }) => {
                    lastProgress = entriesScanned;
                }
            }),
            TreeGenerationCancelledError
        );
        assert.strictEqual(lastProgress, 250);
    });

    it('supports URI-like filesystems through the traversal adapter', async () => {
        const files = new Map<string, Array<{ name: string; type: 'directory' | 'file' }>>([
            ['mem:/project', [
                { name: 'src', type: 'directory' },
                { name: 'README.md', type: 'file' }
            ]],
            ['mem:/project/src', [
                { name: 'index.ts', type: 'file' }
            ]]
        ]);
        const adapter: TreeFileSystem<string> = {
            async readDirectory(location) {
                const entries = files.get(location);

                if (!entries) {
                    throw new Error('Not found');
                }

                return entries;
            },
            async readFile() {
                throw new Error('Not found');
            },
            joinPath: (location, name) => `${location}/${name}`,
            displayPath: location => location
        };

        const tree = await generateTreeStructureForLocation(
            'mem:/project',
            'project',
            adapter,
            { respectGitignore: false }
        );

        assert.strictEqual(tree, [
            '├── src/',
            '│   └── index.ts',
            '└── README.md',
            ''
        ].join('\n'));
    });

    function mkdir(relativePath: string) {
        fs.mkdirSync(path.join(rootPath, relativePath), { recursive: true });
    }

    function writeFile(relativePath: string, content: string = '') {
        const filePath = path.join(rootPath, relativePath);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content);
    }
});
