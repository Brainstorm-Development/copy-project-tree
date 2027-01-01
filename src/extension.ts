import * as vscode from 'vscode';
import { choosePreset, copyForAI, copyProjectTree, copyFolderTree, initializePresets, previewTree } from './commands';

const commandHandlers = [
    ['copyProjectTree.copyProjectTree', copyProjectTree],
    ['copyProjectTree.copyFolderTree', copyFolderTree],
    ['copyProjectTree.previewTree', previewTree],
    ['copyProjectTree.choosePreset', choosePreset],
    ['copyProjectTree.copyForAI', copyForAI],
    // Keep the original command IDs working for existing keybindings and integrations.
    ['extension.copyProjectTree', copyProjectTree],
    ['extension.copyFolderTree', copyFolderTree]
] as const;

export function activate(context: vscode.ExtensionContext) {
    initializePresets(context.globalState);
    context.subscriptions.push(
        ...commandHandlers.map(([command, handler]) => vscode.commands.registerCommand(command, handler))
    );
}

export function deactivate() {}
