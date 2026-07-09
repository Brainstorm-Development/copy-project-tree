import * as fs from 'fs';
import * as path from 'path';
import ignore = require('ignore');

export type OutputFormat = 'plain' | 'markdown' | 'json';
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
    includeHidden?: boolean;
    includeFiles?: boolean;
    includeRoot?: boolean;
    respectGitignore?: boolean;
    sortOrder?: SortOrder;
    rootName?: string;
}

export interface TreeEntry {
    name: string;
    type: TreeNodeType;
}

export interface TreeFileSystem<TLocation> {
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

interface IgnoreRules {
    matcher: ignore.Ignore;
    collapsePatterns: string[];
}

interface TraversalState {
    entriesScanned: number;
    lastReportedCount: number;
    control: TreeGenerationControl;
    ignoreRules: IgnoreRules;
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
    async readDirectory(location) {
        const entries = await fs.promises.readdir(location, { withFileTypes: true });
        return entries.map(entry => ({
            name: entry.name,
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
    const normalizedOptions = normalizeOptions(options);
    const state: TraversalState = {
        entriesScanned: 0,
        lastReportedCount: 0,
        control,
        ignoreRules: await loadIgnoreRules(rootLocation, fileSystem, normalizedOptions)
    };
    const readResult = await readTreeNodes(
        rootLocation,
        fileSystem,
        normalizedOptions,
        state
    );

    if (readResult.error) {
        throw new Error(`Unable to read "${fileSystem.displayPath(rootLocation)}": ${readResult.error}`);
    }

    reportProgress(state, '', true);

    const rootNode: TreeNode = {
        name: normalizedOptions.rootName ?? rootName,
        path: '',
        type: 'directory',
        children: readResult.nodes
    };

    return formatTree(rootNode, outputFormat, normalizedOptions.includeRoot);
}

function normalizeOptions(options: TreeOptions): NormalizedTreeOptions {
    return {
        excludedNames: new Set(options.excludedNames ?? []),
        excludedPatterns: options.excludedPatterns ?? DEFAULT_OPTIONS.excludedPatterns,
        maxDepth: normalizeLimit(options.maxDepth, DEFAULT_OPTIONS.maxDepth),
        maxEntries: normalizeLimit(options.maxEntries, DEFAULT_OPTIONS.maxEntries),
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
        return -1;
    }

    return Math.floor(value);
}

async function loadIgnoreRules<TLocation>(
    rootLocation: TLocation,
    fileSystem: TreeFileSystem<TLocation>,
    options: NormalizedTreeOptions
): Promise<IgnoreRules> {
    const matcher = ignore();
    const collapsePatterns = [...options.excludedPatterns];

    matcher.add(options.excludedPatterns);

    if (options.respectGitignore) {
        try {
            const contents = await fileSystem.readFile(fileSystem.joinPath(rootLocation, '.gitignore'));
            const gitignoreContents = new TextDecoder().decode(contents);
            matcher.add(gitignoreContents);
            collapsePatterns.push(...gitignoreContents.split(/\r?\n/));
        } catch {
            // A project does not need to contain a readable .gitignore file.
        }
    }

    return { matcher, collapsePatterns };
}

async function readTreeNodes<TLocation>(
    directoryLocation: TLocation,
    fileSystem: TreeFileSystem<TLocation>,
    options: NormalizedTreeOptions,
    state: TraversalState,
    currentDepth: number = 1,
    relativeDirectoryPath: string = ''
): Promise<ReadResult> {
    throwIfCancelled(state.control);

    if (options.maxDepth === 0 || (options.maxDepth > 0 && currentDepth > options.maxDepth)) {
        return { nodes: [] };
    }

    let entries: TreeEntry[];

    try {
        entries = await fileSystem.readDirectory(directoryLocation);
    } catch (error) {
        return { nodes: [], error: getErrorMessage(error) };
    }

    const nodes: TreeNode[] = [];

    for (const entry of sortEntries(entries, options.sortOrder)) {
        throwIfCancelled(state.control);

        const relativePath = joinPathSegments(relativeDirectoryPath, entry.name);

        if (shouldIncludeEntry(entry, relativePath, options, state.ignoreRules.matcher)) {
            recordScannedEntry(state, relativePath, options.maxEntries);

            if (state.entriesScanned % PROGRESS_REPORT_INTERVAL === 0) {
                await yieldToEventLoop();
                throwIfCancelled(state.control);
            }

            const node = await createTreeNode(
                entry,
                directoryLocation,
                fileSystem,
                options,
                state,
                currentDepth,
                relativePath
            );

            if (node) {
                nodes.push(node);
            }
        }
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

function shouldIncludeEntry(
    entry: TreeEntry,
    relativePath: string,
    options: NormalizedTreeOptions,
    ignoreMatcher: ignore.Ignore
): boolean {
    if (entry.type !== 'directory' && !options.includeFiles) {
        return false;
    }

    if (!options.includeHidden && entry.name.startsWith('.')) {
        return false;
    }

    if (options.excludedNames.has(entry.name)) {
        return false;
    }

    const ignorePath = entry.type === 'directory' ? `${relativePath}/` : relativePath;
    return !ignoreMatcher.ignores(ignorePath);
}

async function createTreeNode<TLocation>(
    entry: TreeEntry,
    directoryLocation: TLocation,
    fileSystem: TreeFileSystem<TLocation>,
    options: NormalizedTreeOptions,
    state: TraversalState,
    currentDepth: number,
    relativePath: string
): Promise<TreeNode | undefined> {
    const node: TreeNode = {
        name: entry.name,
        path: relativePath,
        type: entry.type
    };

    if (entry.type === 'directory') {
        const childResult = await readTreeNodes(
            fileSystem.joinPath(directoryLocation, entry.name),
            fileSystem,
            options,
            state,
            currentDepth + 1,
            relativePath
        );
        node.children = childResult.nodes;

        if (childResult.error) {
            node.error = childResult.error;
        } else if (node.children.length === 0 && shouldCollapseIgnoredDirectory(
            relativePath,
            state.ignoreRules.collapsePatterns
        )) {
            return undefined;
        }
    }

    return node;
}

function shouldCollapseIgnoredDirectory(relativePath: string, patterns: string[]): boolean {
    return patterns.some(rawPattern => {
        const pattern = rawPattern.trim().replace(/\\/g, '/').replace(/^\/+/, '');

        if (!pattern || pattern.startsWith('#') || pattern.startsWith('!') || !pattern.endsWith('/**')) {
            return false;
        }

        return pattern.slice(0, -3).replace(/\/$/, '') === relativePath;
    });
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

function formatTree(rootNode: TreeNode, outputFormat: OutputFormat, includeRoot: boolean): string {
    if (outputFormat === 'markdown') {
        return includeRoot ? formatMarkdownNodes([rootNode]) : formatMarkdownNodes(rootNode.children ?? []);
    }

    if (outputFormat === 'json') {
        return `${JSON.stringify(rootNode, null, 2)}\n`;
    }

    if (includeRoot) {
        return `${formatNodeLabel(rootNode)}\n${formatPlainNodes(rootNode.children ?? [])}`;
    }

    return formatPlainNodes(rootNode.children ?? []);
}

function formatPlainNodes(nodes: TreeNode[], prefix: string = ''): string {
    return nodes
        .map((node, index) => {
            const isLast = index === nodes.length - 1;
            const branch = isLast ? '└── ' : '├── ';
            const subPrefix = isLast ? '    ' : '│   ';
            const children = node.children ? formatPlainNodes(node.children, prefix + subPrefix) : '';

            return `${prefix}${branch}${formatNodeLabel(node)}\n${children}`;
        })
        .join('');
}

function formatMarkdownNodes(nodes: TreeNode[], level: number = 0): string {
    return nodes
        .map(node => {
            const indent = '  '.repeat(level);
            const children = node.children ? formatMarkdownNodes(node.children, level + 1) : '';

            return `${indent}- ${formatNodeLabel(node)}\n${children}`;
        })
        .join('');
}

function formatNodeLabel(node: TreeNode): string {
    const suffix = node.type === 'directory' ? '/' : '';
    const error = node.error ? ` [error: ${node.error}]` : '';

    return `${node.name}${suffix}${error}`;
}

function joinPathSegments(...segments: string[]): string {
    return segments.filter(Boolean).join('/');
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
