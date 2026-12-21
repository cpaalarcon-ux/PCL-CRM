// Permanent release evidence gate. Read-only GitHub Actions inspection; no deployment or approval.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export function requirements(isolated = false) {
  const backend = {'Staging backend verification': [
    'Verify candidate and immutable migration history', 'Select the staging target', 'Verify schema-change isolation policy',
    ...(!isolated ? ['Require exact shared-staging admission before mutation'] : []), 'Link the staging project',
    ...(isolated ? ['Prepare fictional accounts on isolated staging'] : ['Check pending migrations (dry run)']),
    'Apply pending migrations', 'Stamp the exact release identity',
    'Deploy staff-workspace-v12', 'Record deployed version',
    'Smoke test – protected action refuses an anonymous call'
  ]};
  backend['Staging hosted UAT'] = ['Select the staging target', 'Select the approved staging page', 'Hosted staging check',
    ...(!isolated ? ['Verify final published staging identity'] : [])];
  return {
    'staging-browser-uat.yml': {
      'Automated regression tests': ['Run automated regression suite'],
      'Staging browser UAT': ['Run browser UAT']
    },
    'release-checks.yml': {
      'Security checks': ['Verify candidate and immutable migration history', 'Credential scan and workflow hygiene', 'Critical dependency vulnerabilities'],
      'Release risk assessment': ['Assess the change']
    },
    'staging-backend-deploy.yml': backend
  };
}

export const verifiedProductionRequirements = {'release-orchestration.yml': {
  'Release authorization': ['Wait for the staging checks on this exact commit','Assess the release risk'],
  'Production backend / deploy': ['Stamp the exact release identity','Deploy staff-workspace-v12','Record deployed version'],
  'Frontend deployment': ['Start the Cloudflare Pages production build'],
  'Production verification / Production verification': ['Verify the live application'],
  'Release completion report': ['Write the release report']
}};

const shaPattern = /^[0-9a-f]{40}$/;
const runPath = file => '.github/workflows/' + file;
const directMainRun = (run, sha, file) =>
  run?.head_sha === sha && run.head_branch === 'main' &&
  ['push', 'workflow_dispatch'].includes(run.event) && run.path === runPath(file);

// Select the latest direct main run, not just any successful run in history.
// Rerunning failed jobs alone does not satisfy a missing job in the latest attempt.
export function latestExactRun(runs, sha, file) {
  return runs.filter(r => directMainRun(r, sha, file))
    .sort((a, b) => b.run_number - a.run_number || b.id - a.id)[0] || null;
}

export function evaluateEvidence({sha, isolated = false, snapshots, required = requirements(isolated)}) {
  if (!shaPattern.test(sha)) throw Error('Release evidence requires the full exact commit SHA');
  const evidence = [], failures = [], waiting = [];
  for (const [file, requiredJobs] of Object.entries(required)) {
    const snapshot = snapshots[file] || {};
    const run = latestExactRun(snapshot.runs || [], sha, file);
    if (!run) { waiting.push(file + ': no exact main run'); continue; }
    if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_number) ||
        !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
      failures.push(file + ': invalid run identity'); continue;
    }
    const label = file + ' run ' + run.id + ' attempt ' + run.run_attempt;
    if (run.status !== 'completed') { waiting.push(label + ': in progress'); continue; }
    if (run.conclusion !== 'success') { failures.push(label + ': ' + (run.conclusion || 'unknown conclusion')); continue; }
    if (!Array.isArray(snapshot.jobs) || snapshot.runId !== run.id || snapshot.attempt !== run.run_attempt) {
      failures.push(label + ': missing latest-attempt job evidence'); continue;
    }
    const jobs = snapshot.jobs;
    let valid = true;
    for (const [name, requiredSteps] of Object.entries(requiredJobs)) {
      const matching = jobs.filter(j => j.name === name);
      const job = matching[0];
      if (matching.length !== 1 || job.run_id !== run.id || job.run_attempt !== run.run_attempt ||
          job.head_sha !== sha || job.status !== 'completed' || job.conclusion !== 'success') {
        failures.push(label + ': required job not successful: ' + name);
        valid = false; continue;
      }
      for (const stepName of requiredSteps) {
        const steps = (job.steps || []).filter(s => s.name === stepName);
        if (steps.length !== 1 || steps[0].status !== 'completed' || steps[0].conclusion !== 'success') {
          failures.push(label + ': mandatory step not successful: ' + stepName);
          valid = false;
        }
      }
    }
    if (valid) evidence.push(label);
  }
  return {status: failures.length ? 'failed' : waiting.length ? 'waiting' : 'passed', evidence, failures, waiting};
}

