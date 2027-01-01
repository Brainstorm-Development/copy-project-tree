import type * as vscode from 'vscode';
import { buildContext, canIncludeText, ContextMode, DEFAULT_TOKENS, filePaths, MAX_FILES } from './aiContext';
import { reviewContext } from './aiReview';
import { isSensitiveName } from './filters';
import { outputLimit, scanTrees, TreeFileSystem, TreeGenerationCancelledError, TreeOptions } from './treeGenerator';

interface GitChange { uri: vscode.Uri }
interface GitState {
    indexChanges: GitChange[];
    workingTreeChanges: GitChange[];
    untrackedChanges: GitChange[];
    mergeChanges: GitChange[];
}
interface GitExtension {
    enabled: boolean;
    getAPI(version: 1): {
        getRepository(uri: vscode.Uri): { state: GitState; status(): Promise<void> } | null;
    };
}

export function changedPaths(root: vscode.Uri, state: GitState): Set<string> {
    const prefix = root.path.replace(/\/+$/, '') + '/';
    const paths = new Set<string>();
    for (const changes of [state.indexChanges, state.workingTreeChanges, state.mergeChanges, state.untrackedChanges]) {
        for (const { uri } of changes ?? []) {
            if (uri.scheme === root.scheme && uri.authority === root.authority && uri.path.startsWith(prefix)) {
                paths.add(uri.path.slice(prefix.length));
            }
        }
    }
    return paths;
}

async function gitPaths(api: typeof vscode, root: vscode.Uri): Promise<Set<string>> {
    const extension = api.extensions.getExtension<GitExtension>('vscode.git');
    const git = await extension?.activate();
    const repo = git?.enabled && git.getAPI(1).getRepository(root);
    if (!repo) {
        throw new Error('Open a Git repository and enable the built-in Git extension for this option.');
    }
    await repo.status();
    return changedPaths(root, repo.state);
}

function checkTrust(api: typeof vscode, mode: ContextMode) {
    if (mode !== 'overview' && !api.workspace.isTrusted) {
        throw new Error('File contents and Git changes are available only in trusted workspaces.');
    }
}

export async function prepareContext(api: typeof vscode, folder: vscode.WorkspaceFolder,
    fs: TreeFileSystem<vscode.Uri>, options: TreeOptions) {
    const modes: (vscode.QuickPickItem & { mode: ContextMode })[] = [
        { label: 'Project overview', description: 'Names and structure only', mode: 'overview' }
    ];
    if (api.workspace.isTrusted) {
        modes.push(
            { label: 'Choose files for review', description: 'Project paths and selected saved contents', mode: 'selected' },
            { label: 'Review Git changes', description: 'Changed paths and selected working copies', mode: 'changes' }
        );
    }
    const choice = await api.window.showQuickPick(modes, {
        title: 'Copy Project for AI · 1 of 3',
        placeHolder: api.workspace.isTrusted ? 'Choose what to prepare locally' : 'Restricted Mode · names only'
    });
    if (!choice) {
        return;
    }
    const { mode } = choice;
    const root = folder.uri;
    if (isSensitiveName(root.path.replace(/\/+$/, '').split('/').pop() ?? '')) {
        throw new Error('Choose a workspace outside sensitive folders.');
    }
    const configured = api.workspace.getConfiguration('copyProjectTree', root).get<number>('aiTokenBudget');
    const initial = configured && Number.isInteger(configured) && configured >= 512 && configured <= 128000
        ? configured : DEFAULT_TOKENS;
    const raw = await api.window.showInputBox({
        title: 'Copy Project for AI · 2 of 3',
        value: String(initial),
        prompt: 'Estimated token budget (3 UTF-8 bytes per token). Leave room for your question and the reply.',
        validateInput: value => /^\d+$/.test(value) && Number(value) >= 512 && Number(value) <= 128000
            ? undefined : 'Enter a whole number between 512 and 128,000.'
    });
    if (raw === undefined) {
        return;
    }
    const budget = Number(raw);
    checkTrust(api, mode);
    const paths = await api.window.withProgress({
        location: api.ProgressLocation.Notification, title: 'Finding eligible project files', cancellable: true
    }, async (progress, token) => {
        const changes = mode === 'changes' ? await gitPaths(api, root) : undefined;
        const [tree] = await scanTrees([{ location: root, name: folder.name }], fs, {
            ...options, excludeSensitive: true, includeFiles: true, includeHidden: false, respectGitignore: true
        }, {
            isCancellationRequested: () => token.isCancellationRequested,
            onProgress: ({ entriesScanned }) => progress.report({ message: `${entriesScanned.toLocaleString()} entries` })
        });
        return filePaths(tree, changes);
    });
    if (!paths.length) {
        void api.window.showInformationMessage(mode === 'changes'
            ? 'No eligible changed files in this folder. Deleted and excluded files are omitted.'
            : 'No eligible paths to include. Check your depth and exclusion settings.');
        return;
    }

    let selected: string[] = [];
    if (mode !== 'overview') {
        const items = paths.filter(canIncludeText).map(path => ({ label: path.replace(/\$\(/g, '\\$('), path, picked: false }));
        if (items.length) {
            const files = await api.window.showQuickPick(items, {
                title: 'Copy Project for AI · 3 of 3',
                canPickMany: true,
                placeHolder: `Choose saved contents to include (up to ${MAX_FILES}). Leave unchecked for paths only.`
            });
            if (!files) {
                return;
            }
            selected = files.map(file => file.path);
        }
    }
    checkTrust(api, mode);
    const context = await api.window.withProgress({
        location: api.ProgressLocation.Notification, title: 'Preparing local context', cancellable: true
    }, (_, token) => buildContext({
        fs, root, paths, selected, mode, budget, maxBytes: outputLimit(options),
        cancelled: () => token.isCancellationRequested || (mode !== 'overview' && !api.workspace.isTrusted)
    }));
    checkTrust(api, mode);
    reviewContext(api, context, budget);
}

export function contextFailure(api: typeof vscode, error: unknown) {
    if (error instanceof TreeGenerationCancelledError) {
        return;
    }
    void api.window.showErrorMessage(error instanceof Error ? error.message : 'Could not prepare project context.');
}
