import * as fs from 'fs';
import * as path from 'path';
import { IgnoreScope, isSafeEntry, isSensitiveName } from './filters';
import { DEFAULT_MAX_OUTPUT_BYTES, formatTrees } from './format';

export const outputFormats = ['plain', 'markdown', 'json', 'mermaid'] as const;
export type OutputFormat = typeof outputFormats[number];
export type SortOrder = 'foldersFirst' | 'alphabetical';
export type TreeNodeType = 'directory' | 'file';

export interface TreeNode {
    name: string;
    path: string;
    type: TreeNodeType;
    children?: TreeNode[];
    error?: string;
}

export interface TreeOptions {
    excludedNames?: string[];
    excludedPatterns?: string[];
    maxDepth?: number;
    maxEntries?: number;
    maxOutputBytes?: number;
    excludeSensitive?: boolean;
    includeHidden?: boolean;
    includeFiles?: boolean;
    includeRoot?: boolean;
    respectGitignore?: boolean;
    sortOrder?: SortOrder;
    rootName?: string;
}

export interface TreeEntry {
    isSymbolicLink?: boolean;
    name: string;
    type: TreeNodeType;
}

export interface TreeFileSystem<TLocation> {
    stat?(location: TLocation): Promise<{ isSymbolicLink: boolean; isFile: boolean; size: number }>;
    readDirectory(location: TLocation): Promise<TreeEntry[]>;
    readFile(location: TLocation): Promise<Uint8Array>;
    joinPath(location: TLocation, name: string): TLocation;
    displayPath(location: TLocation): string;
}

export interface TreeGenerationProgress {
    entriesScanned: number;
    currentPath: string;
}

export interface TreeGenerationControl {
    isCancellationRequested?: () => boolean;
    onProgress?: (progress: TreeGenerationProgress) => void;
}

interface NormalizedTreeOptions {
    excludedNames: Set<string>;
    excludedPatterns: string[];
    maxDepth: number;
    maxEntries: number;
    excludeSensitive: boolean;
    includeHidden: boolean;
    includeFiles: boolean;
    includeRoot: boolean;
    respectGitignore: boolean;
    sortOrder: SortOrder;
    rootName?: string;
}

interface ReadResult {
    nodes: TreeNode[];
    error?: string;
}

interface TraversalState {
    entriesScanned: number;
    lastReportedCount: number;
    control: TreeGenerationControl;
    custom: IgnoreScope;
    visited: number;
    ignoreBytes: number;
}

export class TreeGenerationCancelledError extends Error {
    constructor() {
        super('Tree generation was cancelled.');
        this.name = 'TreeGenerationCancelledError';
    }
}

export class TreeEntryLimitError extends Error {
    constructor(limit: number) {
        super(`The tree contains more than ${limit.toLocaleString('en-US')} entries. Increase copyProjectTree.maxEntries or use -1 for no limit.`);
        this.name = 'TreeEntryLimitError';
    }
}

export const defaultExcludeFolders = [
    'node_modules',
    '.git',
    'dist',
    'build',
    'out',
    'logs',
    'log',
    'tmp',
    'temp',
    '.vscode',
    '.idea',
    '__pycache__',
    '.pytest_cache',
    '.venv',
    'env',
    '.mypy_cache',
    '.parcel-cache',
    '.next',
    '.nuxt',
    'coverage',
    'storybook-static',
    'target',
    'bin',
    'obj',
    '.settings',
    '.classpath',
    '.project',
    '.vs',
    '.bundle',
    'vendor',
    'cache',
    'pkg',
    '.DS_Store',
    'Thumbs.db',
    '.sass-cache'
];

const DEFAULT_OPTIONS: NormalizedTreeOptions = {
    excludedNames: new Set(),
    excludedPatterns: [],
    maxDepth: -1,
    maxEntries: 100_000,
    excludeSensitive: true,
    includeHidden: false,
    includeFiles: true,
    includeRoot: false,
    respectGitignore: true,
    sortOrder: 'foldersFirst'
};

const PROGRESS_REPORT_INTERVAL = 250;
const stableCollator = new Intl.Collator('en', {
    numeric: true,
    sensitivity: 'base'
});

const nodeFileSystem: TreeFileSystem<string> = {
    async stat(location) {
        const info = await fs.promises.lstat(location);
        return { isSymbolicLink: info.isSymbolicLink(), isFile: info.isFile(), size: info.size };
    },
    async readDirectory(location) {
        const entries = await fs.promises.readdir(location, { withFileTypes: true });
        return entries.map(entry => ({
            name: entry.name,
            isSymbolicLink: entry.isSymbolicLink(),
            type: entry.isDirectory() ? 'directory' : 'file'
        }));
    },
    readFile: location => fs.promises.readFile(location),
    joinPath: (location, name) => path.join(location, name),
    displayPath: location => location
};

