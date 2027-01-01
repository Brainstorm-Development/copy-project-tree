const { mkdtempSync, rmSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { spawnSync } = require('node:child_process');

const profile = mkdtempSync(join(tmpdir(), 'copy-tree-host-'));
const successFile = join(profile, 'passed');
try {
    const { error, status } = spawnSync(process.env.VSCODE_BIN || 'code', [
        '--user-data-dir=' + join(profile, 'data'),
        '--extensions-dir=' + join(profile, 'extensions'),
        '--extensionDevelopmentPath=' + resolve(__dirname, '..'),
        '--extensionTestsPath=' + resolve(__dirname, '../out/test/host.js'),
        '--disable-extensions', '--disable-updates', '--skip-welcome', '--skip-release-notes',
        '--new-window', '--wait'
    ], { stdio: 'inherit', timeout: 90000, env: { ...process.env, CPT_HOST_CHECK: successFile } });
    if (error) {
        throw error;
    }
    if (!existsSync(successFile)) {
        throw new Error('VS Code did not confirm the integration tests passed.');
    }
    process.exitCode = status ?? 1;
} finally {
    rmSync(profile, { recursive: true, force: true });
}
