# GEMINI.md

This file provides guidance to Gemini CLI when working with code in this repository.

## Project Overview

This is a **multi-platform AI coding plugin** - a collection of production-ready agents, skills, hooks, commands, rules, and MCP configurations. The project provides battle-tested workflows for software development using AI coding assistants including Gemini CLI and Claude Code.

## Running Tests

```bash
# Run all tests
node tests/run-all.js

# Run individual test files
node tests/lib/utils.test.js
node tests/lib/package-manager.test.js
node tests/hooks/hooks.test.js
```

## Architecture

The project is organized into several core components:

- **agents/** - Specialized subagents for delegation (planner, code-reviewer, tdd-guide, etc.)
- **skills/** - Workflow definitions and domain knowledge (coding standards, patterns, testing)
- **commands/** - Slash commands (`.claude/commands/`) and Gemini commands (`.gemini/commands/`)
- **hooks/** - Trigger-based automations (session persistence, pre/post-tool hooks)
- **rules/** - Always-follow guidelines (security, coding style, testing requirements)
- **mcp-configs/** - MCP server configurations for external integrations
- **scripts/** - Cross-platform Node.js utilities for hooks and setup
- **tests/** - Test suite for scripts and utilities

## Key Commands (Gemini CLI)

Gemini CLI commands live in `.gemini/commands/` as TOML files and are invoked with `/`:

- `/tdd` - Test-driven development workflow
- `/plan` - Implementation planning
- `/e2e` - Generate and run E2E tests
- `/code-review` - Quality review
- `/build-fix` - Fix build errors
- `/learn` - Extract patterns from sessions

## Subagents (Experimental)

Gemini CLI supports subagents in experimental mode. To enable:

1. Add to `.gemini/settings.json`:
   ```json
   { "experimental": { "enableAgents": true } }
   ```
2. Run `node scripts/generate-gemini-config.js ~/.gemini/settings.json --enable-subagents`
   to automatically enable and install agent files.

Agent files are located in `.gemini/agents/` once installed.

## Development Notes

- Package manager detection: npm, pnpm, yarn, bun (configurable via `ECC_PACKAGE_MANAGER` env var or project config)
- Cross-platform: Windows, macOS, Linux support via Node.js scripts
- Agent format: Markdown with YAML frontmatter (name, description, tools, model, max_turns, timeout_mins)
- Skill format: Markdown with clear sections for when to use, how it works, examples
- Command format (Gemini): TOML with `prompt` and `description` fields
- Hook format: JSON in `.gemini/settings.json` under `hooks` key

## MCP Servers

MCP server configuration is in `.gemini/settings.json` under `mcpServers`. Update API keys/tokens before use:
- `GITHUB_PERSONAL_ACCESS_TOKEN` - GitHub MCP server
- `FIRECRAWL_API_KEY` - Firecrawl MCP server

## Contributing

Follow the formats in CONTRIBUTING.md:
- Agents: Markdown with frontmatter (name, description, tools, model)
- Skills: Clear sections (When to Use, How It Works, Examples)
- Commands: Markdown for Claude Code, TOML for Gemini CLI
- Hooks: JSON with matcher and hooks array

File naming: lowercase with hyphens (e.g., `python-reviewer.md`, `tdd-workflow.md`)