export async function generateTreeStructure(
    rootPath: string,
    options: TreeOptions = {},
    outputFormat: OutputFormat = 'plain',
    control: TreeGenerationControl = {}
): Promise<string> {
    const rootName = options.rootName ?? (path.basename(path.resolve(rootPath)) || path.resolve(rootPath));

    return generateTreeStructureForLocation(
        rootPath,
        rootName,
        nodeFileSystem,
        options,
        outputFormat,
        control
    );
}

export async function generateTreeStructureForLocation<TLocation>(
    rootLocation: TLocation,
    rootName: string,
    fileSystem: TreeFileSystem<TLocation>,
    options: TreeOptions = {},
    outputFormat: OutputFormat = 'plain',
    control: TreeGenerationControl = {}
): Promise<string> {
    const roots = await scanTrees([{ location: rootLocation, name: rootName }], fileSystem, options, control);
    const output = formatTrees(roots, outputFormat, options.includeRoot ?? false, outputLimit(options));
    throwIfCancelled(control);
    return output;
}

export function outputLimit(options: TreeOptions): number {
    const limit = options.maxOutputBytes;
    return limit !== undefined && Number.isSafeInteger(limit) && limit > 0 ? limit : DEFAULT_MAX_OUTPUT_BYTES;
}

export interface TreeRoot<TLocation> {
    location: TLocation;
    name: string;
}

export async function scanTrees<TLocation>(
    roots: TreeRoot<TLocation>[],
    fileSystem: TreeFileSystem<TLocation>,
    options: TreeOptions = {},
    control: TreeGenerationControl = {}
): Promise<TreeNode[]> {
    throwIfCancelled(control);
    const normalized = normalizeOptions(options);
    const state: TraversalState = {
        entriesScanned: 0,
        lastReportedCount: 0,
        visited: 0,
        ignoreBytes: 0,
        control,
        custom: new IgnoreScope(normalized.excludedPatterns)
    };
    const trees: TreeNode[] = [];
    // A multi-folder export shares a single entry and rules budget.
    for (const root of roots) {
        throwIfCancelled(control);
        const info = await fileSystem.stat?.(root.location);
        if (info?.isSymbolicLink || info?.isFile) {
            throw new Error('Select original folders only. Files and symbolic links cannot be roots.');
        }
        const result = await readTreeNodes(root.location, fileSystem, normalized, state);
        throwIfCancelled(control);
        if (result.error) {
            throw new Error('Unable to read a selected folder. Check its permissions.');
        }
        trees.push({
            name: normalized.rootName ?? root.name,
            path: '',
            type: 'directory',
            children: result.nodes
        });
    }
    reportProgress(state, '', true);
    throwIfCancelled(control);
    return trees;
}

function normalizeOptions(options: TreeOptions): NormalizedTreeOptions {
    return {
        excludedNames: new Set(options.excludedNames ?? []),
        excludedPatterns: options.excludedPatterns ?? DEFAULT_OPTIONS.excludedPatterns,
        maxDepth: normalizeLimit(options.maxDepth, DEFAULT_OPTIONS.maxDepth),
        maxEntries: normalizeLimit(options.maxEntries, DEFAULT_OPTIONS.maxEntries),
        excludeSensitive: options.excludeSensitive ?? DEFAULT_OPTIONS.excludeSensitive,
        includeHidden: options.includeHidden ?? DEFAULT_OPTIONS.includeHidden,
        includeFiles: options.includeFiles ?? DEFAULT_OPTIONS.includeFiles,
        includeRoot: options.includeRoot ?? DEFAULT_OPTIONS.includeRoot,
        respectGitignore: options.respectGitignore ?? DEFAULT_OPTIONS.respectGitignore,
        sortOrder: options.sortOrder ?? DEFAULT_OPTIONS.sortOrder,
        rootName: options.rootName
    };
}

function normalizeLimit(value: number | undefined, fallback: number): number {
    if (value === undefined || !Number.isFinite(value)) {
        return fallback;
    }

    if (value < 0) {
        return value === -1 ? -1 : fallback;
    }

    return Math.floor(value);
}

const MAX_IGNORE_BYTES = 1024 * 1024;
const MAX_TREE_DEPTH = 256;

async function directoryRules<TLocation>(
    directory: TLocation,
    fileSystem: TreeFileSystem<TLocation>,
    entries: TreeEntry[],
    relativePath: string,
    state: TraversalState,
    parent?: IgnoreScope
): Promise<IgnoreScope | undefined> {
    if (!entries.some(entry => entry.name === '.gitignore' && entry.type === 'file' && isSafeEntry(entry))) {
        return parent;
    }
    const file = fileSystem.joinPath(directory, '.gitignore');
    try {
        const info = await fileSystem.stat?.(file);
        throwIfCancelled(state.control);
        if (info && (info.isSymbolicLink || !info.isFile)) {
            return parent;
        }
        if (info && state.ignoreBytes + info.size > MAX_IGNORE_BYTES) {
            throw new Error();
        }
        const bytes = await fileSystem.readFile(file);
        throwIfCancelled(state.control);
        state.ignoreBytes += bytes.byteLength;
        if (state.ignoreBytes > MAX_IGNORE_BYTES) {
            throw new Error();
        }
        const patterns = new TextDecoder().decode(bytes).split(/\r?\n/);
        return new IgnoreScope(patterns, relativePath ? relativePath + '/' : '', parent);
    } catch {
        throwIfCancelled(state.control);
        throw new Error('Cannot apply .gitignore rules. Check permissions and the combined 1 MiB rules limit.');
    }
}

