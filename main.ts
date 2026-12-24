// BotArena submission entrypoint (Node 22+, standard library only, erasable TypeScript).
//
// BotArena is a deterministic sealed-bid duel arena packaged as offline static files in
// game/ (index.html plus ES modules in game/src/, no third-party runtime dependencies or
// network requests). Two autonomous bots compete over 30 delivery orders per leg across
// two seat-swapped legs; every view (Arena, Replay, Leaderboard, Compare, and Developer)
// is driven by the deterministic engine in game/src/engine.js so a given seed always
// reproduces the same duel log and canonical hash.
//
// Submission bundle layout written to MAKEFUN_OUTPUT_DIR (default: /output):
//   - game/          static game tree copied verbatim from beside this file
//   - screenshots/   PNG/JPEG renders copied verbatim from beside this file
//   - dossier.json   canonical makefun/dossier/v1 JSON built via vendor/makefun-game.ts
//
// Local usage:
//   node serve.ts                                        # play at http://localhost:8080
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
  writeFileSync,
  type Dirent,
  type Stats,
} from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const OUTPUT_DIR_ENV = 'MAKEFUN_OUTPUT_DIR';
const DEFAULT_OUTPUT_DIR = '/output';

const GAME_DIR_NAME = 'game';
const SCREENSHOTS_DIR_NAME = 'screenshots';
const DOSSIER_FILE_NAME = 'dossier.json';

