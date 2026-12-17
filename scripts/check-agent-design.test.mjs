import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  auditAgentDesign,
  EVIDENCE_NOTICE,
  EXPECTED_REQUIREMENT_IDS,
  extractMarkdownRequirementIds,
} from './check-agent-design.mjs';

const SCRIPT = fileURLToPath(new URL('./check-agent-design.mjs', import.meta.url));
const digest = (value) => createHash('sha256').update(value).digest('hex');

async function fixture(t, { verified = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agent-design-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'docs'));
  await mkdir(path.join(root, 'src'));
  await mkdir(path.join(root, 'test'));
  const implementation = 'export const example = true;\n';
  const verification = '// Synthetic integrity evidence, not a behavioral test result.\n';
  await writeFile(path.join(root, 'src/task.mjs'), implementation);
  await writeFile(path.join(root, 'test/task.test.mjs'), verification);
  const markdown = [
    '# Agent design',
    '',
    '| ID | Requirement |',
    '| --- | --- |',
    ...EXPECTED_REQUIREMENT_IDS.map((id) => `| ${id} | Requirement ${id} |`),
    '',
  ].join('\n');
  await writeFile(path.join(root, 'docs/agent-design.md'), markdown);
  const manifest = {
    schemaVersion: 1,
    designVersion: '2026-12-04.1',
    designSha256: digest(markdown),
    requirements: EXPECTED_REQUIREMENT_IDS.map((id) => ({
      id,
      title: `Requirement ${id}`,
      area: id[0],
      acceptance: `Demonstrate requirement ${id} with relevant behavioral checks.`,
      status: verified ? 'VERIFIED' : 'TODO',
      ...(verified
        ? {
            implementation: [
              {
                path: 'src/task.mjs',
                sha256: digest(implementation),
                summary: 'Synthetic implementation fixture.',
              },
            ],
            verification: [
              {
                path: 'test/task.test.mjs',
                sha256: digest(verification),
                summary: 'Synthetic verification fixture.',
              },
            ],
          }
        : {}),
    })),
  };
  async function save() {
    await writeFile(
      path.join(root, 'docs/agent-requirements.json'),
      JSON.stringify(manifest, null, 2),
    );
  }
  async function changeMarkdown(content, { refreshHash = true } = {}) {
    await writeFile(path.join(root, 'docs/agent-design.md'), content);
    if (refreshHash) {
      manifest.designSha256 = digest(content);
    }
    await save();
  }
  await save();
  return { root, manifest, markdown, save, changeMarkdown };
}

function run(root, ...args) {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', root, ...args], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  return result;
}

function hasError(report, code) {
  assert.equal(report.valid, false);
  assert.equal(report.complete, false);
  assert.equal(report.exitCode, 2);
  assert.ok(
    report.errors.some((error) => error.code === code),
    JSON.stringify(report.errors),
  );
}

test('expected requirement groups contain exactly 117 distinct IDs', () => {
  assert.equal(EXPECTED_REQUIREMENT_IDS.length, 117);
  assert.equal(new Set(EXPECTED_REQUIREMENT_IDS).size, 117);
  for (const id of [
    'T01',
    'T07',
    'A07',
    'E06',
    'U06',
    'U07',
    'U08',
    'W10',
    'G08',
    'G09',
    'F01',
    'F70',
  ]) {
    assert.ok(EXPECTED_REQUIREMENT_IDS.includes(id));
  }
});

test('audit lists all unfinished requirements and defaults evidence arrays to empty', async (t) => {
  const f = await fixture(t);
  const report = await auditAgentDesign({ root: f.root, mode: 'audit' });
  assert.equal(report.exitCode, 0);
  assert.equal(report.valid, true);
  assert.equal(report.complete, false);
  assert.equal(report.verified, 0);
  assert.equal(report.remaining, 117);
  assert.equal(report.requirements.length, 117);
  assert.deepEqual(report.requirements[0].implementation, []);
  assert.deepEqual(report.requirements[0].verification, []);
  assert.equal(report.notice, EVIDENCE_NOTICE);
  assert.equal(report.evidenceScope, 'integrity-only');
});

