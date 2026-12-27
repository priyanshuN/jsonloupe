// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import packageText from '../../package.json?raw';
import readme from '../../claude-plugin/README.md?raw';
import skill from '../../claude-plugin/skills/json-files/SKILL.md?raw';
import buildSource from '../../scripts/build-plugin.mjs?raw';
import type { PackageFacts } from './extension';
import { MAX_PLUGIN_FILE_BYTES, PLUGIN_ENTRY, pluginManifest, pluginServers } from './plugin';
import { TOOLS } from './tools';

// The rules are Anthropic's: https://claude.com/docs/plugins/pre-submission-checklist

const pkg = JSON.parse(packageText) as PackageFacts;
const tools = TOOLS.map((tool) => tool.name);

describe('the plugin manifest', () => {
  it('has the package\'s version, which is what offers people an update', () => {
    expect(pluginManifest(pkg)).toMatchObject({ name: 'jsonloupe', version: pkg.version, license: 'MIT' });
  });

  it('starts a file inside the plugin, with node and nothing in between', () => {
    expect(pluginServers().mcpServers.jsonloupe).toEqual({
      command: 'node',
      args: [`\${CLAUDE_PLUGIN_ROOT}/${PLUGIN_ENTRY}`],
    });
    expect(PLUGIN_ENTRY).not.toMatch(/^bin\/|\.\./);
  });
});

describe('the plugin\'s prose', () => {
  it('names every tool in the README, and only real ones in the skill', () => {
    for (const tool of tools) expect(readme).toContain(`\`${tool}\``);
    const named = [...skill.matchAll(/`([a-z]+_[a-z]+)`/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(5);
    for (const name of named) expect(tools).toContain(name);
  });

  it('has a skill whose name is its folder\'s', () => {
    expect(skill).toMatch(/^---\nname: json-files\ndescription: .{40,1024}\n---\n/);
  });

  it('gives the examples, the disclosure and the contact the directory asks for', () => {
    expect(readme.match(/^- "/gm)?.length).toBeGreaterThanOrEqual(3);
    expect(readme).toContain('- **Sends:** nothing.');
    expect(readme).toContain('security@jsonloupe.dev');
  });
});

describe('the plugin build', () => {
  it('ships source a reviewer can read, and fails when a file outgrows the automatic checks', () => {
    expect(MAX_PLUGIN_FILE_BYTES).toBe(262_144);
    expect(buildSource).toContain('minify: false');
    expect(buildSource).toContain('size >= MAX_PLUGIN_FILE_BYTES');
    expect(buildSource).toContain("join(root, 'src/mcp/zstd-native.ts')");
  });
});