async function readTreeNodes<TLocation>(
    directoryLocation: TLocation,
    fileSystem: TreeFileSystem<TLocation>,
    options: NormalizedTreeOptions,
    state: TraversalState,
    currentDepth = 1,
    relativeDirectoryPath = '',
    inheritedRules?: IgnoreScope
): Promise<ReadResult> {
    throwIfCancelled(state.control);
    if (options.maxDepth >= 0 && currentDepth > options.maxDepth) {
        return { nodes: [] };
    }
    if (currentDepth > MAX_TREE_DEPTH) {
        throw new Error('Tree is too deep. Set copyProjectTree.maxDepth to 256 or less.');
    }
    let entries: TreeEntry[];
    try {
        entries = await fileSystem.readDirectory(directoryLocation);
    } catch {
        throwIfCancelled(state.control);
        return { nodes: [], error: 'unreadable' };
    }
    throwIfCancelled(state.control);
    const rules = options.respectGitignore
        ? await directoryRules(directoryLocation, fileSystem, entries, relativeDirectoryPath, state, inheritedRules)
        : undefined;
    const nodes: TreeNode[] = [];
    for (const entry of sortEntries(entries, options.sortOrder)) {
        if (++state.visited % PROGRESS_REPORT_INTERVAL === 0) {
            await yieldToEventLoop();
        }
        throwIfCancelled(state.control);
        if (!isSafeEntry(entry) || (!options.includeFiles && entry.type === 'file') ||
            (!options.includeHidden && entry.name.startsWith('.')) || options.excludedNames.has(entry.name) ||
            (options.excludeSensitive && isSensitiveName(entry.name))) {
            continue;
        }
        const relativePath = relativeDirectoryPath ? relativeDirectoryPath + '/' + entry.name : entry.name;
        const matchPath = entry.type === 'directory' ? relativePath + '/' : relativePath;
        // Project negations may re-include project exclusions, never user exclusions.
        if (state.custom.ignores(matchPath) || rules?.ignores(matchPath)) {
            continue;
        }
        recordScannedEntry(state, relativePath, options.maxEntries);
        throwIfCancelled(state.control);
        const node: TreeNode = { name: entry.name, path: relativePath, type: entry.type };
        if (entry.type === 'directory') {
            const result = await readTreeNodes(fileSystem.joinPath(directoryLocation, entry.name),
                fileSystem, options, state, currentDepth + 1, relativePath, rules);
            node.children = result.nodes;
            if (result.error) {
                node.error = result.error;
            } else if (!result.nodes.length && (state.custom.collapseEmpty(relativePath) || rules?.collapseEmpty(relativePath))) {
                continue;
            }
        }
        nodes.push(node);
    }
    return { nodes };
}

function sortEntries(entries: TreeEntry[], sortOrder: SortOrder): TreeEntry[] {
    return [...entries].sort((a, b) => {
        if (sortOrder === 'foldersFirst' && a.type !== b.type) {
            return a.type === 'directory' ? -1 : 1;
        }

        const primaryComparison = stableCollator.compare(a.name, b.name);

        if (primaryComparison !== 0) {
            return primaryComparison;
        }

        return compareCodePoints(a.name, b.name);
    });
}

function compareCodePoints(a: string, b: string): number {
    if (a === b) {
        return 0;
    }

    return a < b ? -1 : 1;
}

function recordScannedEntry(state: TraversalState, currentPath: string, maxEntries: number) {
    state.entriesScanned += 1;

    if (maxEntries >= 0 && state.entriesScanned > maxEntries) {
        throw new TreeEntryLimitError(maxEntries);
    }

    reportProgress(state, currentPath);
}

function reportProgress(state: TraversalState, currentPath: string, force: boolean = false) {
    if (!state.control.onProgress) {
        return;
    }

    if (!force && state.entriesScanned - state.lastReportedCount < PROGRESS_REPORT_INTERVAL) {
        return;
    }

    state.lastReportedCount = state.entriesScanned;
    state.control.onProgress({
        entriesScanned: state.entriesScanned,
        currentPath
    });
}

function throwIfCancelled(control: TreeGenerationControl) {
    if (control.isCancellationRequested?.()) {
        throw new TreeGenerationCancelledError();
    }
}

function yieldToEventLoop(): Promise<void> {
    return new Promise(resolve => setImmediate(resolve));
}
