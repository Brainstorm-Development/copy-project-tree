import * as path from 'path';
import * as vscode from 'vscode';
import { prepareContext, contextFailure } from './aiCommand';
import { isSensitiveName } from './filters';
import { DEFAULT_MAX_OUTPUT_BYTES, formatTrees, visibleName } from './format';
import {
    defaultExcludeFolders,
    outputFormats,
    outputLimit,
    scanTrees,
    TreeRoot,
    OutputFormat,
    SortOrder,
    TreeFileSystem,
    TreeGenerationCancelledError
} from './treeGenerator';

import { showPreview, stats } from './preview';
import { ExtensionSettings, managePresets, withActivePreset } from './presets';

let presetState: vscode.Memento | undefined;

export function initializePresets(state: vscode.Memento) {
    presetState = state;
}

export async function choosePreset() {
    if (presetState) {
        await managePresets(vscode, presetState, getExtensionSettings());
    }
}

const SORT_ORDERS: SortOrder[] = ['foldersFirst', 'alphabetical'];

export const vscodeFileSystem: TreeFileSystem<vscode.Uri> = {
    async stat(location) {
        const { type, size } = await vscode.workspace.fs.stat(location);
        return {
            isSymbolicLink: !!(type & vscode.FileType.SymbolicLink),
            isFile: !!(type & vscode.FileType.File),
            size
        };
    },
    async readDirectory(location) {
        const entries = await vscode.workspace.fs.readDirectory(location);

        return entries.map(([name, type]) => ({
            name,
            isSymbolicLink: !!(type & vscode.FileType.SymbolicLink),
            type: type & vscode.FileType.Directory ? 'directory' : 'file'
        }));
    },
    async readFile(location) {
        return vscode.workspace.fs.readFile(location);
    },
    joinPath: (location, name) => vscode.Uri.joinPath(location, name),
    displayPath: formatUri
};

export async function copyForAI() {
    try {
        const folder = await pickWorkspaceFolder();
        if (folder) {
            await prepareContext(vscode, folder, vscodeFileSystem, getExtensionSettings(folder.uri).treeOptions);
        }
    } catch (error) {
        contextFailure(vscode, error);
    }
}

export async function copyProjectTree() {
    const folder = await pickWorkspaceFolder();
    if (folder) {
        await exportTrees([{ location: folder.uri, name: folder.name }], 'project_tree', false);
    }
}

export async function copyFolderTree(resourceUri?: vscode.Uri, selection?: vscode.Uri[]) {
    await exportFolders(resourceUri, selection, false);
}

export async function previewTree(resourceUri?: vscode.Uri, selection?: vscode.Uri[]) {
    if (resourceUri || !vscode.workspace.workspaceFolders?.length) {
        await exportFolders(resourceUri, selection, true);
        return;
    }
    const folder = await pickWorkspaceFolder();
    if (folder) {
        await exportTrees([{ location: folder.uri, name: folder.name }], 'project_tree', true);
    }
}

async function exportFolders(resourceUri: vscode.Uri | undefined, selection: vscode.Uri[] | undefined, preview: boolean) {
    const uris = selection?.length ? selection : resourceUri ? [resourceUri] : await pickFolderUris();
    if (!uris?.length) {
        return;
    }
    const unique = [...new Map(uris.map(uri => [uri.toString(), uri])).values()];
    const roots = unique.map(location => ({ location, name: getUriName(location) }));
    const name = roots.length === 1 ? sanitizeFileBaseName(roots[0].name) + '_tree' : 'folders_tree';
    await exportTrees(roots, name, preview);
}

async function exportTrees(roots: TreeRoot<vscode.Uri>[], fileBaseName: string, preview: boolean) {
    try {
        const first = roots[0].location;
        const settings = withActivePreset(getExtensionSettings(first), presetState);
        if (settings.treeOptions.excludeSensitive && roots.some(root => isSensitiveName(getUriName(root.location)))) {
            throw new Error('A selected folder matches a sensitive name. Check copyProjectTree.excludeSensitive.');
        }
        let token: vscode.CancellationToken | undefined;
        const trees = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: roots.length === 1 ? `Generating tree for ${visibleName(roots[0].name)}` : `Scanning ${roots.length} folders`,
            cancellable: true
        }, async (progress, cancellationToken) => {
            token = cancellationToken;
            return scanTrees(roots, vscodeFileSystem, settings.treeOptions, {
                isCancellationRequested: () => cancellationToken.isCancellationRequested,
                onProgress: ({ entriesScanned, currentPath }) => {
                    const pathLabel = currentPath ? ' · ' + visibleName(currentPath) : '';
                    progress.report({ message: `${entriesScanned.toLocaleString()} entries${pathLabel}` });
                }
            });
        });
        if (token?.isCancellationRequested) {
            throw new TreeGenerationCancelledError();
        }
        const selection = preview
            ? await showPreview(vscode, trees, settings.outputFormat, settings.copyToFile)
            : { roots: trees, format: settings.outputFormat };
        if (!selection) {
            return;
        }
        const text = formatTrees(selection.roots, selection.format,
            roots.length > 1 || !!settings.treeOptions.includeRoot, outputLimit(settings.treeOptions));
        if (preview && !text) {
            void vscode.window.showInformationMessage('No entries selected for export.');
            return;
        }
        await writeTreeStructure(text, fileBaseName, first, { ...settings, outputFormat: selection.format },
            stats(selection.roots), token);
    } catch (error) {
        if (error instanceof TreeGenerationCancelledError) {
            void vscode.window.showInformationMessage('Tree generation cancelled.');
            return;
        }
        void vscode.window.showErrorMessage(`Unable to copy tree structure: ${getErrorMessage(error)}`);
    }
}

