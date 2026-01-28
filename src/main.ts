import * as core from '@actions/core';
import * as glob from '@actions/glob';
import * as fs from 'fs';
import * as path from 'path';
import {
  HallucinationChecker,
  SecretScanner,
  ScoreCalculator,
  PackageJsonAnalysis,
  SecretMatch,
  ProgressReporter,
} from 'codeguard-core';

/**
 * CodeGuard GitHub Action
 *
 * Scans repository for:
 * - Hallucinated npm packages
 * - Hardcoded secrets
 * - Typosquat risks
 */

async function run(): Promise<void> {
  try {
    // Get inputs
    const scoreThreshold = parseInt(core.getInput('score-threshold') || '70', 10);
    const failOnHallucinated = core.getInput('fail-on-hallucinated') !== 'false';
    const failOnSecrets = core.getInput('fail-on-secrets') !== 'false';
    const failOnTyposquat = core.getInput('fail-on-typosquat') === 'true';
    const workingDirectory = core.getInput('working-directory') || '.';
    const excludePatternsInput = core.getInput('exclude-patterns') || '';

    const excludePatterns = excludePatternsInput
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    core.info('🛡️ CodeGuard Scan Starting...');
    core.info(`   Working directory: ${workingDirectory}`);
    core.info(`   Score threshold: ${scoreThreshold}`);

    // Initialize scanners
    const hallucinationChecker = new HallucinationChecker();
    const secretScanner = new SecretScanner();
    const scoreCalculator = new ScoreCalculator();

    // Progress reporter for GitHub Actions
    const progress: ProgressReporter = {
      report: (message: string) => {
        core.debug(message);
      },
    };

    // Find and scan package.json files
    core.startGroup('📦 Checking packages for hallucinations');
    const packageAnalyses = await scanPackageFiles(
      workingDirectory,
      excludePatterns,
      hallucinationChecker,
      progress
    );
    core.endGroup();

    // Find and scan source files for secrets
    core.startGroup('🔐 Scanning for hardcoded secrets');
    const secretMatches = await scanSourceFiles(
      workingDirectory,
      excludePatterns,
      secretScanner
    );
    core.endGroup();

    // Calculate score
    const result = scoreCalculator.calculate(packageAnalyses, secretMatches);

    // Collect stats
    const hallucinatedCount = packageAnalyses.reduce(
      (sum, a) => sum + a.hallucinated.length,
      0
    );
    const typosquatCount = packageAnalyses.reduce(
      (sum, a) => sum + a.typosquatRisks.length,
      0
    );
    const secretsCount = secretMatches.length;
    const errorSecretsCount = secretMatches.filter((s) => s.severity === 'error').length;

    // Set outputs
    core.setOutput('score', result.score);
    core.setOutput('hallucinated-count', hallucinatedCount);
    core.setOutput('secrets-count', secretsCount);
    core.setOutput('typosquat-count', typosquatCount);

    // Print summary
    core.info('');
    core.info('═══════════════════════════════════════');
    core.info(`   Vibe Coder Score: ${result.score}/100`);
    core.info('═══════════════════════════════════════');

    // Report findings
    if (hallucinatedCount > 0) {
      core.warning(`⚠️ ${hallucinatedCount} hallucinated package(s) found:`);
      for (const analysis of packageAnalyses) {
        for (const pkg of analysis.hallucinated) {
          core.warning(`   - ${pkg.name} in ${analysis.filePath}`);
        }
      }
    }

    if (typosquatCount > 0) {
      core.warning(`⚠️ ${typosquatCount} typosquat risk(s) found:`);
      for (const analysis of packageAnalyses) {
        for (const pkg of analysis.typosquatRisks) {
          core.warning(
            `   - ${pkg.name} (similar to ${pkg.typosquatRisk?.similarTo}) in ${analysis.filePath}`
          );
        }
      }
    }

    if (secretsCount > 0) {
      core.warning(`⚠️ ${secretsCount} secret(s) found:`);
      for (const secret of secretMatches) {
        const level = secret.severity === 'error' ? core.error : core.warning;
        level(`   - ${secret.message} at ${secret.file}:${secret.line}`);
      }
    }

    // Determine if we should fail
    let shouldFail = false;
    const failReasons: string[] = [];

    if (failOnHallucinated && hallucinatedCount > 0) {
      shouldFail = true;
      failReasons.push(`${hallucinatedCount} hallucinated package(s)`);
    }

    if (failOnSecrets && errorSecretsCount > 0) {
      shouldFail = true;
      failReasons.push(`${errorSecretsCount} secret error(s)`);
    }

    if (failOnTyposquat && typosquatCount > 0) {
      shouldFail = true;
      failReasons.push(`${typosquatCount} typosquat risk(s)`);
    }

    if (result.score < scoreThreshold) {
      shouldFail = true;
      failReasons.push(`Score ${result.score} below threshold ${scoreThreshold}`);
    }

    core.setOutput('passed', !shouldFail);

    if (shouldFail) {
      core.setFailed(`CodeGuard check failed: ${failReasons.join(', ')}`);
    } else {
      core.info('');
      core.info('✅ CodeGuard check passed!');
    }
  } catch (error) {
    if (error instanceof Error) {
      core.setFailed(error.message);
    } else {
      core.setFailed('An unexpected error occurred');
    }
  }
}

