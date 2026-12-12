// Journey harness — milestone demo & deploy agent.
// Responsibility: at the end of every milestone, build the client + server,
// produce runnable artifacts, and present the result so the user can see it
// and provide feedback before the next milestone begins.
// This keeps the harness autonomous: it builds and reports, never pauses
// waiting for permission to build or show.

import * as fs from 'fs';
import * as path from 'path';

export interface MilestoneResult {
  milestone: string;
  branch: string;
  clientBuildOk: boolean;
  serverBuildOk: boolean;
  clientDistDir: string;
  serverBinary: string | null;
  viewInstructions: string[];
  notes: string[];
}

export class MilestoneDemoAgent {
  private repoRoot: string;

  constructor(repoRoot: string) {
    this.repoRoot = repoRoot;
  }

  async demoMilestone(milestone: string, branch: string): Promise<MilestoneResult> {
    const notes: string[] = [];
    const viewInstructions: string[] = [];

    // --- Build client ---
    const clientDir = path.join(this.repoRoot, 'client');
    const clientBuildOk = await this.runCommand('npm', ['run', 'build'], clientDir);
    if (clientBuildOk) {
      notes.push('Client build: OK (Vite -> dist/)');
      viewInstructions.push(
        `Open the built client: serve ${path.join(clientDir, 'dist')} on any static server, e.g. npx serve dist`,
      );
    } else {
      notes.push('Client build: FAILED — see errors above');
    }

    // --- Build server ---
    const serverDir = path.join(this.repoRoot, 'server');
    const serverBuildOk = await this.runCommand('cargo', ['build', '--release'], serverDir);
    const serverBinary = path.join(serverDir, 'target', 'release', 'journey-server.exe');
    if (serverBuildOk && fs.existsSync(serverBinary)) {
      notes.push('Server build: OK (cargo build --release)');
      viewInstructions.push(
        `Run the server: ${serverBinary}  (listens on http://0.0.0.0:3030)`,
      );
    } else {
      notes.push('Server build: FAILED or binary not found at expected path');
    }

    // --- Combined run instructions ---
    viewInstructions.push(
      'Full journey experience:',
      '  1. Start the server (above).',
      '  2. Serve the client dist folder.',
      '  3. Open http://localhost:5173 in Chrome/Edge (WebGPU required).',
      '  4. Use WASD / arrow keys to steer, +/- to change speed.',
    );

    return {
      milestone,
      branch,
      clientBuildOk,
      serverBuildOk,
      clientDistDir: path.join(clientDir, 'dist'),
      serverBuildOk ? serverBinary : null,
      viewInstructions,
      notes,
    };
  }

  private async runCommand(cmd: string, args: string[], cwd: string): Promise<boolean> {
    const { execSync } = await import('child_process');
    try {
      execSync(`${cmd} ${args.join(' ')}`, { cwd, stdio: 'inherit', timeout: 180000 });
      return true;
    } catch (err) {
      console.error(`Command failed: ${cmd} ${args.join(' ')}`);
      return false;
    }
  }

  present(result: MilestoneResult): void {
    console.log('\n========================================');
    console.log(`MILESTONE DEMO: ${result.milestone}`);
    console.log(`Branch: ${result.branch}`);
    console.log('========================================');
    result.notes.forEach((n) => console.log(`  [${result.clientBuildOk && result.serverBuildOk ? 'OK' : '!'}] ${n}`));
    console.log('\nHow to view:');
    result.viewInstructions.forEach((i) => console.log(`  ${i}`));
    console.log('========================================\n');
  }
}
