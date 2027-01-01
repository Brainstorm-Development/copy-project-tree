import type * as vscode from 'vscode';
import type { OutputFormat, SortOrder, TreeOptions } from './treeGenerator';

export interface ExtensionSettings {
    copyToFile: boolean;
    outputFormat: OutputFormat;
    treeOptions: TreeOptions;
}

interface Preset {
    name: string;
    format: OutputFormat;
    includeFiles: boolean;
    includeRoot: boolean;
    maxDepth: number;
    sortOrder: SortOrder;
}

interface Preferences {
    saved: Preset[];
    active?: string;
}

const KEY = 'treePresets.v1';

function preferences(state?: vscode.Memento): Preferences {
    return state?.get<Preferences>(KEY) ?? { saved: [] };
}

export function withActivePreset(settings: ExtensionSettings, state?: vscode.Memento): ExtensionSettings {
    const { saved, active } = preferences(state);
    const preset = saved.find(item => item.name === active);
    if (!preset) {
        return settings;
    }
    const { format, includeFiles, includeRoot, maxDepth, sortOrder } = preset;
    return {
        ...settings, outputFormat: format,
        treeOptions: { ...settings.treeOptions, includeFiles, includeRoot, maxDepth, sortOrder }
    };
}

export async function managePresets(api: typeof vscode, state: vscode.Memento, current: ExtensionSettings) {
    const { saved, active } = preferences(state);
    const options: Array<vscode.QuickPickItem & { action: string; preset?: Preset }> = [
        { label: 'Use VS Code settings', description: active ? '' : 'Active', action: 'reset' },
        { label: 'Save current VS Code settings as a preset', action: 'save' },
        ...saved.map(preset => ({
            label: preset.name,
            description: (active === preset.name ? 'Active · ' : '') +
                `${preset.format} · ${preset.includeFiles ? 'Files and folders' : 'Folders only'} · ${preset.maxDepth === -1 ? 'All levels' : 'Depth ' + preset.maxDepth}`,
            action: 'select', preset
        }))
    ];
    if (saved.length) {
        options.push({ label: 'Delete a preset…', action: 'delete' });
    }
    const choice = await api.window.showQuickPick(options, { title: 'Tree presets', placeHolder: 'Choose a preset for future exports' });
    if (!choice) {
        return;
    }
    let next: Preferences = { saved, active: choice.preset?.name };
    if (choice.action === 'save') {
        const name = (await api.window.showInputBox({
            title: 'Save current settings',
            prompt: 'Save format, depth, files, root and sort order. Privacy and size limits always follow Settings.',
            validateInput: value => {
                if (!value.trim() || value.trim().length > 60 || value.includes('$(')) {
                    return 'Enter a name of 1–60 characters without icon markup.';
                }
                return saved.some(p => p.name.toLowerCase() === value.trim().toLowerCase()) ? 'Choose a unique name.' : undefined;
            }
        }))?.trim();
        if (!name) {
            return;
        }
        const { includeFiles = true, includeRoot = false, maxDepth = -1, sortOrder = 'foldersFirst' } = current.treeOptions;
        const preset: Preset = { name, format: current.outputFormat, includeFiles, includeRoot, maxDepth, sortOrder };
        next = { saved: [...saved, preset], active: name };
    }
    if (choice.action === 'delete') {
        const name = await api.window.showQuickPick(saved.map(p => p.name), { title: 'Select a preset to delete' });
        if (!name) {
            return;
        }
        next = { saved: saved.filter(p => p.name !== name), active: active === name ? undefined : active };
    }
    await state.update(KEY, next);
    void api.window.showInformationMessage(next.active ? `Active tree preset: ${next.active}` : 'Using VS Code tree settings.');
}
