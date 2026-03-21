#!/usr/bin/env node
'use strict';

/**
 * Interactive Gemini CLI configuration generator.
 *
 * Usage:
 *   node scripts/generate-gemini-config.js <settings-json-path> [--enable-subagents|--no-subagents]
 *
 * Asks the user whether to enable experimental subagent support and updates
 * the target settings.json accordingly. If enabled, copies and transforms
 * agent files from agents/ to <agents-output-dir>.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const REPO_ROOT = path.join(__dirname, '..');

function parseArgs(argv) {
  const args = argv.slice(2);
  const settingsPath = args.find(a => !a.startsWith('--'));
  const enableFlag = args.includes('--enable-subagents') ? true
    : args.includes('--no-subagents') ? false
    : null;
  return { settingsPath, enableFlag };
}

async function askEnableSubagents() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(
      '\nGemini CLI supports subagents (experimental).\n' +
      'Enable subagent support? This adds experimental.enableAgents: true\n' +
      'to settings.json and installs agent files to .gemini/agents/. [y/N]: ',
      answer => {
        rl.close();
        resolve(answer.trim().toLowerCase() === 'y');
      }
    );
  });
}

/**
 * Transforms a Claude agent markdown file for Gemini CLI.
 * Adds max_turns and timeout_mins to frontmatter if absent.
 */
function transformAgentForGemini(content) {
  const frontmatterMatch = content.match(/^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n?)([\s\S]*)$/);
  if (!frontmatterMatch) return content;

  let fm = frontmatterMatch[2];
  const rest = frontmatterMatch[4];

  if (!/^max_turns:/m.test(fm)) fm += '\nmax_turns: 30';
  if (!/^timeout_mins:/m.test(fm)) fm += '\ntimeout_mins: 10';

  return `---\n${fm}\n---\n${rest}`;
}

function installAgents(agentsOutputDir) {
  const agentsSourceDir = path.join(REPO_ROOT, 'agents');
  if (!fs.existsSync(agentsSourceDir)) {
    console.warn('[generate-gemini-config] Warning: agents/ directory not found, skipping');
    return;
  }

  fs.mkdirSync(agentsOutputDir, { recursive: true });

  const files = fs.readdirSync(agentsSourceDir).filter(f => f.endsWith('.md'));
  for (const file of files) {
    const content = fs.readFileSync(path.join(agentsSourceDir, file), 'utf8');
    const transformed = transformAgentForGemini(content);
    fs.writeFileSync(path.join(agentsOutputDir, file), transformed);
  }

  console.log(`[generate-gemini-config] Installed ${files.length} agent(s) to ${agentsOutputDir}`);
}

async function main() {
  const { settingsPath, enableFlag } = parseArgs(process.argv);

  if (!settingsPath) {
    console.error('Usage: node scripts/generate-gemini-config.js <settings-json-path> [--enable-subagents|--no-subagents]');
    process.exit(1);
  }

  const absSettingsPath = path.resolve(settingsPath);
  const geminiDir = path.dirname(absSettingsPath);

  let settings = {};
  if (fs.existsSync(absSettingsPath)) {
    try {
      settings = JSON.parse(fs.readFileSync(absSettingsPath, 'utf8'));
    } catch (e) {
      console.error(`[generate-gemini-config] Failed to parse ${absSettingsPath}: ${e.message}`);
      process.exit(1);
    }
  }

  const enable = enableFlag !== null ? enableFlag : await askEnableSubagents();

  if (enable) {
    settings.experimental = { ...(settings.experimental || {}), enableAgents: true };
    const agentsOutputDir = path.join(geminiDir, 'agents');
    installAgents(agentsOutputDir);
    console.log('[generate-gemini-config] Subagent support enabled.');
  } else {
    // Remove experimental flag if previously set
    if (settings.experimental) {
      delete settings.experimental.enableAgents;
      if (Object.keys(settings.experimental).length === 0) delete settings.experimental;
    }
    console.log('[generate-gemini-config] Subagent support not enabled.');
  }

  fs.mkdirSync(geminiDir, { recursive: true });
  fs.writeFileSync(absSettingsPath, JSON.stringify(settings, null, 2) + '\n');
  console.log(`[generate-gemini-config] Updated ${absSettingsPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
