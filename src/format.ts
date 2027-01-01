import type { OutputFormat, TreeNode } from './treeGenerator';

export const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

export class TreeOutputLimitError extends Error {
    constructor(limit: number) {
        super(`The tree exceeds ${limit.toLocaleString('en-US')} bytes. Reduce the selection or increase copyProjectTree.maxOutputBytes.`);
        this.name = 'TreeOutputLimitError';
    }
}

export function visibleName(name: string): string {
    return name.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,
        char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function label(node: TreeNode, markdown: boolean): string {
    let name = visibleName(node.name) + (node.type === 'directory' ? '/' : '');
    if (markdown && /[\\`*_{}[\]<>#~&|!$:]|^([-+=>]|\d+[.)])(\s|$)|^\s|\s$/.test(name)) {
        const fence = '`'.repeat(1 + Math.max(0, ...(name.match(/`+/g) ?? []).map(item => item.length)));
        name = `${fence} ${name} ${fence}`;
    }
    return name + (node.error ? ' [unreadable]' : '');
}

type Append = (text: string) => void;

function writeList(nodes: TreeNode[], prefix: string, markdown: boolean, append: Append) {
    nodes.forEach((node, index) => {
        const last = index === nodes.length - 1;
        const branch = markdown ? '- ' : last ? '└── ' : '├── ';
        append(`${prefix}${branch}${label(node, markdown)}\n`);
        if (node.children?.length) {
            writeList(node.children, prefix + (markdown ? '  ' : last ? '    ' : '│   '), markdown, append);
        }
    });
}

// Serialize one node at a time so a large JSON export cannot bypass the byte budget.
function writeJson(node: TreeNode, indent: string, append: Append) {
    const field = indent + '  ';
    append(`${indent}{\n${field}"name": ${JSON.stringify(node.name)},\n`);
    append(`${field}"path": ${JSON.stringify(node.path)},\n${field}"type": "${node.type}"`);
    if (node.children) {
        append(`,\n${field}"children": [`);
        node.children.forEach((child, index) => {
            append(index ? ',\n' : '\n');
            writeJson(child, field + '  ', append);
        });
        append(node.children.length ? `\n${field}]` : ']');
    }
    if (node.error) {
        append(`,\n${field}"error": "unreadable"`);
    }
    append(`\n${indent}}`);
}

function writeMermaid(roots: TreeNode[], append: Append) {
    append('flowchart TD\n');
    let index = 0;
    function visit(node: TreeNode, parent?: string) {
        const id = 'n' + index++;
        // Identifiers are generated. Encode syntax and HTML as Mermaid numeric entities.
        const name = label(node, false).replace(/[^\p{L}\p{N} ._/-]/gu, char => `#${char.codePointAt(0)};`);
        const shape = node.type === 'directory' ? `("${name}")` : `["${name}"]`;
        append(`  ${parent ? parent + ' --> ' : ''}${id}${shape}\n`);
        node.children?.forEach(child => visit(child, id));
    }
    roots.forEach(root => visit(root));
}

export function formatTrees(roots: TreeNode[], format: OutputFormat, includeRoot: boolean, limit = DEFAULT_MAX_OUTPUT_BYTES): string {
    const chunks: string[] = [];
    let bytes = 0;
    const append = (text: string) => {
        bytes += Buffer.byteLength(text, 'utf8');
        if (bytes > limit) {
            throw new TreeOutputLimitError(limit);
        }
        chunks.push(text);
    };

    const multiple = roots.length !== 1;
    if (format === 'mermaid') {
        writeMermaid(roots, append);
    } else if (format === 'json') {
        if (multiple) {
            append('[\n');
        }
        roots.forEach((root, index) => {
            if (index) {
                append(',\n');
            }
            writeJson(root, multiple ? '  ' : '', append);
        });
        append(multiple ? '\n]\n' : '\n');
    } else if (format === 'markdown') {
        writeList(includeRoot || multiple ? roots : roots[0].children ?? [], '', true, append);
    } else {
        roots.forEach((root, index) => {
            if (index) {
                append('\n');
            }
            if (includeRoot || multiple) {
                append(label(root, false) + '\n');
            }
            writeList(root.children ?? [], '', false, append);
        });
    }
    return chunks.join('');
}
