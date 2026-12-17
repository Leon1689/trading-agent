#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REQUIREMENT_GROUPS = [
  ['T', 7],
  ['A', 7],
  ['E', 6],
  ['U', 8],
  ['W', 10],
  ['G', 9],
  ['F', 70],
];

export const EXPECTED_REQUIREMENT_IDS = Object.freeze(
  REQUIREMENT_GROUPS.flatMap(([prefix, count]) =>
    Array.from({ length: count }, (_, index) => `${prefix}${String(index + 1).padStart(2, '0')}`),
  ),
);

const EXPECTED_IDS = new Set(EXPECTED_REQUIREMENT_IDS);
const STATUSES = new Set(['TODO', 'IN_PROGRESS', 'IMPLEMENTED', 'VERIFIED', 'BLOCKED']);
const SHA256_PATTERN = /^[a-fA-F0-9]{64}$/;
const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url));

export const EVIDENCE_NOTICE =
  'This check validates requirement declarations and evidence file integrity only. ' +
  'It does not execute tests or commands, prove implementation behavior, or verify external integrations.';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function assertRelativePath(value) {
  if (!hasText(value)) {
    throw new Error('Evidence paths must be non-empty strings.');
  }
  if (
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    value.split('/').includes('..')
  ) {
    throw new Error('Use a repository-relative path without parent segments or backslashes.');
  }
}

async function readRepositoryFile(root, relativePath) {
  assertRelativePath(relativePath);
  const lexicalPath = path.resolve(root, relativePath);
  if (!isInside(root, lexicalPath)) {
    throw new Error('The path is outside the repository.');
  }
  const resolvedPath = await realpath(lexicalPath);
  if (!isInside(root, resolvedPath)) {
    throw new Error('The resolved path is outside the repository (symlink escape).');
  }
  const metadata = await stat(resolvedPath);
  if (!metadata.isFile()) {
    throw new Error('The evidence path must reference a regular file.');
  }
  return readFile(resolvedPath);
}

function readableFileError(error) {
  if (error?.code === 'ENOENT') {
    return 'File does not exist.';
  }
  if (error?.code === 'EACCES' || error?.code === 'EPERM') {
    return 'File is not readable.';
  }
  if (error?.code) {
    return `Cannot read file (${error.code}).`;
  }
  return error instanceof Error ? error.message : 'Cannot read file.';
}

function unwrapCell(value) {
  let cell = value.trim();
  for (const delimiter of ['**', '__', '`']) {
    if (cell.startsWith(delimiter) && cell.endsWith(delimiter)) {
      cell = cell.slice(delimiter.length, -delimiter.length).trim();
    }
  }
  return cell;
}

export function extractMarkdownRequirementIds(markdown) {
  const ids = [];
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      const character = marker[1][0];
      const length = marker[1].length;
      if (!fence) {
        fence = { character, length };
      } else if (fence.character === character && length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (fence || !line.includes('|')) {
      continue;
    }
    const trimmed = line.trim();
    const firstCell = unwrapCell(
      (trimmed.startsWith('|') ? trimmed.slice(1) : trimmed).split('|')[0],
    );
    if (/^[A-Za-z]{1,3}\d+$/.test(firstCell)) {
      ids.push(firstCell);
    }
  }
  return ids;
}

function countIds(ids) {
  const counts = new Map();
  for (const id of ids) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function validateIds(ids, source, addError) {
  const counts = countIds(ids);
  for (const id of EXPECTED_REQUIREMENT_IDS) {
    if (!counts.has(id)) {
      addError('MISSING_ID', `${source} is missing ${id}.`, { source, id });
    }
  }
  for (const [id, count] of counts) {
    if (!EXPECTED_IDS.has(id)) {
      addError('UNKNOWN_ID', `${source} contains unexpected ID ${id}.`, { source, id });
    }
    if (count > 1) {
      addError('DUPLICATE_ID', `${source} contains ${count} entries for ${id}.`, { source, id });
    }
  }
  return counts;
}

async function validateEvidence(root, value, field, item, addError) {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    addError('INVALID_EVIDENCE', `${field} must be an array.`, { id: item.id, field });
    return [];
  }
  const results = [];
  for (const [index, evidence] of value.entries()) {
    const location = { id: item.id, field, evidenceIndex: index };
    const result = {
      path: isObject(evidence) ? (evidence.path ?? null) : null,
      sha256: isObject(evidence) ? (evidence.sha256 ?? null) : null,
      summary: isObject(evidence) ? (evidence.summary ?? null) : null,
      valid: false,
    };
    results.push(result);
    if (!isObject(evidence)) {
      addError('INVALID_EVIDENCE', 'Evidence must be an object.', location);
      continue;
    }
    let fieldsValid = true;
    for (const name of ['path', 'summary']) {
      if (!hasText(evidence[name])) {
        addError('EMPTY_EVIDENCE_FIELD', `Evidence ${name} must be a non-empty string.`, {
          ...location,
          evidenceField: name,
        });
        fieldsValid = false;
      }
    }
    if (typeof evidence.sha256 !== 'string' || !SHA256_PATTERN.test(evidence.sha256)) {
      addError(
        'INVALID_EVIDENCE_HASH',
        'Evidence sha256 must contain exactly 64 hexadecimal digits.',
        location,
      );
      fieldsValid = false;
    }
    if (!fieldsValid) {
      continue;
    }
    try {
      const bytes = await readRepositoryFile(root, evidence.path);
      const actualHash = sha256(bytes);
      if (actualHash !== evidence.sha256.toLowerCase()) {
        addError('STALE_EVIDENCE', 'Evidence SHA-256 does not match the current file.', {
          ...location,
          path: evidence.path,
        });
      } else {
        result.valid = true;
      }
    } catch (error) {
      addError('INVALID_EVIDENCE_FILE', readableFileError(error), {
        ...location,
        path: evidence.path,
      });
    }
  }
  return results;
}

