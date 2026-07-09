import * as vscode from 'vscode';
import { copyProjectTree, copyFolderTree } from './commands';

const commandHandlers = [
    ['copyProjectTree.copyProjectTree', copyProjectTree],
    ['copyProjectTree.copyFolderTree', copyFolderTree],
    // Keep the original command IDs working for existing keybindings and integrations.
    ['extension.copyProjectTree', copyProjectTree],
    ['extension.copyFolderTree', copyFolderTree]
] as const;

export function activate(context: vscode.ExtensionContext) {
    context.subscriptions.push(
        ...commandHandlers.map(([command, handler]) => vscode.commands.registerCommand(command, handler))
    );
}

export function deactivate() {}
