import * as path from 'path';
import * as vscode from 'vscode';
import {
    defaultExcludeFolders,
    generateTreeStructureForLocation,
    OutputFormat,
    SortOrder,
    TreeFileSystem,
    TreeGenerationCancelledError,
    TreeOptions
} from './treeGenerator';

interface ExtensionSettings {
    copyToFile: boolean;
    outputFormat: OutputFormat;
    treeOptions: TreeOptions;
}

const OUTPUT_FORMATS: OutputFormat[] = ['plain', 'markdown', 'json'];
const SORT_ORDERS: SortOrder[] = ['foldersFirst', 'alphabetical'];

const vscodeFileSystem: TreeFileSystem<vscode.Uri> = {
    async readDirectory(location) {
        const entries = await vscode.workspace.fs.readDirectory(location);

        return entries.map(([name, type]) => ({
            name,
            type: type & vscode.FileType.Directory ? 'directory' : 'file'
        }));
    },
    async readFile(location) {
        return vscode.workspace.fs.readFile(location);
    },
    joinPath: (location, name) => vscode.Uri.joinPath(location, name),
    displayPath: formatUri
};

export async function copyProjectTree() {
    const workspaceFolder = await pickWorkspaceFolder();

    if (!workspaceFolder) {
        return;
    }

    await copyTreeForUri(
        workspaceFolder.uri,
        workspaceFolder.name,
        'project_tree',
        workspaceFolder.uri
    );
}

export async function copyFolderTree(resourceUri?: vscode.Uri) {
    const folderUri = resourceUri ?? (await pickFolderUri());

    if (!folderUri) {
        return;
    }

    try {
        const stat = await vscode.workspace.fs.stat(folderUri);

        if (!(stat.type & vscode.FileType.Directory)) {
            void vscode.window.showErrorMessage('Select a folder to copy its tree structure.');
            return;
        }
    } catch (error) {
        void vscode.window.showErrorMessage(`Unable to read selected folder: ${getErrorMessage(error)}`);
        return;
    }

    const folderName = getUriName(folderUri);
    await copyTreeForUri(
        folderUri,
        folderName,
        `${sanitizeFileBaseName(folderName)}_tree`,
        folderUri
    );
}

async function copyTreeForUri(
    rootUri: vscode.Uri,
    rootName: string,
    fileBaseName: string,
    defaultSaveFolder: vscode.Uri
) {
    try {
        const settings = getExtensionSettings();
        const treeStructure = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `Generating tree for ${rootName}`,
                cancellable: true
            },
            async (progress, cancellationToken) => generateTreeStructureForLocation(
                rootUri,
                rootName,
                vscodeFileSystem,
                settings.treeOptions,
                settings.outputFormat,
                {
                    isCancellationRequested: () => cancellationToken.isCancellationRequested,
                    onProgress: ({ entriesScanned, currentPath }) => {
                        const location = currentPath ? ` · ${currentPath}` : '';
                        progress.report({
                            message: `${entriesScanned.toLocaleString()} entries${location}`
                        });
                    }
                }
            )
        );

        await writeTreeStructure(treeStructure, fileBaseName, defaultSaveFolder, settings);
    } catch (error) {
        if (error instanceof TreeGenerationCancelledError) {
            void vscode.window.showInformationMessage('Tree generation cancelled.');
            return;
        }

        void vscode.window.showErrorMessage(`Unable to copy tree structure: ${getErrorMessage(error)}`);
    }
}

function getExtensionSettings(): ExtensionSettings {
    const configuration = vscode.workspace.getConfiguration('copyProjectTree');
    const outputFormat = getAllowedValue(
        configuration.get<string>('outputFormat'),
        OUTPUT_FORMATS,
        'plain'
    );

    return {
        copyToFile: configuration.get<boolean>('copyToFile') ?? false,
        outputFormat,
        treeOptions: {
            excludedNames: getExclusionList(configuration),
            excludedPatterns: configuration.get<string[]>('excludedPatterns') ?? [],
            maxDepth: configuration.get<number>('maxDepth') ?? -1,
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
    settings: ExtensionSettings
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

        await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(treeStructure));
        void vscode.window.showInformationMessage(`Tree structure saved to ${formatUri(uri)}`);
        return;
    }

    await vscode.env.clipboard.writeText(treeStructure);
    void vscode.window.showInformationMessage('Tree structure copied to clipboard.');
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

async function pickFolderUri(): Promise<vscode.Uri | undefined> {
    const defaultUri = vscode.workspace.workspaceFolders?.[0]?.uri;
    const folderUris = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri,
        openLabel: 'Copy Folder Tree'
    });

    return folderUris?.[0];
}

function getUriName(uri: vscode.Uri): string {
    const normalizedPath = uri.path.replace(/\/+$/, '');
    return path.posix.basename(normalizedPath) || uri.authority || 'root';
}

function sanitizeFileBaseName(value: string): string {
    return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_');
}

function formatUri(uri: vscode.Uri): string {
    return uri.scheme === 'file' ? uri.fsPath : uri.toString(true);
}

function getFileExtension(outputFormat: OutputFormat): string {
    if (outputFormat === 'markdown') {
        return 'md';
    }

    if (outputFormat === 'json') {
        return 'json';
    }

    return 'txt';
}

function getFileFilters(outputFormat: OutputFormat): Record<string, string[]> {
    if (outputFormat === 'markdown') {
        return { 'Markdown Files': ['md'], 'All Files': ['*'] };
    }

    if (outputFormat === 'json') {
        return { 'JSON Files': ['json'], 'All Files': ['*'] };
    }

    return { 'Text Files': ['txt'], 'All Files': ['*'] };
}

function getAllowedValue<T extends string>(value: string | undefined, allowedValues: T[], fallback: T): T {
    if (value && allowedValues.includes(value as T)) {
        return value as T;
    }

    return fallback;
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