// Caps matching the bounty gate specification (reference/gate.json).
// Only text_max_bytes shapes dossier.json's text content; the remaining limits match
// the grader's rejection checks so invalid entries fail locally with every reason listed.
// game_max_files is 993 because /output itself is capped at 1,000 entries, leaving room
// for screenshots/, up to four screenshot files, dossier.json, and the game/ folder.
const DOSSIER_CAPS: Readonly<DossierCaps> = Object.freeze({
  text_max_bytes: 163_840,
  screenshots: Object.freeze({
    max: 4,
    max_bytes: 262_144,
  }),
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1_000,
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC_BYTES = [0xff, 0xd8, 0xff] as const;
const IMAGE_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

const MAX_LONG_PATHS_REPORTED = 5;
const TOP_OFFENDERS_LIMIT = 3;

interface EntryPaths {
  repoRoot: string;
  sourceGameDir: string;
  sourceScreenshotsDir: string;
  outputDir: string;
  outputGameDir: string;
  outputScreenshotsDir: string;
  dossierPath: string;
}

interface GameFileStat {
  relativePath: string;
  bytes: number;
}

interface StatResult {
  stats: Stats | null;
  code: string | null;
  error: string | null;
}

/** Resolve source and destination paths, treating a blank env override as unset. */
function resolvePaths(): EntryPaths {
  const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
  const rawOutputDir = process.env[OUTPUT_DIR_ENV]?.trim();
  const outputDir = resolve(
    rawOutputDir && rawOutputDir.length > 0 ? rawOutputDir : DEFAULT_OUTPUT_DIR,
  );
  return {
    repoRoot,
    sourceGameDir: join(repoRoot, GAME_DIR_NAME),
    sourceScreenshotsDir: join(repoRoot, SCREENSHOTS_DIR_NAME),
    outputDir,
    outputGameDir: join(outputDir, GAME_DIR_NAME),
    outputScreenshotsDir: join(outputDir, SCREENSHOTS_DIR_NAME),
    dossierPath: join(outputDir, DOSSIER_FILE_NAME),
  };
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorCode(err: unknown): string | null {
  if (typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return null;
}

function safeLstat(targetPath: string): StatResult {
  try {
    return { stats: lstatSync(targetPath), code: null, error: null };
  } catch (err) {
    return { stats: null, code: errorCode(err), error: errorMessage(err) };
  }
}

function safeStat(targetPath: string): StatResult {
  try {
    return { stats: statSync(targetPath), code: null, error: null };
  } catch (err) {
    return { stats: null, code: errorCode(err), error: errorMessage(err) };
  }
}

function isDirectory(targetPath: string): boolean {
  const { stats } = safeLstat(targetPath);
  return stats !== null && stats.isDirectory();
}

/** Return true when `candidate` is the same path as `parent` or nested inside it. */
function isSameOrInside(candidate: string, parent: string): boolean {
  const rel = relative(parent, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Read a directory sorted in code-unit order so diagnostics are deterministic across OSes. */
function readSortedDirectory(dirPath: string, displayLabel: string, issues: string[]): Dirent[] {
  try {
    return readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
      compareCodeUnits(a.name, b.name),
    );
  } catch (err) {
    issues.push(`dossier: ${displayLabel} cannot be read (${errorMessage(err)})`);
    return [];
  }
}

/** Read up to `length` leading bytes from a file, returning null on I/O failure. */
function readLeadingBytes(
  filePath: string,
  length: number,
  displayLabel: string,
  issues: string[],
): Buffer | null {
  const buffer = Buffer.alloc(length);
  let fd: number;
  try {
    fd = openSync(filePath, 'r');
  } catch (err) {
    issues.push(`dossier: ${displayLabel} cannot be opened (${errorMessage(err)})`);
    return null;
  }
  try {
    const bytesRead = readSync(fd, buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } catch (err) {
    issues.push(`dossier: ${displayLabel} cannot be read (${errorMessage(err)})`);
    return null;
  } finally {
    closeSync(fd);
  }
}

function isSupportedImageHeader(header: Buffer): boolean {
  if (
    header.length >= PNG_SIGNATURE.length &&
    header.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  ) {
    return true;
  }
  return (
    header.length >= JPEG_MAGIC_BYTES.length &&
    header[0] === JPEG_MAGIC_BYTES[0] &&
    header[1] === JPEG_MAGIC_BYTES[1] &&
    header[2] === JPEG_MAGIC_BYTES[2]
  );
}

/** Validate a game/ tree in deterministic depth-first code-unit order. */
function inspectGameDirectory(gameDir: string, caps: Readonly<DossierCaps>, issues: string[]): void {
  const maxEntries = caps.game_max_files ?? Infinity;
  const maxTotalBytes = caps.game_max_bytes ?? Infinity;
  const maxPathBytes = caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;

  if (!isDirectory(gameDir)) {
    issues.push(
      `dossier: ${GAME_DIR_NAME}/ is missing or not a directory (static files with ${INDEX_HTML} at its root)`,
    );
    return;
  }

  const files: GameFileStat[] = [];
  const directories = new Set<string>();
  const longPathIssues: string[] = [];
  const topDirCounts = new Map<string, number>();

  let totalEntries = 0;
  const stack: string[] = [''];

  while (stack.length > 0) {
    const relativeDir = stack.pop()!;
    const absoluteDir = relativeDir === '' ? gameDir : join(gameDir, relativeDir);
    const displayDir =
      relativeDir === '' ? `${GAME_DIR_NAME}/` : `${GAME_DIR_NAME}/${relativeDir}/`;

    const entries = readSortedDirectory(absoluteDir, displayDir, issues);
    const childDirs: string[] = [];

    for (const entry of entries) {
      const relativePath = relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`;
      const displayPath = `${GAME_DIR_NAME}/${relativePath}`;
      const pathBytes = Buffer.byteLength(relativePath, 'utf8');

      if (pathBytes > maxPathBytes) {
        longPathIssues.push(
          `dossier cap: ${displayPath} is ${formatNumber(pathBytes)} bytes long (max ${formatNumber(maxPathBytes)})`,
        );
      }

      const { stats, error } = safeLstat(join(gameDir, relativePath));
      if (stats === null) {
        issues.push(`dossier: ${displayPath} cannot be inspected (${error ?? 'unknown error'})`);
        continue;
      }

      totalEntries++;
      if (relativeDir !== '') {
        const topSegment = relativePath.split('/')[0]!;
        topDirCounts.set(topSegment, (topDirCounts.get(topSegment) ?? 0) + 1);
      }

      if (stats.isDirectory()) {
        directories.add(relativePath);
        childDirs.push(relativePath);
      } else if (stats.isFile()) {
        files.push({ relativePath, bytes: stats.size });
      } else {
        issues.push(
          `dossier: ${displayPath} is a symbolic link or special file (only plain files and directories are allowed)`,
        );
      }
    }

    // Push in reverse so pop() visits subdirectories in ascending code-unit order.
    for (let i = childDirs.length - 1; i >= 0; i--) {
      stack.push(childDirs[i]!);
    }
  }

  issues.push(...longPathIssues.slice(0, MAX_LONG_PATHS_REPORTED));
  if (longPathIssues.length > MAX_LONG_PATHS_REPORTED) {
    const omitted = longPathIssues.length - MAX_LONG_PATHS_REPORTED;
    issues.push(
      `dossier cap: ... and ${formatNumber(omitted)} more paths under ${GAME_DIR_NAME}/ over ${formatNumber(maxPathBytes)} bytes`,
    );
  }

  if (totalEntries > maxEntries) {
    const heaviest = [...topDirCounts]
      .sort((a, b) => b[1] - a[1] || compareCodeUnits(a[0], b[0]))
      .slice(0, TOP_OFFENDERS_LIMIT)
      .map(([dir, count]) => `${GAME_DIR_NAME}/${dir}/ (${formatNumber(count)})`);
    const breakdown = heaviest.length > 0 ? `; most in ${heaviest.join(', ')}` : '';
    issues.push(
      `dossier cap: ${GAME_DIR_NAME}/ has ${formatNumber(totalEntries)} entries (max ${formatNumber(maxEntries)})${breakdown}`,
    );
  }

  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  if (totalBytes > maxTotalBytes) {
    const largest = [...files]
      .sort((a, b) => b.bytes - a.bytes || compareCodeUnits(a.relativePath, b.relativePath))
      .slice(0, TOP_OFFENDERS_LIMIT)
      .map((file) => `${GAME_DIR_NAME}/${file.relativePath} (${formatNumber(file.bytes)} bytes)`);
    issues.push(
      `dossier cap: ${GAME_DIR_NAME}/ totals ${formatNumber(totalBytes)} bytes (max ${formatNumber(maxTotalBytes)}); largest: ${largest.join(', ')}`,
    );
  }

  if (directories.has(INDEX_HTML)) {
    issues.push(`dossier: ${GAME_DIR_NAME}/${INDEX_HTML} is a directory, not an HTML file`);
    return;
  }

  const indexFile = files.find((file) => file.relativePath === INDEX_HTML);
  if (indexFile === undefined) {
    issues.push(`dossier: ${GAME_DIR_NAME}/${INDEX_HTML} is missing`);
  } else if (indexFile.bytes > INDEX_HTML_MAX_BYTES) {
    issues.push(
      `dossier cap: ${GAME_DIR_NAME}/${INDEX_HTML} is ${formatNumber(indexFile.bytes)} bytes (max ${formatNumber(INDEX_HTML_MAX_BYTES)})`,
    );
  }
}

/** Validate a screenshots/ directory using the exact rules buildDossier enforces. */
function inspectScreenshotsDirectory(
  shotsDir: string,
  caps: Readonly<DossierCaps>,
  issues: string[],
): void {
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);

  if (!isDirectory(shotsDir)) {
    issues.push(
      `dossier: ${SCREENSHOTS_DIR_NAME}/ is missing or not a directory (PNG or JPEG renders; first by name is the cover)`,
    );
    return;
  }

  const imageNames = readSortedDirectory(shotsDir, `${SCREENSHOTS_DIR_NAME}/`, issues)
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name);

  if (imageNames.length === 0) {
    issues.push(`dossier: ${SCREENSHOTS_DIR_NAME}/ contains no image files`);
    return;
  }

  if (imageNames.length > maxShots) {
    issues.push(
      `dossier cap: ${SCREENSHOTS_DIR_NAME}/ has ${formatNumber(imageNames.length)} files (max ${formatNumber(maxShots)}): ${imageNames.join(', ')}`,
    );
  }

  for (const name of imageNames) {
    const filePath = join(shotsDir, name);
    const displayPath = `${SCREENSHOTS_DIR_NAME}/${name}`;

    if (!IMAGE_NAME_PATTERN.test(name)) {
      issues.push(
        `dossier: ${displayPath} has an invalid filename (1-128 chars of A-Z, a-z, 0-9, ., _, -; cannot start with . or -)`,
      );
    }

    const { stats, error } = safeLstat(filePath);
    if (stats === null) {
      issues.push(`dossier: ${displayPath} cannot be inspected (${error ?? 'unknown error'})`);
      continue;
    }

    if (stats.size > maxShotBytes) {
      issues.push(
        `dossier cap: ${displayPath} is ${formatNumber(stats.size)} bytes (max ${formatNumber(maxShotBytes)})`,
      );
    }

    const header = readLeadingBytes(filePath, PNG_SIGNATURE.length, displayPath, issues);
    if (header === null) continue;

    if (!isSupportedImageHeader(header)) {
      const detail = header.length === 0 ? 'is empty' : 'is neither PNG nor JPEG';
      issues.push(
        `dossier: ${displayPath} ${detail} (keep non-image files like shots.json outside ${SCREENSHOTS_DIR_NAME}/)`,
      );
    }
  }
}

function collectDossierIssues(
  gameDir: string,
  shotsDir: string,
  caps: Readonly<DossierCaps>,
): string[] {
  const issues: string[] = [];
  inspectGameDirectory(gameDir, caps, issues);
  inspectScreenshotsDirectory(shotsDir, caps, issues);
  return issues;
}

/** Format a consistent multiline diagnostic report for stderr. */
function formatRefusalReport(headline: string, issues: string[], cause?: string): string {
  if (issues.length === 0) {
    return cause
      ? `main.ts: no ${DOSSIER_FILE_NAME} written: ${cause}`
      : `main.ts: no ${DOSSIER_FILE_NAME} written: ${headline}`;
  }

  const countLabel = issues.length === 1 ? '1 reason' : `${issues.length} reasons`;
  const lines = [
    `main.ts: no ${DOSSIER_FILE_NAME} written: ${headline} (${countLabel}):`,
    ...issues.map((line) => `  ${line}`),
  ];
  if (cause) {
    lines.push(`(buildDossier stopped at the first error: ${cause})`);
  }
  return lines.join('\n');
}

/**
 * Validate the output target using a single lstat call so dangling symlinks and
 * non-directory paths are caught cleanly, and refuse targets that overlap the
 * source game/ or screenshots/ trees to prevent self-copy corruption.
 */
function validateOutputTarget(paths: EntryPaths): string[] {
  const issues: string[] = [];
  const { outputDir, sourceGameDir, sourceScreenshotsDir } = paths;

  if (isSameOrInside(outputDir, sourceGameDir)) {
    issues.push(
      `output path ${outputDir} overlaps source ${GAME_DIR_NAME}/ (${sourceGameDir}); choose a separate directory`,
    );
  }
  if (isSameOrInside(outputDir, sourceScreenshotsDir)) {
    issues.push(
      `output path ${outputDir} overlaps source ${SCREENSHOTS_DIR_NAME}/ (${sourceScreenshotsDir}); choose a separate directory`,
    );
  }

  const { stats, code, error } = safeLstat(outputDir);
  if (stats === null) {
    if (code !== 'ENOENT') {
      issues.push(`output path ${outputDir} cannot be inspected (${error ?? 'unknown error'})`);
    }
    return issues;
  }

  if (stats.isSymbolicLink()) {
    const target = safeStat(outputDir);
    if (target.stats === null) {
      issues.push(
        `output path ${outputDir} is a broken symbolic link (${target.error ?? 'target missing'})`,
      );
    } else if (!target.stats.isDirectory()) {
      issues.push(
        `output path ${outputDir} is a symbolic link to a non-directory`,
      );
    }
  } else if (!stats.isDirectory()) {
    issues.push(`output path ${outputDir} exists and is not a directory`);
  }

  return issues;
}

function stageEntryAssets(paths: EntryPaths): void {
  mkdirSync(paths.outputDir, { recursive: true });
  cpSync(paths.sourceGameDir, paths.outputGameDir, { recursive: true });
  mkdirSync(paths.outputScreenshotsDir, { recursive: true });
  if (existsSync(paths.sourceScreenshotsDir)) {
    cpSync(paths.sourceScreenshotsDir, paths.outputScreenshotsDir, { recursive: true });
  }
}

function main(): void {
  const paths = resolvePaths();

  const outputIssues = validateOutputTarget(paths);
  if (outputIssues.length > 0) {
    console.error(formatRefusalReport('invalid output directory', outputIssues));
    process.exitCode = 1;
    return;
  }

  // Pre-flight check source game/ and screenshots/ before modifying outputDir so
  // invalid entries fail loudly without leaving a half-staged bundle behind.
  const preflightIssues = collectDossierIssues(
    paths.sourceGameDir,
    paths.sourceScreenshotsDir,
    DOSSIER_CAPS,
  );
  if (preflightIssues.length > 0) {
    console.error(formatRefusalReport('source validation failed', preflightIssues));
    process.exitCode = 1;
    return;
  }

  stageEntryAssets(paths);

  try {
    const dossierBytes = buildDossier(paths.outputDir, DOSSIER_CAPS);
    writeFileSync(paths.dossierPath, dossierBytes);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    let stagedIssues: string[] = [];
    try {
      stagedIssues = collectDossierIssues(
        paths.outputGameDir,
        paths.outputScreenshotsDir,
        DOSSIER_CAPS,
      );
    } catch {
      // Fall back to buildDossier's own message if the staged directory changed mid-check.
    }
    console.error(formatRefusalReport('buildDossier refused this entry', stagedIssues, err.message));
    process.exitCode = 1;
  }
}

main();