function getExtensionSettings(resource?: vscode.Uri): ExtensionSettings {
    const configuration = vscode.workspace.getConfiguration('copyProjectTree', resource);
    const outputFormat = getAllowedValue(
        configuration.get<string>('outputFormat'),
        outputFormats,
        'plain'
    );

    return {
        copyToFile: configuration.get<boolean>('copyToFile') ?? false,
        outputFormat,
        treeOptions: {
            excludedNames: getExclusionList(configuration),
            excludedPatterns: configuration.get<string[]>('excludedPatterns') ?? [],
            maxDepth: configuration.get<number>('maxDepth') ?? -1,
            excludeSensitive: configuration.get<boolean>('excludeSensitive') ?? true,
            maxOutputBytes: configuration.get<number>('maxOutputBytes') ?? DEFAULT_MAX_OUTPUT_BYTES,
            maxEntries: configuration.get<number>('maxEntries') ?? 100_000,
            includeHidden: configuration.get<boolean>('includeHidden') ?? false,
            includeFiles: configuration.get<boolean>('includeFiles') ?? true,
            includeRoot: configuration.get<boolean>('includeRoot') ?? false,
            respectGitignore: configuration.get<boolean>('respectGitignore') ?? true,
            sortOrder: getAllowedValue(
                configuration.get<string>('sortOrder'),
                SORT_ORDERS,
                'foldersFirst'
            )
        }
    };
}

function getExclusionList(configuration: vscode.WorkspaceConfiguration): string[] {
    const userExcludedFolders = configuration.get<string[]>('excludedFolders') ?? [];
    const useDefaultExclusions = configuration.get<boolean>('useDefaultExclusions') ?? true;
    const exclusions = useDefaultExclusions
        ? [...defaultExcludeFolders, ...userExcludedFolders]
        : userExcludedFolders;

    return [...new Set(exclusions)];
}

async function writeTreeStructure(
    treeStructure: string,
    fileBaseName: string,
    defaultSaveFolder: vscode.Uri,
    settings: ExtensionSettings,
    summary: string,
    token?: vscode.CancellationToken
) {
    if (settings.copyToFile) {
        const uri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.joinPath(
                defaultSaveFolder,
                `${fileBaseName}.${getFileExtension(settings.outputFormat)}`
            ),
            filters: getFileFilters(settings.outputFormat)
        });

        if (!uri) {
            return;
        }

        try {
            const info = await vscode.workspace.fs.stat(uri);
            if (info.type & vscode.FileType.SymbolicLink) {
                throw new Error('Choose a save location that is not a symbolic link.');
            }
        } catch (error) {
            if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
                throw error;
            }
        }
        if (token?.isCancellationRequested) {
            throw new TreeGenerationCancelledError();
        }
        await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(treeStructure));
        void vscode.window.showInformationMessage(`Saved ${summary} to ${formatUri(uri)}`);
        return;
    }

    if (token?.isCancellationRequested) {
        throw new TreeGenerationCancelledError();
    }
    await vscode.env.clipboard.writeText(treeStructure);
    void vscode.window.showInformationMessage(`Copied ${summary} to clipboard.`);
}

async function pickWorkspaceFolder(): Promise<vscode.WorkspaceFolder | undefined> {
    const workspaceFolders = vscode.workspace.workspaceFolders;

    if (!workspaceFolders?.length) {
        void vscode.window.showErrorMessage('No project is open.');
        return undefined;
    }

    if (workspaceFolders.length === 1) {
        return workspaceFolders[0];
    }

    const selection = await vscode.window.showQuickPick(
        workspaceFolders.map(workspaceFolder => ({
            label: workspaceFolder.name,
            description: formatUri(workspaceFolder.uri),
            workspaceFolder
        })),
        { placeHolder: 'Select workspace folder to copy' }
    );

    return selection?.workspaceFolder;
}

async function pickFolderUris(): Promise<vscode.Uri[] | undefined> {
    const defaultUri = vscode.workspace.workspaceFolders?.[0]?.uri;
    return vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: true,
        defaultUri,
        openLabel: 'Select Folders'
    });
}

function getUriName(uri: vscode.Uri): string {
    const normalizedPath = uri.path.replace(/\/+$/, '');
    return path.posix.basename(normalizedPath) || uri.authority || 'root';
}

function sanitizeFileBaseName(value: string): string {
    return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_');
}

function formatUri(uri: vscode.Uri): string {
    return uri.scheme === 'file' ? uri.fsPath : uri.with({ query: '', fragment: '' }).toString(true);
}

function getFileExtension(outputFormat: OutputFormat): string {
    if (outputFormat === 'markdown') {
        return 'md';
    }

    if (outputFormat === 'json') {
        return 'json';
    }

    return outputFormat === 'mermaid' ? 'mmd' : 'txt';
}

function getFileFilters(outputFormat: OutputFormat): Record<string, string[]> {
    if (outputFormat === 'markdown') {
        return { 'Markdown Files': ['md'], 'All Files': ['*'] };
    }

    if (outputFormat === 'json') {
        return { 'JSON Files': ['json'], 'All Files': ['*'] };
    }

    if (outputFormat === 'mermaid') {
        return { 'Mermaid Files': ['mmd'], 'All Files': ['*'] };
    }

    return { 'Text Files': ['txt'], 'All Files': ['*'] };
}

function getAllowedValue<T extends string>(value: string | undefined, allowedValues: readonly T[], fallback: T): T {
    if (value && allowedValues.includes(value as T)) {
        return value as T;
    }

    return fallback;
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