/**
 * Inspect declarations and hashes without executing any manifest-provided command.
 * A complete report means all 117 declarations are VERIFIED and structurally valid.
 * Actual behavioral verification must be performed separately by the contributor.
 */
export async function auditAgentDesign({ root = DEFAULT_ROOT, mode = 'complete' } = {}) {
  const errors = [];
  const addError = (code, message, details = {}) => {
    errors.push({ code, message, ...details });
  };
  const report = {
    schemaVersion: 1,
    mode,
    root: path.resolve(root),
    designVersion: null,
    evidenceScope: 'integrity-only',
    notice: EVIDENCE_NOTICE,
    valid: false,
    complete: false,
    total: EXPECTED_REQUIREMENT_IDS.length,
    verified: 0,
    remaining: EXPECTED_REQUIREMENT_IDS.length,
    requirements: [],
    errors,
    exitCode: 2,
  };
  if (mode !== 'audit' && mode !== 'complete') {
    addError('INVALID_MODE', 'Mode must be audit or complete.');
  }

  let repositoryRoot = null;
  try {
    repositoryRoot = await realpath(report.root);
    if (!(await stat(repositoryRoot)).isDirectory()) {
      throw new Error('Repository root must be a directory.');
    }
    report.root = repositoryRoot;
  } catch (error) {
    addError('INVALID_ROOT', readableFileError(error));
  }

  let markdown = null;
  let manifest = null;
  if (repositoryRoot) {
    for (const [name, relativePath] of [
      ['markdown', 'docs/agent-design.md'],
      ['manifest', 'docs/agent-requirements.json'],
    ]) {
      try {
        const bytes = await readRepositoryFile(repositoryRoot, relativePath);
        if (name === 'markdown') {
          markdown = bytes;
        } else {
          manifest = JSON.parse(bytes.toString('utf8'));
        }
      } catch (error) {
        addError('INVALID_DOCUMENT', `Cannot load ${relativePath}: ${readableFileError(error)}`, {
          source: name,
        });
      }
    }
  }

  const markdownIds = markdown ? extractMarkdownRequirementIds(markdown.toString('utf8')) : [];
  const markdownCounts = validateIds(markdownIds, 'markdown', addError);
  let rows = [];
  if (!isObject(manifest)) {
    addError('INVALID_MANIFEST', 'Manifest must be a JSON object.');
  } else {
    if (manifest.schemaVersion !== 1) {
      addError('INVALID_SCHEMA_VERSION', 'schemaVersion must be 1.');
    }
    if (!hasText(manifest.designVersion)) {
      addError('INVALID_DESIGN_VERSION', 'designVersion must be a non-empty string.');
    } else {
      report.designVersion = manifest.designVersion;
    }
    if (typeof manifest.designSha256 !== 'string' || !SHA256_PATTERN.test(manifest.designSha256)) {
      addError('INVALID_DESIGN_HASH', 'designSha256 must contain exactly 64 hexadecimal digits.');
    } else if (markdown && manifest.designSha256.toLowerCase() !== sha256(markdown)) {
      addError('STALE_DESIGN', 'designSha256 does not match docs/agent-design.md.');
    }
    if (!Array.isArray(manifest.requirements)) {
      addError('INVALID_REQUIREMENTS', 'requirements must be an array.');
    } else {
      rows = manifest.requirements;
    }
  }

  const manifestCounts = validateIds(
    rows
      .filter(isObject)
      .map((item) => item.id)
      .filter(hasText),
    'manifest',
    addError,
  );
  for (const [index, row] of rows.entries()) {
    const startErrorCount = errors.length;
    const item = isObject(row) ? row : {};
    const requirement = {
      id: item.id ?? null,
      title: item.title ?? null,
      area: item.area ?? null,
      acceptance: item.acceptance ?? null,
      status: item.status ?? null,
      implementation: [],
      verification: [],
      valid: false,
    };
    report.requirements.push(requirement);
    if (!isObject(row)) {
      addError('INVALID_REQUIREMENT', 'Each requirement must be an object.', { index });
      continue;
    }
    for (const field of ['id', 'title', 'area', 'acceptance']) {
      if (!hasText(item[field])) {
        addError('EMPTY_REQUIREMENT_FIELD', `${field} must be a non-empty string.`, {
          index,
          id: item.id ?? null,
          field,
        });
      }
    }
    if (!STATUSES.has(item.status)) {
      addError('INVALID_STATUS', 'Unknown or empty requirement status.', {
        index,
        id: item.id ?? null,
      });
    }
    for (const field of ['implementation', 'verification']) {
      requirement[field] = await validateEvidence(
        repositoryRoot,
        item[field],
        field,
        item,
        addError,
      );
      if (item.status === 'VERIFIED' && requirement[field].length === 0) {
        addError('MISSING_VERIFIED_EVIDENCE', `VERIFIED requires at least one ${field} entry.`, {
          index,
          id: item.id,
          field,
        });
      }
    }
    requirement.valid =
      errors.length === startErrorCount &&
      EXPECTED_IDS.has(item.id) &&
      manifestCounts.get(item.id) === 1 &&
      markdownCounts.get(item.id) === 1;
  }

  for (const id of EXPECTED_REQUIREMENT_IDS) {
    if (!manifestCounts.has(id)) {
      report.requirements.push({
        id,
        title: null,
        area: null,
        acceptance: null,
        status: 'MISSING',
        implementation: [],
        verification: [],
        valid: false,
      });
    }
  }
  report.verified = report.requirements.filter(
    (item) => item.status === 'VERIFIED' && item.valid,
  ).length;
  report.remaining = report.total - report.verified;
  report.valid = errors.length === 0;
  report.complete = report.valid && report.remaining === 0;
  report.exitCode = report.valid ? (mode === 'audit' || report.complete ? 0 : 1) : 2;
  return report;
}

