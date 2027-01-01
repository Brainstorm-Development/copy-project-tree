import ignore = require('ignore');
import type { TreeEntry } from './treeGenerator';

const SENSITIVE_NAMES = new Set([
    '.env', '.npmrc', '.netrc', '.pypirc', '.ssh', '.aws', '.gnupg', '.kube', '.docker',
    '.git-credentials', '.htpasswd', 'id_rsa', 'id_dsa', 'id_ed25519', 'id_ecdsa',
    'credentials', 'secrets', 'passwords', 'kubeconfig', 'service-account.json',
    'serviceaccount.json', 'google-services.json', 'googleservice-info.plist'
]);

export function isSensitiveName(name: string): boolean {
    const lower = name.toLowerCase();
    return SENSITIVE_NAMES.has(lower) || lower.startsWith('.env.') ||
        /^(credentials|secrets?|passwords?|service[-_]?account)[.-]/.test(lower) ||
        /\.(pem|p12|pfx|key|ppk|jks|keystore|kdbx)$/.test(lower);
}

export function isSafeEntry(entry: TreeEntry): boolean {
    const name = entry.name;
    return !entry.isSymbolicLink && !!name && name !== '.' && name !== '..' &&
        !name.includes('/') && !name.includes('\0') &&
        (process.platform !== 'win32' || !/[\\:]/.test(name));
}

// Scoped matchers keep anchored rules relative to the file that contains them.
export class IgnoreScope {
    private readonly matcher = ignore();
    private readonly collapsed = new Set<string>();

    constructor(patterns: string[], private readonly prefix = '', private readonly parent?: IgnoreScope) {
        this.matcher.add(patterns);
        for (const raw of patterns) {
            const pattern = raw.trim().replace(/^\/+/, '');
            if (pattern.endsWith('/**') && !/^[!#]/.test(pattern)) {
                this.collapsed.add(prefix + pattern.slice(0, -3));
            }
        }
    }

    ignores(relativePath: string): boolean {
        const match = this.matcher.test(relativePath.slice(this.prefix.length));
        if (match.ignored || match.unignored) {
            return match.ignored;
        }
        return this.parent?.ignores(relativePath) ?? false;
    }

    collapseEmpty(relativePath: string): boolean {
        return this.collapsed.has(relativePath) || (this.parent?.collapseEmpty(relativePath) ?? false);
    }
}