/**
 * Scan all package.json files in the repository
 */
async function scanPackageFiles(
  workingDirectory: string,
  excludePatterns: string[],
  checker: HallucinationChecker,
  progress: ProgressReporter
): Promise<PackageJsonAnalysis[]> {
  const results: PackageJsonAnalysis[] = [];

  // Build glob pattern
  const patterns = [path.join(workingDirectory, '**/package.json')];
  for (const exclude of excludePatterns) {
    patterns.push(`!${exclude}`);
  }

  const globber = await glob.create(patterns.join('\n'));
  const files = await globber.glob();

  core.info(`Found ${files.length} package.json file(s)`);

  for (const filePath of files) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const relativePath = path.relative(workingDirectory, filePath);
      core.info(`Checking: ${relativePath}`);

      const analysis = await checker.checkPackageJson(content, relativePath, progress);
      results.push(analysis);

      if (analysis.hallucinated.length > 0) {
        core.warning(
          `  Found ${analysis.hallucinated.length} hallucinated package(s)`
        );
      }
    } catch (error) {
      core.warning(`Error reading ${filePath}: ${error}`);
    }
  }

  return results;
}

/**
 * Scan source files for secrets
 */
async function scanSourceFiles(
  workingDirectory: string,
  excludePatterns: string[],
  scanner: SecretScanner
): Promise<SecretMatch[]> {
  const results: SecretMatch[] = [];

  // Build glob pattern for scannable file types
  const extensions = [
    '**/*.js', '**/*.jsx', '**/*.ts', '**/*.tsx',
    '**/*.json', '**/*.yaml', '**/*.yml',
    '**/*.env', '**/*.env.*',
    '**/*.py', '**/*.rb', '**/*.go',
  ];

  const patterns = extensions.map((ext) => path.join(workingDirectory, ext));
  for (const exclude of excludePatterns) {
    patterns.push(`!${exclude}`);
  }

  const globber = await glob.create(patterns.join('\n'));
  const files = await globber.glob();

  core.info(`Scanning ${files.length} file(s) for secrets`);

  for (const filePath of files) {
    if (!scanner.shouldScanFile(filePath)) {
      continue;
    }

    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const relativePath = path.relative(workingDirectory, filePath);
      const matches = scanner.scanContent(content, relativePath);

      if (matches.length > 0) {
        core.warning(`  Found ${matches.length} secret(s) in ${relativePath}`);
        results.push(...matches);
      }
    } catch (error) {
      // Skip files that can't be read (binary, etc.)
    }
  }

  return results;
}

run();