test('default and explicit complete modes fail unfinished work, audit exits zero', async (t) => {
  const f = await fixture(t);
  for (const args of [[], ['--complete']]) {
    const output = run(f.root, ...args, '--json');
    assert.equal(output.status, 1);
    const report = JSON.parse(output.stdout);
    assert.equal(report.complete, false);
    assert.equal(report.remaining, 117);
    assert.equal(report.mode, 'complete');
  }
  const audit = run(f.root, '--audit', '--json');
  assert.equal(audit.status, 0);
  assert.equal(JSON.parse(audit.stdout).complete, false);
  const text = run(f.root, '--audit');
  assert.equal(text.status, 0);
  assert.match(text.stdout, /remaining: 117/);
  assert.match(text.stdout, /not implementation completion/);
  for (const id of EXPECTED_REQUIREMENT_IDS) {
    assert.match(text.stdout, new RegExp(`^${id} \\[TODO\\]`, 'm'));
  }
});

test('all VERIFIED with intact evidence passes declaration completeness only', async (t) => {
  const f = await fixture(t, { verified: true });
  const result = run(f.root, '--complete', '--json');
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.complete, true);
  assert.equal(report.valid, true);
  assert.equal(report.remaining, 0);
  assert.equal(report.verified, 117);
  assert.match(report.notice, /does not execute tests or commands/);
  assert.match(report.notice, /prove implementation behavior/);
});

test('IMPLEMENTED, IN_PROGRESS, BLOCKED and TODO never count as VERIFIED', async (t) => {
  const f = await fixture(t, { verified: true });
  const states = ['IMPLEMENTED', 'IN_PROGRESS', 'BLOCKED', 'TODO'];
  for (const [index, status] of states.entries()) {
    f.manifest.requirements[index].status = status;
  }
  await f.save();
  const report = await auditAgentDesign({ root: f.root });
  assert.equal(report.valid, true);
  assert.equal(report.exitCode, 1);
  assert.equal(report.verified, EXPECTED_REQUIREMENT_IDS.length - 4);
  assert.equal(report.remaining, 4);
});

test('missing, duplicate and unexpected manifest IDs fail even audit mode', async (t) => {
  for (const kind of ['missing', 'duplicate', 'unknown']) {
    await t.test(kind, async (t) => {
      const f = await fixture(t);
      if (kind === 'missing') {
        f.manifest.requirements.pop();
      } else if (kind === 'duplicate') {
        f.manifest.requirements.push({ ...f.manifest.requirements[0] });
      } else {
        f.manifest.requirements[0].id = 'T08';
      }
      await f.save();
      const report = await auditAgentDesign({ root: f.root, mode: 'audit' });
      hasError(
        report,
        { missing: 'MISSING_ID', duplicate: 'DUPLICATE_ID', unknown: 'UNKNOWN_ID' }[kind],
      );
      if (kind === 'missing') {
        assert.ok(
          report.requirements.some((item) => item.id === 'F70' && item.status === 'MISSING'),
        );
      }
    });
  }
});

test('missing, duplicate and unexpected Markdown table IDs are rejected', async (t) => {
  for (const kind of ['missing', 'duplicate', 'unknown']) {
    await t.test(kind, async (t) => {
      const f = await fixture(t);
      let content = f.markdown;
      if (kind === 'missing') {
        content = content.replace('| F70 | Requirement F70 |\n', '');
      } else if (kind === 'duplicate') {
        content += '| T01 | Duplicate |\n';
      } else {
        content = content.replace('| T01 |', '| X01 |');
      }
      await f.changeMarkdown(content);
      hasError(
        await auditAgentDesign({ root: f.root }),
        { missing: 'MISSING_ID', duplicate: 'DUPLICATE_ID', unknown: 'UNKNOWN_ID' }[kind],
      );
    });
  }
});

test('Markdown only uses the first table cell and ignores fenced examples', () => {
  const content = [
    '| `T01` | A01 |',
    '| **A01** | Text |',
    'E01 | Text |',
    '| Description | F01 |',
    '```markdown',
    '| T01 | Ignore code example |',
    '```',
    '~~~',
    '| T02 | Ignore code example |',
    '~~~',
  ].join('\n');
  assert.deepEqual(extractMarkdownRequirementIds(content), ['T01', 'A01', 'E01']);
});

test('changed design Markdown invalidates the version hash binding', async (t) => {
  const f = await fixture(t);
  await f.changeMarkdown(`${f.markdown}\nChanged acceptance details.\n`, { refreshHash: false });
  hasError(await auditAgentDesign({ root: f.root }), 'STALE_DESIGN');
});