function parseArguments(argv) {
  const options = { root: DEFAULT_ROOT, mode: 'complete', json: false };
  let explicitMode = null;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--audit' || argument === '--complete') {
      const mode = argument.slice(2);
      if (explicitMode && explicitMode !== mode) {
        throw new Error('--audit and --complete cannot be combined.');
      }
      options.mode = mode;
      explicitMode = mode;
    } else if (argument === '--json') {
      options.json = true;
    } else if (argument === '--root') {
      const value = argv[index + 1];
      if (!hasText(value) || value.startsWith('--')) {
        throw new Error('--root requires a directory.');
      }
      options.root = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

function formatText(report) {
  const lines = [
    `Agent design ${report.mode}: ${report.valid ? 'structurally valid' : 'INVALID'}`,
    `Requirements: ${report.total}; VERIFIED with intact evidence: ${report.verified}; remaining: ${report.remaining}.`,
    `Complete: ${report.complete}.`,
    report.notice,
    '',
  ];
  for (const requirement of report.requirements) {
    lines.push(
      `${requirement.id ?? '(missing ID)'} [${requirement.status ?? 'INVALID'}] ` +
        `${requirement.title ?? '(missing title)'}; ` +
        `implementation=${requirement.implementation.length}, verification=${requirement.verification.length}` +
        (requirement.valid ? '' : ' [invalid record]'),
    );
  }
  if (report.errors.length > 0) {
    lines.push('', 'Errors:');
    for (const error of report.errors) {
      lines.push(`- ${error.code}${error.id ? ` (${error.id})` : ''}: ${error.message}`);
    }
  } else if (!report.complete) {
    lines.push(
      '',
      'Unfinished requirements remain. Audit success is not implementation completion.',
    );
  }
  return `${lines.join('\n')}\n`;
}

export async function runCli(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  let options;
  try {
    options = parseArguments(argv);
  } catch (error) {
    const result = {
      valid: false,
      complete: false,
      exitCode: 2,
      errors: [{ code: 'INVALID_ARGUMENT', message: error.message }],
    };
    if (argv.includes('--json')) {
      stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      stderr.write(`${error.message}\n`);
      stderr.write(
        'Usage: node scripts/check-agent-design.mjs [--complete | --audit] [--json] [--root directory]\n',
      );
    }
    return 2;
  }
  const report = await auditAgentDesign(options);
  stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : formatText(report));
  return report.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
