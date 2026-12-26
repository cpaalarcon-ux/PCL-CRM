// Check the configured fictional ledger fixture before running expensive acceptance rounds.
// This function issues a single ledger read; it never changes assignments or accounting data.
export async function checkHostedFixture({clientId, projectId, periodId, readLedger}) {
  if (!clientId || !projectId || !periodId) {
    return {ok: false, detail: 'Configure all three fictional UAT client, project and period variables.'};
  }
  let response;
  try {
    response = await readLedger({action: 'ledger_periods', project_id: projectId});
  } catch {
    return {ok: false, detail: 'The fictional ledger read could not be completed; check staging connectivity.'};
  }
  if (response.status === 403) {
    return {ok: false, detail: 'Assistant cannot read the configured fictional project. Check the staging fixture, project reference and intended assignment; do not broaden access.'};
  }
  if (response.status !== 200 || !Array.isArray(response.body?.periods)) {
    return {ok: false, detail: `The fictional ledger read returned HTTP ${response.status}; inspect staging before continuing.`};
  }
  const period = response.body.periods.find(item => item.period_id === periodId);
  if (!period || period.project_id !== projectId || period.client_id !== clientId || period.status !== 'Open') {
    return {ok: false, detail: 'The configured fictional client, project and open period do not match; reconcile the staging fixture and variables.'};
  }
  return {ok: true, detail: 'Assistant can read the configured fictional project and its matching open period.'};
}
