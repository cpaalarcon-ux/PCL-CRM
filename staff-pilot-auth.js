// Keep staff sign-in independent of the larger ERP screen module graph.
(() => {
  const API = 'https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
  const KEY = 'sb_publishable_ibWMisivJ2reyfJl1eHP9A_HFuFY3Hc';
  const SESSION_KEY = 'pcl-staff-session-v2';
  const $ = selector => document.querySelector(selector);
  const loginForm = $('#loginForm');
  const setupForm = $('#setupForm');
  const loginButton = loginForm?.querySelector('button[type="submit"]');
  const retryButton = $('#retryWorkspace');
  const recoveryButton = $('#requestPartnerRecovery');
  const setupButton = setupForm?.querySelector('button[type="submit"]');
  if (!loginForm || !setupForm || !loginButton) return;

  let setupToken = null;
  let workspaceLoading = false;
  let landing = null;
  let fullWorkspace = null;

  function notice(message, error = false) {
    const element = $('#notice');
    if (!element) return;
    element.textContent = message;
    element.className = error ? 'error' : '';
  }

  async function send(payload, { headers: extra = {}, timeoutMs = 0, blob = false } = {}) {
    const headers = { apikey: KEY, 'x-region': 'ap-south-1', 'Content-Type': 'application/json', ...extra };
    const controller = timeoutMs ? new AbortController() : null;
    let timer;
    let response;
    try {
      if (controller) timer = window.setTimeout(() => controller.abort(), timeoutMs);
      response = await fetch(API, {
        method: 'POST', headers, body: JSON.stringify(payload), // no cache option: see send() in staff-pilot.mjs
        referrerPolicy: 'no-referrer', signal: controller?.signal
      });
    } catch (error) {
      if (controller && error?.name === 'AbortError') throw Object.assign(Error('The sign-in service did not respond in time. Check your connection and try again.'),{code:'REQUEST_TIMEOUT',cause:error});
      if (controller && error instanceof TypeError) throw Object.assign(Error('Could not reach the sign-in service. Check your connection and reload the page.'),{code:'NETWORK_UNAVAILABLE',cause:error});
      throw error;
    } finally {
      if (timer) window.clearTimeout(timer);
    }
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw Object.assign(Error(result.error || 'The request failed.'), { status: response.status });
    }
    return blob ? response.blob() : response.json();
  }

  function readSavedSession() {
    try {
      const value = JSON.parse(localStorage.getItem(SESSION_KEY));
      if (value && typeof value.access_token === 'string' && value.access_token &&
          typeof value.refresh_token === 'string' && value.refresh_token &&
          typeof value.session_id === 'string' && value.session_id &&
          Number.isFinite(value.expires_at) && Number.isFinite(value.last_activity) &&
          value.last_activity <= Date.now()) return value;
    } catch { /* A malformed local session is discarded below. */ }
    localStorage.removeItem(SESSION_KEY);
    return null;
  }

  function saveSession(result) {
    const value = { ...result, last_activity: Date.now() };
    if (typeof value.access_token !== 'string' || !value.access_token ||
        typeof value.refresh_token !== 'string' || !value.refresh_token ||
        typeof value.session_id !== 'string' || !value.session_id ||
        !Number.isFinite(value.expires_at)) {
      throw Error('The login response is incomplete. Please sign in again.');
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(value));
  }

  function clearSavedSession() {
    const previous = readSavedSession();
    localStorage.removeItem(SESSION_KEY);
    if (previous?.access_token) {
      void send({ action: 'logout' }, { headers: { Authorization: `Bearer ${previous.access_token}` } }).catch(() => {});
    }
  }

  // Only allowlisted diagnostic fields are retained. Never persist exception strings, URLs,
  // stacks, staff IDs, session tokens or API response bodies.
  const pageCommit = document.documentElement.dataset.releaseCommit || '';
  const validCommit = value => /^[0-9a-f]{40}$/.test(value || '');
  const roles = new Set(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN']);
  const areas = new Set(['home','clients','clientfile','projects','task','tax','time','documents','communications','audit','finance','staff','firms','leads']);
  function reportWorkspaceError(error, {role,area,phase}={}) {
    const cause=error?.cause || error;
    const kind=['TypeError','SyntaxError','ReferenceError','RangeError','AbortError'].includes(cause?.name)?cause.name:'Error';
    const stage=['release-check','module-import','workspace-activation','landing'].includes(error?.phase)?error.phase:phase||'landing';
    const code=['REQUEST_TIMEOUT','NETWORK_UNAVAILABLE'].includes(error?.code||cause?.code)?stage.toUpperCase().replaceAll('-','_')+'_'+(error?.code||cause?.code):error?.code==='RELEASE_MISMATCH'?'RELEASE_MISMATCH':error?.code==='RELEASE_UNAVAILABLE'?'RELEASE_UNAVAILABLE':stage.toUpperCase().replaceAll('-','_')+'_'+kind.toUpperCase();
    const event={code,stage,kind,role:roles.has(role)?role:'unknown',area:areas.has(area)?area:'home',release:validCommit(pageCommit)?pageCommit:'unstamped',status:Number.isInteger(cause?.status)&&cause.status>=400&&cause.status<=599?cause.status:null,at:new Date().toISOString()};
    console.error('PCL_WORKSPACE_LOAD',event);
    try { const previous=JSON.parse(sessionStorage.getItem('pcl-workspace-diagnostics')||'[]'); sessionStorage.setItem('pcl-workspace-diagnostics',JSON.stringify([...(Array.isArray(previous)?previous:[]).slice(-9),event])); } catch {}
    return code;
  }
  function releaseError(code,cause) {
    return Object.assign(new Error(code,{cause}),{code,phase:'release-check'});
  }
  async function readReleaseWithRetry(read) {
    try { return await read(5000); }
    catch (error) {
      const transient = [408, 502, 503, 504].includes(error?.status) ||
        ['REQUEST_TIMEOUT', 'NETWORK_UNAVAILABLE'].includes(error?.code) ||
        error instanceof TypeError || ['TimeoutError', 'AbortError'].includes(error?.name);
      if (!transient) throw error;
      return read(10000);
    }
  }
  let pendingBackendRelease;
  function readBackendRelease() {
    pendingBackendRelease ??= readReleaseWithRetry(timeoutMs =>
      send({ action: 'release_info' }, { timeoutMs })
    ).finally(() => { pendingBackendRelease = null; });
    return pendingBackendRelease;
  }
  function readFrontendRelease() {
    return readReleaseWithRetry(async timeoutMs => {
      const response = await fetch('/release-info.json',{
        cache:'no-store',signal:AbortSignal.timeout(timeoutMs),credentials:'same-origin'
      });
      if (!response.ok) throw Object.assign(Error('Release manifest unavailable'),{status:response.status});
      return response.json();
    });
  }
  async function ensureCurrentRelease(backendRelease, { frontendOnly = false } = {}) {
    if(!validCommit(pageCommit))return; // raw source/staging compatibility
    try {
      const [live,backend]=await Promise.all([
        readFrontendRelease(),frontendOnly?null:(backendRelease||readBackendRelease())
      ]);
      if(live.commit!==pageCommit||live.build!==document.documentElement.dataset.build||
        (!frontendOnly&&(backend.commit!==pageCommit||backend.build!==live.build)))throw releaseError('RELEASE_MISMATCH');
    }catch(error){throw error?.phase==='release-check'?error:releaseError('RELEASE_UNAVAILABLE',error);}
  }
  // A plain reload can be answered from a cache that still holds the previous release's
  // page (27 Dec 2026). When the published release is newer than this page, open the same
  // address again under a query value naming that release: a new cache key, so the current
  // page loads. A page still stale under that value is not reopened again (no loop).
  function openPublishedRelease(commit) {
    if(!validCommit(pageCommit)||!validCommit(commit)||commit===pageCommit)return false;
    const url=new URL(location.href);
    if(url.searchParams.get('release')===commit)return false;
    url.searchParams.set('release',commit);location.replace(url.toString());return true;
  }
  // The browser keeps this release's page files. If the workspace files could not open, a kept copy may be the
  // reason, so fetch each one again past the kept copies: the next try then starts from what is published.
  async function renewPageFiles() {
    if(!validCommit(pageCommit))return;
    const files=new Set(performance.getEntriesByType('resource').map(e=>e.name).filter(name=>{
      const url=new URL(name);
      return url.origin===location.origin&&/\.(?:mjs|js|css)$/.test(url.pathname)&&url.searchParams.get('release')===pageCommit;
    }));
    await Promise.allSettled([...files].map(url=>fetch(url,{cache:'reload',credentials:'same-origin',signal:AbortSignal.timeout(15000)})));
  }
  function showReleaseWarning() {
    const element=$('#releaseCheck');
    if(element){element.textContent='A PCL Nexus update is available. Save any open work, then refresh this page. If the warning remains, contact your ERP Manager.';element.hidden=false;}
  }

  async function openFullWorkspace(options) {
    // The signed-in landing response already identifies the backend. Using it
    // here leaves the shared anonymous quota available for sign-in.
    const backendRelease=options?.backendRelease;
    await ensureCurrentRelease(backendRelease);
    try {
    fullWorkspace ??= await import('./staff-pilot.mjs?v=20261114-setupguide-v1&rev=20261119-2906&comms=20261215-v1&upd=20261124-v1&swap=20261124-v1&reset=20261122-v1&vault=20261122-v1&create-client=20261122-v1&review=20261122-v1&bulk=20261122-v1&starter=20261210-v1&screen=20261211-v1&routing=20261124-mumbai-v1&landing=20261125-v2&fold=20261125-v1&single=20261125-v1&ownerbatch=20261125-v1&register=20261125-v2&hours=20261126-v2&agora=1&lead=20261127-v1&followups=1&status=20261127-v1&subopt=20261127-v1&clientqueue=20261130-v2&subopt=20261130-v2&prior=20261127-v1&listtransfer=2&monthwork=2&transaction-import=1&setupassignments=1&retention=2&ownerpin=1&ownerpin=1&credit-claim=1&prior-period=5&credit-note-review=1&intake=1&activity-review=1&lead-archive=1&toast=1&sounds=1&push=3&readiness=1&lead-qualification=1&lead-documents=1&monthly-tax=1&invoice-summary=20261217-v1&petty=1&tp=2&taxarea=9&typed=1&letters=2&social=2&refs=1&faults=1&approval-evidence=1&catchup=1&pf=1&kl=1');
    } catch(cause) { await renewPageFiles(); throw Object.assign(new Error('Workspace module failed',{cause}),{phase:'module-import'}); }
    await ensureCurrentRelease(backendRelease);
    try { await fullWorkspace.activateStaffWorkspace(options); }
    catch(cause) {
      if(cause?.code==='RELEASE_MISMATCH')throw releaseError('RELEASE_MISMATCH',cause);
      throw Object.assign(new Error('Workspace activation failed',{cause}),{phase:'workspace-activation'});
    }
    landing=null;
  }

  function sessionEnded(message) {
    document.dispatchEvent(new CustomEvent('pcl-staff-session-ended',{detail:message}));
  }

  async function openWorkspace({started=performance.now(),mode='Saved session'}={}) {
    if (workspaceLoading) return;
    if (!readSavedSession()) {
      workspaceLoading = false;
      loginButton.disabled = false;
      if (retryButton) retryButton.hidden = true;
      notice('Your session ended. Please sign in again.', true);
      return;
    }
    workspaceLoading = true;
    loginButton.disabled = true;
    if (retryButton) retryButton.hidden = true;
    notice('Opening your secure workspace…');
    try {
      const {mountStaffLanding}=await import('./staff-pilot-landing.mjs?v=20261125-v2&fold=20261125-v1&register=20261125-v2&followups=1&home=1&petty=1&identity=1&tp=1');
      try{
        landing=await mountStaffLanding({send,notice,openFullWorkspace,reportWorkspaceError,sessionEnded,started,mode,
          uploadFile:async(form,headers,options)=>{
            const {postMessengerFile}=await import('./staff-messenger-upload.mjs');
            return postMessengerFile(API,{...headers,apikey:KEY,'x-region':'ap-south-1','x-erp-upload-kind':'messenger'},form,options);
          }});
      }catch(error){
        // The frontend can deploy before the backend adds the landing action.
        if(![403,404].includes(error.status))throw error;
        await openFullWorkspace();
      }
    } catch (error) {
      const code=reportWorkspaceError(error,{phase:'landing'});
      workspaceLoading = false;
      if (readSavedSession()) {
        if (retryButton) retryButton.hidden = false;
        notice('Your sign-in is saved, but the workspace screens did not load. Retry loading them or refresh the page. Support code: '+code, true);
      } else {
        loginButton.disabled = false;
        notice(error.status===401?error.message:'The workspace did not load. Please sign in again.', true);
      }
    }
  }

  function setupExpiryText(value) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    }).format(new Date(value)) + ' EAT';
  }

  async function checkSetupLink() {
    const current = setupToken;
    if (!setupButton) return;
    setupButton.disabled = true;
    if (!current) {
      $('#setupState').textContent = 'Open the complete setup link copied by your Manager.';
      return;
    }
    $('#setupState').textContent = 'Checking this setup link…';
    try {
      const result = await send({ action: 'setup_status', token: current });
      if (current !== setupToken) return;
      $('#setupState').textContent = result.state === 'ready'
        ? `Valid until ${setupExpiryText(result.expires_at)}. Opening this page does not use the link.`
        : result.message;
      setupButton.disabled = result.state !== 'ready';
      if (result.state !== 'ready') notice(result.message, true);
      else notice('');
    } catch (error) {
      if (current === setupToken) {
        $('#setupState').textContent = 'Could not check the link. Click Check link again.';
        notice(error.message, true);
      }
    }
  }

  function openSetup(value) {
    setupToken = value;
    landing?.end();
    landing = null;
    clearSavedSession();
    $('#secondFactor [data-second-factor-cancel]')?.click();
    loginForm.hidden = true;
    setupForm.hidden = false;
    setupForm.reset();
    notice('');
    void checkSetupLink();
  }

  function captureSetupLink() {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (!params.has('setup')) return false;
    const value = params.get('setup');
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    openSetup(/^[a-f0-9]{64}$/.test(value || '') ? value : null);
    return true;
  }

  // Partners and Managers: the session is saved only after the code from their phone is accepted.
  async function runSecondFactor(session, step) {
    const host = $('#secondFactor');
    const { completeSecondFactor } = await import('./staff-second-factor.mjs');
    loginForm.hidden = true;
    try {
      return await completeSecondFactor({ host, session, step, send, notice });
    } finally {
      if (setupForm.hidden) loginForm.hidden = false;
    }
  }

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    loginButton.disabled = true;
    loginButton.textContent = 'Signing in…';
    loginButton.setAttribute('aria-busy', 'true');
    notice('Checking your staff login…');
    const started=performance.now();
    try {
      const credentials = Object.fromEntries(new FormData(loginForm));
      const { second_factor: secondFactor, ...signedIn } = await send({ ...credentials, action: 'login' }, { timeoutMs: 20000 });
      loginForm.reset();
      const result = secondFactor ? await runSecondFactor(signedIn, secondFactor.step) : signedIn;
      if (!result) {
        loginButton.disabled = false;
        return;
      }
      saveSession(result);
      loginButton.textContent = 'Sign in';
      await openWorkspace({started,mode:'New sign-in'});
    } catch (error) {
      loginButton.disabled = false;
      notice(error.message, true);
    } finally {
      loginButton.removeAttribute('aria-busy');
      if (!workspaceLoading) loginButton.textContent = 'Sign in';
    }
  });

  recoveryButton?.addEventListener('click', async () => {
    const loginId = loginForm.elements.namedItem('login_id').value.trim();
    if (!loginId) {
      notice('Enter your staff login ID first.', true);
      loginForm.elements.namedItem('login_id').focus();
      return;
    }
    recoveryButton.disabled = true;
    try {
      await send({ action: 'request_partner_recovery', login_id: loginId }, { timeoutMs: 10000 });
      notice('If email recovery is enabled for this login ID, check your inbox for a setup link. For other accounts, contact your Engagement Partner.');
    } catch (error) {
      notice(error.message, true);
    } finally {
      recoveryButton.disabled = false;
    }
  });

  $('#checkSetup')?.addEventListener('click', () => void checkSetupLink());
  $('#backToSignIn')?.addEventListener('click', () => {
    setupToken = null;
    setupForm.reset();
    setupForm.hidden = true;
    loginForm.hidden = false;
    loginButton.disabled = false;
    notice('Sign in using your staff login ID and the password you saved.');
  });
  setupForm.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = new FormData(setupForm);
    if (fields.get('password') !== fields.get('confirmation')) {
      notice('Passwords do not match.', true);
      return;
    }
    const current = setupToken;
    if (!current || !setupButton) return;
    setupButton.disabled = true;
    try {
      await send({ action: 'setup', token: current, password: fields.get('password') });
      if (current !== setupToken) return;
      setupToken = null;
      setupForm.reset();
      setupForm.hidden = true;
      loginForm.hidden = false;
      loginButton.disabled = false;
      notice('Password saved. Sign in using the login ID provided with your link.');
    } catch (error) {
      if (current === setupToken) {
        notice(error.message, true);
        setupButton.disabled = false;
      }
    }
  });

  retryButton?.addEventListener('click', () => {
    workspaceLoading = false;
    void openWorkspace();
  });

  document.addEventListener('pcl-staff-session-ended', event => {
    if (!setupForm.hidden || readSavedSession()) return;
    workspaceLoading = false;
    loginButton.disabled = false;
    loginButton.textContent = 'Sign in';
    loginButton.removeAttribute('aria-busy');
    if (retryButton) retryButton.hidden = true;
    notice(event.detail || 'Your account session ended. Please sign in again.', true);
  });

  if (!localStorage.getItem(SESSION_KEY) && sessionStorage.getItem(SESSION_KEY)) {
    localStorage.setItem(SESSION_KEY, sessionStorage.getItem(SESSION_KEY));
  }
  sessionStorage.removeItem(SESSION_KEY);

  const hasSetup = captureSetupLink();
  const hasSession = !hasSetup && !!readSavedSession();
  loginButton.disabled = hasSession;
  if (retryButton) retryButton.hidden = true;
  if (hasSession) notice('Opening your secure workspace…');
  else if (!hasSetup) notice('');

  // Release identity: warn (without blocking sign-in) when the page and the ERP server builds differ.
  async function checkRelease() {
    try {
      const result = await readBackendRelease();
      if (recoveryButton) recoveryButton.hidden = result?.partner_email_recovery !== true;
      const pageBuild = document.documentElement.dataset.build || '';
      document.documentElement.dataset.serverBuild = result?.build || '';
      if ((result?.build && pageBuild && result.build !== pageBuild) || (validCommit(pageCommit) && result?.commit !== pageCommit)) {
        const element = $('#releaseCheck');
        if (element) {
          element.textContent = `A PCL Nexus update is available. Refresh the page (Ctrl+Shift+R). If this message stays, tell your ERP Manager before entering any work.`;
          element.hidden = false;
        }
      }
    } catch { /* The release check never blocks sign-in. */ }
  }

  // An already-open full workspace is warned, never force-reloaded (unsaved work may exist).
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&validCommit(pageCommit))void ensureCurrentRelease(null,{frontendOnly:true}).catch(error=>{if(error.code==='RELEASE_MISMATCH')showReleaseWarning();});});
  window.addEventListener('hashchange', captureSetupLink);
  document.documentElement.dataset.staffPilotReady = 'true';
  document.documentElement.dataset.staffPilotAuthBoot = 'true';
  document.dispatchEvent(new Event('pcl-staff-pilot-ready'));
  // Checked as the page opens, before any work can be typed into it.
  if(validCommit(pageCommit))void readFrontendRelease().then(live=>openPublishedRelease(live?.commit)).catch(()=>{});
  if (hasSession) void openWorkspace();
  else void checkRelease();
})();