function githubApi(endpoint) {
  return JSON.parse(execFileSync('gh', ['api', endpoint], {encoding: 'utf8', stdio: ['ignore','pipe','pipe'], maxBuffer: 16 * 1024 * 1024, timeout: 30000}));
}
function allRows(response, field) {
  if (!Array.isArray(response[field]) || !Number.isSafeInteger(response.total_count) || response.total_count !== response[field].length)
    throw Error('Missing or incomplete GitHub Actions evidence');
  return response[field];
}

export function collectEvidence({repo, sha, isolated, required = requirements(isolated), api = githubApi}) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !shaPattern.test(sha)) throw Error('Invalid repository or release SHA');
  const snapshots = {};
  for (const file of Object.keys(required)) {
    const endpoint = 'repos/' + repo + '/actions/workflows/' + file + '/runs?head_sha=' + sha + '&branch=main&per_page=100';
    const runs = allRows(api(endpoint), 'workflow_runs');
    const run = latestExactRun(runs, sha, file);
    const snapshot = snapshots[file] = {runs};
    if (run?.status === 'completed' && run.conclusion === 'success') {
      if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1)
        throw Error('Invalid workflow run identity');
      snapshot.runId = run.id;
      snapshot.attempt = run.run_attempt;
      snapshot.jobs = allRows(api('repos/' + repo + '/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100'), 'jobs');
      // Guard against a rerun starting during inspection.
      const latest = api('repos/' + repo + '/actions/runs/' + run.id);
      const newest = latestExactRun(allRows(api(endpoint), 'workflow_runs'), sha, file);
      if (latest.run_attempt !== run.run_attempt || latest.status !== run.status || latest.conclusion !== run.conclusion ||
          newest?.id !== run.id || newest.run_attempt !== run.run_attempt || newest.status !== run.status || newest.conclusion !== run.conclusion)
        throw Error('Workflow attempt changed while release evidence was collected; recheck exact candidate');
    }
  }
  return snapshots;
}

async function main() {
  const value = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i+1] : undefined; };
  const sha = value('--commit'), repo = process.env.GITHUB_REPOSITORY;
  const wait = Number(value('--wait-seconds') ?? '0');
  if (!shaPattern.test(sha || '') || !Number.isInteger(wait) || wait < 0 || wait > 5400)
    throw Error('Specify --commit with a full SHA and --wait-seconds from 0 to 5400');
  const baseline = process.argv.includes('--verified-production-baseline');
  const isolated = baseline ? false : (await import('./pr627-staging.mjs')).usesIsolatedStaging({});
  const required = baseline ? verifiedProductionRequirements : requirements(isolated);
  const until = Date.now() + wait * 1000;
  for (;;) {
    const result = evaluateEvidence({sha, isolated, required, snapshots:collectEvidence({repo,sha,isolated,required})});
    if (result.status === 'passed') {
      console.log('PASS: exact ' + (baseline?'verified production baseline':'main release evidence') + ' ' + sha + '\n' + result.evidence.join('\n'));
      return;
    }
    if (result.status === 'failed' || Date.now() >= until) {
      console.error('Release evidence not accepted: ' + [...result.failures,...result.waiting].join('; '));
      throw Error('Required evidence missing or failed');
    }
    console.log('Waiting for exact candidate checks: ' + result.waiting.join('; '));
    await new Promise(resolve => setTimeout(resolve, Math.min(60000, Math.max(1, until-Date.now()))));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => { console.error('Release evidence gate failed. Inspect exact workflow and latest-attempt job outcomes.'); process.exitCode = 1; });