test('empty required fields and invalid schema values are rejected', async (t) => {
  const changes = [
    [
      'schemaVersion',
      (m) => {
        m.schemaVersion = 2;
      },
      'INVALID_SCHEMA_VERSION',
    ],
    [
      'designVersion',
      (m) => {
        m.designVersion = ' ';
      },
      'INVALID_DESIGN_VERSION',
    ],
    [
      'designSha256',
      (m) => {
        m.designSha256 = '';
      },
      'INVALID_DESIGN_HASH',
    ],
    [
      'requirements',
      (m) => {
        m.requirements = {};
      },
      'INVALID_REQUIREMENTS',
    ],
    [
      'row shape',
      (m) => {
        m.requirements[0] = null;
      },
      'INVALID_REQUIREMENT',
    ],
    [
      'status',
      (m) => {
        m.requirements[0].status = 'DONE';
      },
      'INVALID_STATUS',
    ],
    ...['id', 'title', 'area', 'acceptance'].map((field) => [
      field,
      (m) => {
        m.requirements[0][field] = ' ';
      },
      'EMPTY_REQUIREMENT_FIELD',
    ]),
  ];
  for (const [label, change, code] of changes) {
    await t.test(label, async (t) => {
      const f = await fixture(t);
      change(f.manifest);
      await f.save();
      hasError(await auditAgentDesign({ root: f.root }), code);
    });
  }
});

test('invalid JSON, absent documents and invalid root produce format exit 2', async (t) => {
  await t.test('invalid JSON', async (t) => {
    const f = await fixture(t);
    await writeFile(path.join(f.root, 'docs/agent-requirements.json'), '{bad json');
    const result = run(f.root, '--audit', '--json');
    assert.equal(result.status, 2);
    hasError(JSON.parse(result.stdout), 'INVALID_DOCUMENT');
  });
  await t.test('absent Markdown', async (t) => {
    const f = await fixture(t);
    await rm(path.join(f.root, 'docs/agent-design.md'));
    hasError(await auditAgentDesign({ root: f.root }), 'INVALID_DOCUMENT');
  });
  await t.test('absent root', async (t) => {
    const f = await fixture(t);
    hasError(await auditAgentDesign({ root: path.join(f.root, 'missing') }), 'INVALID_ROOT');
  });
});

test('VERIFIED requires both nonempty evidence arrays', async (t) => {
  for (const field of ['implementation', 'verification']) {
    for (const absent of [true, false]) {
      await t.test(`${field}: ${absent ? 'absent' : 'empty'}`, async (t) => {
        const f = await fixture(t, { verified: true });
        if (absent) {
          delete f.manifest.requirements[0][field];
        } else {
          f.manifest.requirements[0][field] = [];
        }
        await f.save();
        const report = await auditAgentDesign({ root: f.root });
        hasError(report, 'MISSING_VERIFIED_EVIDENCE');
        assert.equal(report.remaining, 1);
      });
    }
  }
});

test('malformed evidence and empty evidence fields are rejected', async (t) => {
  const changes = [
    [
      'null array',
      (r) => {
        r.implementation = null;
      },
      'INVALID_EVIDENCE',
    ],
    [
      'non-object entry',
      (r) => {
        r.implementation = ['src/task.mjs'];
      },
      'INVALID_EVIDENCE',
    ],
    [
      'empty path',
      (r) => {
        r.implementation[0].path = ' ';
      },
      'EMPTY_EVIDENCE_FIELD',
    ],
    [
      'empty summary',
      (r) => {
        r.implementation[0].summary = '';
      },
      'EMPTY_EVIDENCE_FIELD',
    ],
    [
      'invalid hash',
      (r) => {
        r.implementation[0].sha256 = '1234';
      },
      'INVALID_EVIDENCE_HASH',
    ],
  ];
  for (const [label, change, code] of changes) {
    await t.test(label, async (t) => {
      const f = await fixture(t, { verified: true });
      change(f.manifest.requirements[0]);
      await f.save();
      hasError(await auditAgentDesign({ root: f.root }), code);
    });
  }
});

test('missing files, directories and stale evidence fail closed', async (t) => {
  for (const kind of ['missing', 'directory', 'stale']) {
    await t.test(kind, async (t) => {
      const f = await fixture(t, { verified: true });
      if (kind === 'missing') {
        f.manifest.requirements[0].implementation[0].path = 'src/missing.mjs';
      } else if (kind === 'directory') {
        f.manifest.requirements[0].implementation[0].path = 'src';
      } else {
        await writeFile(path.join(f.root, 'src/task.mjs'), 'changed implementation\n');
      }
      await f.save();
      hasError(
        await auditAgentDesign({ root: f.root }),
        kind === 'stale' ? 'STALE_EVIDENCE' : 'INVALID_EVIDENCE_FILE',
      );
    });
  }
});

test('evidence is validated for TODO rows too, so stale evidence cannot hide in an unfinished row', async (t) => {
  const f = await fixture(t, { verified: true });
  f.manifest.requirements[0].status = 'TODO';
  f.manifest.requirements[0].verification[0].sha256 = '0'.repeat(64);
  await f.save();
  hasError(await auditAgentDesign({ root: f.root, mode: 'audit' }), 'STALE_EVIDENCE');
});

test('absolute, parent traversal, Windows and null-byte evidence paths are rejected', async (t) => {
  const paths = [
    '/etc/passwd',
    '../outside.mjs',
    'src/../src/task.mjs',
    'C:\\private\\config',
    'C:/private/config',
    'C:private/config',
    '..\\outside.mjs',
    'src/task.mjs\0',
  ];
  for (const unsafePath of paths) {
    await t.test(JSON.stringify(unsafePath), async (t) => {
      const f = await fixture(t, { verified: true });
      f.manifest.requirements[0].implementation[0].path = unsafePath;
      await f.save();
      hasError(await auditAgentDesign({ root: f.root }), 'INVALID_EVIDENCE_FILE');
    });
  }
});

test('file and directory symlinks cannot escape the root; internal symlinks are allowed', async (t) => {
  const f = await fixture(t, { verified: true });
  const outside = await mkdtemp(path.join(os.tmpdir(), 'agent-design-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const outsideText = 'Synthetic external evidence, not private configuration.\n';
  await writeFile(path.join(outside, 'outside.mjs'), outsideText);
  await symlink(path.join(outside, 'outside.mjs'), path.join(f.root, 'src/escape.mjs'));
  await symlink(outside, path.join(f.root, 'external-directory'));
  for (const unsafePath of ['src/escape.mjs', 'external-directory/outside.mjs']) {
    f.manifest.requirements[0].implementation[0] = {
      path: unsafePath,
      sha256: digest(outsideText),
      summary: 'Matching hash must not authorize an outside path.',
    };
    await f.save();
    const report = await auditAgentDesign({ root: f.root });
    hasError(report, 'INVALID_EVIDENCE_FILE');
    assert.ok(report.errors.some((error) => /symlink escape/.test(error.message)));
  }
  await symlink('task.mjs', path.join(f.root, 'src/internal.mjs'));
  f.manifest.requirements[0].implementation[0] = {
    path: 'src/internal.mjs',
    sha256: digest(await readFile(path.join(f.root, 'src/task.mjs'))),
    summary: 'Internal symlink remains within the root.',
  };
  await f.save();
  const report = await auditAgentDesign({ root: f.root });
  assert.equal(report.complete, true);
});

test('design document symlinks are subject to the same repository boundary', async (t) => {
  const f = await fixture(t);
  const outside = await mkdtemp(path.join(os.tmpdir(), 'agent-design-doc-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const outsideDocument = path.join(outside, 'outside.md');
  await writeFile(outsideDocument, f.markdown);
  await rm(path.join(f.root, 'docs/agent-design.md'));
  await symlink(outsideDocument, path.join(f.root, 'docs/agent-design.md'));
  hasError(await auditAgentDesign({ root: f.root }), 'INVALID_DOCUMENT');
});

test('manifest commands are never executed', async (t) => {
  const f = await fixture(t);
  const marker = path.join(f.root, 'must-not-exist');
  f.manifest.command = `touch ${marker}`;
  f.manifest.requirements[0].command = `touch ${marker}`;
  await f.save();
  const result = run(f.root, '--audit', '--json');
  assert.equal(result.status, 0);
  await assert.rejects(access(marker), { code: 'ENOENT' });
});

test('invalid CLI arguments produce exit 2, including JSON-only errors', async (t) => {
  const f = await fixture(t);
  for (const args of [
    ['--audit', '--complete'],
    ['--root'],
    ['--root', '--audit'],
    ['--unknown'],
  ]) {
    const result = run(f.root, ...args, '--json');
    assert.equal(result.status, 2);
    const report = JSON.parse(result.stdout);
    assert.equal(report.complete, false);
    assert.equal(report.errors[0].code, 'INVALID_ARGUMENT');
    assert.equal(result.stderr, '');
  }
});
