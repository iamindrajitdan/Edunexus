(() => {
  let token = localStorage.getItem('sig_token') || '';
  let currentUser = null;
  let communities = [];
  let activeCommunityId = localStorage.getItem('sig_community') || '';
  let cachedBenchmarks = null;
  let cachedMembers = [];
  let cachedPredictions = [];
  let activeClasses = ['Catalyst', 'Collaborator', 'Observer'];
  let activeRoute = 'overview';

  const VIEW_TITLES = {
    overview: 'Workspace Overview',
    community: 'Communities',
    students: 'Students & Connections',
    graph: 'Graph Explorer',
    predictions: 'GCN Predictions',
    explainability: 'Model Explainability',
    benchmarks: 'Benchmarks & Ablation',
    history: 'Prediction History',
    import: 'CSV Roster Import',
    invitations: 'Student Invitations',
    auth: 'Account & Settings'
  };

  const REQUIRED_FEATURES = [
    'content_engagement_rate',
    'discussion_participation',
    'knowledge_sharing_frequency',
    'content_creation_rate',
    'interaction_diversity',
    'learning_activity'
  ];

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function classKey(cls) {
    return String(cls || '').trim().toLowerCase();
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function setMsg(el, text, isErr = false) {
    if (!el) return;
    el.textContent = text || '';
    el.classList.remove('ok', 'err');
    if (text) el.classList.add(isErr ? 'err' : 'ok');
  }

  function toast(msg, tone = 'info') {
    window.EdunexusMotion?.showToast(msg, tone);
  }

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch('/api' + path, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // ---- SPA View Router & Navigation Rail ----
  const navRail = $('#navRail');

  function syncNavIndicator() {
    const activeLink = navRail?.querySelector(`.nav-link[data-route="${activeRoute}"]`);
    window.EdunexusMotion?.updateNavIndicator(navRail, activeLink);
  }

  function navigateTo(route, updateHash = true) {
    const target = VIEW_TITLES[route] ? route : 'overview';
    const isNew = target !== activeRoute;
    activeRoute = target;

    $$('.view-pane').forEach((pane) => {
      const match = pane.dataset.view === target;
      pane.classList.toggle('is-active', match);
      if (match && isNew) {
        window.EdunexusMotion?.animateViewEntrance(pane);
      }
    });

    $$('.nav-link').forEach((link) => {
      const isCurrent = link.dataset.route === target;
      link.classList.toggle('active', isCurrent);
      if (isCurrent) {
        link.closest('.nav-group')?.classList.remove('is-collapsed');
      }
    });

    if ($('#topbarViewTitle')) {
      $('#topbarViewTitle').textContent = VIEW_TITLES[target] || 'EduNexus Workspace';
    }
    if (updateHash && window.location.hash !== `#${target}`) {
      history.replaceState(null, '', `#${target}`);
    }
    window.requestAnimationFrame(syncNavIndicator);

    if (target === 'graph') {
      requestDraw();
    }
  }

  $$('.nav-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(link.dataset.route);
    });
  });

  $$('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.goto));
  });

  $$('.nav-group-toggle').forEach((toggleBtn) => {
    toggleBtn.addEventListener('click', () => {
      const group = toggleBtn.closest('.nav-group');
      const collapsed = group.classList.toggle('is-collapsed');
      toggleBtn.setAttribute('aria-expanded', String(!collapsed));
      window.setTimeout(syncNavIndicator, 280);
    });
  });

  // ---- Sidebar Collapse ----
  const appShell = $('#appShell');
  const sidebarToggleBtn = $('#sidebarToggleBtn');
  if (localStorage.getItem('edunexus_sidebar') === 'collapsed') {
    appShell?.classList.add('sidebar-collapsed');
    sidebarToggleBtn?.setAttribute('aria-expanded', 'false');
  }
  sidebarToggleBtn?.addEventListener('click', () => {
    const collapsed = appShell.classList.toggle('sidebar-collapsed');
    sidebarToggleBtn.setAttribute('aria-expanded', String(!collapsed));
    localStorage.setItem('edunexus_sidebar', collapsed ? 'collapsed' : 'expanded');
    window.setTimeout(syncNavIndicator, 260);
  });
  window.addEventListener('resize', syncNavIndicator);

  // ---- Auth tabs & /join/<token> detection ----
  function switchAuthTab(targetId) {
    $$('[data-auth-tab]').forEach((btn) => {
      const isMatch = btn.dataset.authTab === targetId;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });
    $$('.auth-pane').forEach((pane) => {
      pane.classList.toggle('hidden', pane.id !== targetId);
    });
  }

  $$('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
  });

  // ---- Next Recommended Action (Dashboard Guidance) ----
  function updateNextActionBar() {
    const titleEl = $('#nextActionTitle');
    const descEl = $('#nextActionDesc');
    const priBtn = $('#nextActionPrimaryBtn');
    const secBtn = $('#nextActionSecondaryBtn');
    if (!titleEl || !priBtn || !secBtn) return;

    if (!currentUser) {
      titleEl.textContent = 'Explore the live reference network or sign in';
      descEl.textContent = 'Inspect the 600-node base graph and 8-model benchmarks immediately, or sign in with your teacher or student credentials.';
      priBtn.textContent = 'Open Graph Explorer';
      priBtn.onclick = () => navigateTo('graph');
      secBtn.textContent = 'Sign In / Activate';
      secBtn.onclick = () => navigateTo('auth');
      return;
    }

    if (currentUser.role === 'teacher') {
      if (!communities.length) {
        titleEl.textContent = 'Create your first academic community';
        descEl.textContent = 'Set up a cohort container before importing student engagement records and generating invite links.';
        priBtn.textContent = 'Create Community';
        priBtn.onclick = () => navigateTo('community');
        secBtn.textContent = 'View Benchmarks';
        secBtn.onclick = () => navigateTo('benchmarks');
      } else if (!cachedMembers.length) {
        titleEl.textContent = 'Import a student CSV roster';
        descEl.textContent = 'Your active community has no student records yet. Upload a CSV with student_id, name, and the 6 engagement fields.';
        priBtn.textContent = 'Import CSV Roster';
        priBtn.onclick = () => navigateTo('import');
        secBtn.textContent = 'View Communities';
        secBtn.onclick = () => navigateTo('community');
      } else {
        titleEl.textContent = `Manage ${cachedMembers.length} imported students and invitations`;
        descEl.textContent = 'Generate student activation links, inspect the community graph, or review model validation benchmarks.';
        priBtn.textContent = 'Manage Invitations';
        priBtn.onclick = () => navigateTo('invitations');
        secBtn.textContent = 'Open Graph Explorer';
        secBtn.onclick = () => navigateTo('graph');
      }
      return;
    }

    // Student role
    const activeRuns = cachedPredictions.filter((p) => !p.isLegacy && activeClasses.includes(p.predictedClass));
    if (!activeRuns.length) {
      titleEl.textContent = 'Run your Baseline GCN prediction';
      descEl.textContent = 'Evaluate your 6 engagement attributes in isolation first, then compare against peer graph propagation.';
      priBtn.textContent = 'Go to Predictions';
      priBtn.onclick = () => navigateTo('predictions');
      secBtn.textContent = 'Manage Connections';
      secBtn.onclick = () => navigateTo('students');
    } else {
      titleEl.textContent = 'Inspect prediction explainability and network context';
      descEl.textContent = `You have ${activeRuns.length} prediction run(s) recorded. Explore 6-feature masking sensitivity and community graph structure.`;
      priBtn.textContent = 'Open Explainability';
      priBtn.onclick = () => navigateTo('explainability');
      secBtn.textContent = 'Open Graph Explorer';
      secBtn.onclick = () => navigateTo('graph');
    }
  }

  // ---- Health & Telemetry ----
  async function loadHealth() {
    try {
      const h = await fetch('/health').then((r) => r.json());
      $('#dbStat').textContent = h.database === 'connected' ? 'Connected' : 'Disconnected';
      const ml = h.mlService || {};
      if (ml.reachable && ml.model_loaded) {
        if (Array.isArray(ml.classes) && ml.classes.length === 3) {
          activeClasses = ml.classes.map(String);
        }
        $('#modelStat').textContent = 'Loaded';
        $('#modelMeta').textContent = `${ml.architecture || 'InductiveTwoHopGCN (287->48->48->3)'} (${ml.device || 'cpu'})`;
      } else {
        $('#modelStat').textContent = ml.reachable ? 'Error' : 'Offline';
        $('#modelMeta').textContent = ml.load_error || ml.error || 'Start uvicorn on port 8000';
      }
      if (ml.base_dataset_present) {
        $('#dataStat').textContent = `${ml.base_node_count || 600} nodes`;
        $('#dataMeta').textContent = `${ml.base_edge_count || 2802} edges | ${ml.historical_prediction_count || 300} disjoint val`;
        $('#statusNotice').textContent = 'MongoDB, Express API, and PyTorch InductiveTwoHopGCN inference service are operational.';
      } else {
        $('#dataStat').textContent = 'Missing';
        $('#dataMeta').textContent = 'Requires base_students.csv';
        $('#statusNotice').textContent = 'ML service reachable, but base_students.csv is missing or ML service is offline.';
      }
    } catch {
      $('#dbStat').textContent = 'Unavailable';
      $('#modelStat').textContent = 'Unavailable';
      $('#dataStat').textContent = 'Unknown';
      $('#statusNotice').textContent = 'Cannot reach Express backend /health endpoint.';
    }
  }

  async function loadModelInfo() {
    const panel = $('#archPipelinePanel');
    if (!panel) return;
    try {
      const info = await api('/public/model-info');
      const dims = info.layer_dimensions || [287, 48, 48, 3];
      const fb = info.feature_breakdown || {};
      const gates = info.learned_gates || {};
      const m = info.metrics || {};
      const classes = Array.isArray(info.class_names) && info.class_names.length ? info.class_names : activeClasses;
      activeClasses = classes.map(String);

      const jsonTotal = fb.json_total ?? 47;
      const tfidfTotal = fb.tfidf_total ?? 240;
      const inDim = dims[0] ?? 287;
      const hidDim = dims[1] ?? 48;
      const outDim = dims[3] ?? 3;

      if ($('#sideArchTitle')) $('#sideArchTitle').textContent = info.architecture || 'InductiveTwoHopGCN';
      if ($('#sideArchMeta')) {
        $('#sideArchMeta').textContent = `${inDim} hybrid (${jsonTotal} JSON + ${tfidfTotal} TF-IDF), ${hidDim} hidden, ${outDim} classes`;
      }

      const jsonColsText = Object.entries(fb.json || {})
        .map(([col, v]) => `${col} (${v.total})`)
        .join(', ');
      const a1 = gates.hop1_self_alpha != null ? `alpha1=${gates.hop1_self_alpha}` : 'gated';
      const a2 = gates.hop2_self_alpha != null ? `alpha2=${gates.hop2_self_alpha}` : 'gated';
      const valAcc = m.val_accuracy != null ? `${(Number(m.val_accuracy) * 100).toFixed(2)}% val` : '';
      const trainAcc = m.train_accuracy != null ? `${(Number(m.train_accuracy) * 100).toFixed(2)}% train` : '';

      panel.innerHTML = `
        <div class="arch-stage">
          <h4>1. Hybrid Inputs (${esc(inDim)})</h4>
          <b>${esc(jsonTotal)} JSON + ${esc(tfidfTotal)} TF-IDF</b>
          <small>${esc(jsonColsText || '3 JSON schema blocks + 3 column-wise TF-IDF blocks')}</small>
        </div>
        <div class="arch-stage">
          <h4>2. Hop 1 Residual Conv</h4>
          <b>${esc(inDim)} &rarr; ${esc(hidDim)} (${esc(info.activation || 'GELU')})</b>
          <small>Self + neighbor gated conv (${esc(a1)}), ${esc(info.normalization || 'LayerNorm')}</small>
        </div>
        <div class="arch-stage">
          <h4>3. Hop 2 Residual Skip</h4>
          <b>${esc(hidDim)} &rarr; ${esc(hidDim)} (+ h1, ${esc(info.activation || 'GELU')})</b>
          <small>2-hop gated aggregation (${esc(a2)}) + skip, ${esc(info.normalization || 'LayerNorm')}</small>
        </div>
        <div class="arch-stage">
          <h4>4. Output (${esc(info.parameters ? info.parameters.toLocaleString() + ' params' : '32,693 params')})</h4>
          <b>${esc(hidDim)} &rarr; ${esc(outDim)} (Softmax)</b>
          <small>${esc(classes.join(', '))}${valAcc ? ` | ${esc(trainAcc)} / ${esc(valAcc)}` : ''}</small>
        </div>
      `;
    } catch {
      // keep fallback markup when ML service is offline
    }
  }

  async function refreshSession() {
    if (!token) {
      currentUser = null;
      cachedMembers = [];
      cachedPredictions = [];
      $('#session').textContent = 'Not signed in';
      $('#logoutBtn').classList.add('hidden');
      $('#roleStatValue').textContent = 'Guest Demo';
      $('#roleStatMeta').textContent = 'Sign in for cohort tools';
      updateNextActionBar();
      return;
    }
    try {
      const me = await api('/me');
      currentUser = me.user;
      $('#session').textContent = `${currentUser.name} (${currentUser.role}${currentUser.studentId ? ': ' + currentUser.studentId : ''})`;
      $('#logoutBtn').classList.remove('hidden');
      await Promise.all([loadCommunities(), loadRoleStats(), loadPredictionHistory()]);
      updateNextActionBar();
    } catch {
      token = '';
      currentUser = null;
      localStorage.removeItem('sig_token');
      $('#session').textContent = 'Not signed in';
      $('#logoutBtn').classList.add('hidden');
      updateNextActionBar();
    }
  }

  async function loadRoleStats() {
    if (!currentUser) return;
    if (currentUser.role === 'teacher') {
      try {
        const s = await api('/teacher/stats');
        $('#roleStatValue').textContent = `${s.communities} communities`;
        $('#roleStatMeta').textContent = `${s.studentRecords} records, ${s.activatedStudents} active, ${s.connections} edges`;
      } catch {
        $('#roleStatValue').textContent = 'Teacher';
        $('#roleStatMeta').textContent = 'Stats unavailable';
      }
    } else {
      $('#roleStatValue').textContent = currentUser.studentId || 'Student';
      $('#roleStatMeta').textContent = `${(currentUser.communityIds || []).length} enrolled community`;
    }
  }

  // ---- Communities, Invitations & Roster ----
  async function loadCommunities() {
    if (!token) return;
    try {
      communities = await api('/communities');
      if (!communities.length) {
        activeCommunityId = '';
        $('#communityList').innerHTML = '<div class="muted">No communities created or joined yet.</div>';
        $('#activeCommunitySelect').innerHTML = '<option value="">No communities available</option>';
        $('#importCommunity').innerHTML = '<option value="">No communities available</option>';
        updateNextActionBar();
        return;
      }
      if (!communities.some((c) => c._id === activeCommunityId)) {
        activeCommunityId = communities[0]._id;
        localStorage.setItem('sig_community', activeCommunityId);
      }

      $('#communityList').innerHTML = communities.map((c) => `
        <div class="list-item ${c._id === activeCommunityId ? 'active' : ''}">
          <div>
            <b>${esc(c.name)}</b><br>
            <small class="muted">${esc(c.department || 'General')}: ${(c.studentIds || []).length} roster IDs</small>
          </div>
          <button type="button" class="ghost small select-comm-btn" data-cid="${esc(c._id)}">${c._id === activeCommunityId ? 'Active' : 'Select'}</button>
        </div>
      `).join('');

      $$('.select-comm-btn').forEach((b) => {
        b.addEventListener('click', () => selectCommunity(b.dataset.cid));
      });

      const optionsHtml = communities.map((c) => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
      $('#activeCommunitySelect').innerHTML = optionsHtml;
      $('#activeCommunitySelect').value = activeCommunityId;
      $('#importCommunity').innerHTML = optionsHtml;
      $('#importCommunity').value = activeCommunityId;
      $('#graphSourceSelect').value = 'community';

      await onCommunityChanged();
    } catch (err) {
      $('#communityList').textContent = err.message;
    }
  }

  async function selectCommunity(cid) {
    activeCommunityId = cid;
    localStorage.setItem('sig_community', cid);
    $('#activeCommunitySelect').value = cid;
    $('#importCommunity').value = cid;
    $$('.select-comm-btn').forEach((b) => {
      const active = b.dataset.cid === cid;
      b.closest('.list-item')?.classList.toggle('active', active);
      b.textContent = active ? 'Active' : 'Select';
    });
    await onCommunityChanged();
    toast('Switched active community', 'info');
  }

  $('#activeCommunitySelect').addEventListener('change', (e) => {
    if (e.target.value) selectCommunity(e.target.value);
  });

  async function onCommunityChanged() {
    if (!activeCommunityId || !currentUser) return;
    await Promise.all([
      loadRosterAndPeers(),
      loadInvitations(),
      loadConnections(),
      loadActiveGraph()
    ]);
    updateNextActionBar();
  }

  function renderRosterTags() {
    const q = ($('#rosterSearch')?.value || '').trim().toLowerCase();
    const filtered = q
      ? cachedMembers.filter((m) =>
        m.studentId.toLowerCase().includes(q) || String(m.name || '').toLowerCase().includes(q))
      : cachedMembers;
    $('#rosterList').innerHTML = filtered.length
      ? filtered.map((m) => `<span class="tag">${esc(m.studentId)}: ${esc(m.name)}</span>`).join('')
      : '<span class="muted">No matching student records.</span>';
  }

  $('#rosterSearch')?.addEventListener('input', renderRosterTags);

  async function loadRosterAndPeers() {
    try {
      const members = await api(`/community/${activeCommunityId}/members`);
      cachedMembers = members;
      $('#rosterCount').textContent = String(members.length);
      renderRosterTags();

      const peers = members.filter((m) => !currentUser?.studentId || m.studentId !== currentUser.studentId);
      $('#peerSelect').innerHTML = '<option value="">Select peer student</option>' +
        peers.map((p) => `<option value="${esc(p.studentId)}">${esc(p.studentId)}: ${esc(p.name)}</option>`).join('');
    } catch (err) {
      $('#rosterList').textContent = err.message;
    }
  }

  async function loadInvitations() {
    if (!currentUser || currentUser.role !== 'teacher') {
      $('#inviteList').innerHTML = '<div class="muted">Teacher role required to manage invitations.</div>';
      return;
    }
    try {
      const invites = await api(`/invitations/${activeCommunityId}`);
      $('#inviteList').innerHTML = invites.length
        ? invites.map((inv) => `
          <div class="list-item">
            <div>
              <small>Created ${new Date(inv.createdAt).toLocaleDateString()} | Expires ${new Date(inv.expiresAt).toLocaleDateString()}</small><br>
              <span class="tag ${inv.revoked ? 'err' : 'ok'}">${inv.revoked ? 'Revoked' : 'Active'}</span>
            </div>
            ${inv.revoked ? '' : `<button type="button" class="danger revoke-inv-btn" data-iid="${esc(inv._id)}">Revoke</button>`}
          </div>
        `).join('')
        : '<div class="muted">No invitations created for this community yet.</div>';

      $$('.revoke-inv-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api(`/invitations/${btn.dataset.iid}`, { method: 'DELETE' });
          toast('Invitation revoked', 'ok');
          await loadInvitations();
        });
      });
    } catch (err) {
      $('#inviteList').textContent = err.message;
    }
  }

  $('#createInviteBtn').addEventListener('click', async () => {
    if (!activeCommunityId) {
      toast('Select or create a community first', 'err');
      return;
    }
    const btn = $('#createInviteBtn');
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Generating...');
    try {
      const days = Number($('#inviteDays').value) || 7;
      const res = await api('/invitations', {
        method: 'POST',
        body: JSON.stringify({ communityId: activeCommunityId, expiresInDays: days })
      });
      const box = $('#inviteResult');
      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="section-head-tight" style="margin-bottom:6px">
          <div><b>Invite URL:</b> <code>${esc(res.inviteUrl)}</code></div>
          <button type="button" class="ghost small" id="copyInviteUrlBtn">Copy URL</button>
        </div>
        <div class="muted">Token: <code>${esc(res.token)}</code> | Expires ${new Date(res.expiresAt).toLocaleString()}</div>
      `;
      $('#copyInviteUrlBtn')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(res.inviteUrl);
          $('#copyInviteUrlBtn').textContent = 'Copied';
          toast('Invite link copied to clipboard', 'ok');
        } catch {
          $('#copyInviteUrlBtn').textContent = 'Copy manually';
        }
      });
      toast('Invitation link generated', 'ok');
      await loadInvitations();
    } catch (err) {
      const box = $('#inviteResult');
      box.classList.remove('hidden');
      box.textContent = err.message;
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  });

  // ---- Auth Forms ----
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const f = new FormData(e.target);
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Signing in...');
    try {
      const r = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: f.get('identifier'), password: f.get('password') })
      });
      token = r.token;
      localStorage.setItem('sig_token', token);
      setMsg($('#loginMsg'), 'Signed in successfully.');
      toast(`Signed in as ${r.user.name}`, 'ok');
      await refreshSession();
      navigateTo('overview');
    } catch (err) {
      setMsg($('#loginMsg'), err.message, true);
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  });

  $('#activateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const f = new FormData(e.target);
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Activating...');
    try {
      const r = await api('/students/activate', {
        method: 'POST',
        body: JSON.stringify({
          token: f.get('token'),
          studentId: f.get('studentId'),
          name: f.get('name'),
          password: f.get('password'),
          consent: f.get('consent') === 'on'
        })
      });
      setMsg($('#activateMsg'), r.message || 'Account activated. You can now sign in.');
      toast('Student account activated', 'ok');
      e.target.reset();
    } catch (err) {
      setMsg($('#activateMsg'), err.message, true);
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  });

  $('#setupTeacherForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const f = new FormData(e.target);
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Creating...');
    try {
      const r = await api('/auth/setup-teacher', {
        method: 'POST',
        headers: { 'x-setup-key': String(f.get('setupKey') || '') },
        body: JSON.stringify({
          name: f.get('name'),
          email: f.get('email'),
          password: f.get('password')
        })
      });
      setMsg($('#setupMsg'), `${r.message}. Switch to Sign In to log in.`);
      toast('Teacher account created', 'ok');
      e.target.reset();
    } catch (err) {
      setMsg($('#setupMsg'), err.message, true);
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  });

  $('#logoutBtn').addEventListener('click', () => {
    token = '';
    localStorage.removeItem('sig_token');
    $('#graphSourceSelect').value = 'reference';
    refreshSession();
    loadActiveGraph();
    toast('Signed out', 'info');
  });

  // ---- Teacher Community & Guided 4-Step CSV Import ----
  $('#communityForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api('/communities', {
        method: 'POST',
        body: JSON.stringify({ name: f.get('name'), department: f.get('department') })
      });
      e.target.reset();
      setMsg($('#communityMsg'), 'Community created.');
      toast('Community created', 'ok');
      await Promise.all([loadCommunities(), loadRoleStats()]);
    } catch (err) {
      setMsg($('#communityMsg'), err.message, true);
      toast(err.message, 'err');
    }
  });

  $('#downloadSampleCsv').addEventListener('click', () => {
    const sample = [
      'student_id,name,content_engagement_rate,discussion_participation,knowledge_sharing_frequency,content_creation_rate,interaction_diversity,learning_activity',
      'S1001,Aarav Sharma,"{""Discord"": 45, ""YouTube"": 35, ""GitHub"": 20}","Highly active; participates daily across technical forums and helps answer questions.","Shares cheat sheets and curated course notes several times a week.","Occasional creator; posts tutorials twice a month.","{""Education & Study"": 60, ""Science"": 25, ""Photography"": 15}","{""Online courses (Coursera/Udemy/NPTEL)"": 70, ""Coding practice platforms"": 30}"',
      'S1002,Meera Nair,"{""Instagram"": 65, ""YouTube"": 25, ""Reddit"": 10}","Rarely joins discussions; comments only when tagged.","Never shares links or resources with peers.","No original posts in the last month; purely a consumer.","{""Entertainment & Movies"": 55, ""Sports"": 30, ""Travel"": 15}","{""YouTube tutorials"": 100}"'
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_student_roster.csv';
    a.click();
    URL.revokeObjectURL(url);
  });

  function setStepperState(currentStep, doneUpTo = 0) {
    $$('#importStepper .step-item').forEach((el) => {
      const s = Number(el.dataset.step);
      el.classList.toggle('is-current', s === currentStep);
      el.classList.toggle('is-done', s <= doneUpTo);
    });
  }

  function parseCsvPreviewRows(text, maxRows = 6) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        row.push(field);
        if (row.some((cell) => cell.trim() !== '')) rows.push(row);
        row = [];
        field = '';
        if (rows.length >= maxRows) break;
      } else {
        field += ch;
      }
    }
    if ((field !== '' || row.length) && rows.length < maxRows) {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    }
    return rows;
  }

  const csvDropzone = $('#csvDropzone');
  const csvFileInput = $('#csvFile');

  async function inspectSelectedCsv() {
    const f = csvFileInput.files[0];
    const previewBox = $('#csvPreviewBox');
    if (!f) {
      $('#csvFileSummary').textContent = 'No file selected.';
      setStepperState(1, 0);
      previewBox.textContent = 'Select a CSV file to validate headers and preview the first 5 rows before importing.';
      return;
    }
    $('#csvFileSummary').textContent = `${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`;
    setStepperState(2, 1);

    const text = await f.text();
    const parsed = parseCsvPreviewRows(text, 6);
    if (!parsed.length) {
      previewBox.innerHTML = '<span class="tag err">Empty CSV file</span>';
      return;
    }
    const headers = parsed[0].map((h) => h.trim());
    const hasId = headers.includes('student_id') || headers.includes('user_id');
    const missing = ['name', ...REQUIRED_FEATURES].filter((c) => !headers.includes(c));
    if (!hasId) missing.unshift('student_id|user_id');

    const statusLine = missing.length
      ? `<div class="notice">Missing required column(s): <code>${esc(missing.join(', '))}</code></div>`
      : `<div class="notice">Headers validated (${headers.length} columns). Ready to confirm import.</div>`;

    if (!missing.length) setStepperState(3, 2);

    const previewRows = parsed.slice(1, 6);
    const idIdx = headers.indexOf('student_id') !== -1 ? headers.indexOf('student_id') : headers.indexOf('user_id');
    const nameIdx = headers.indexOf('name');
    const tableHtml = previewRows.length ? `
      <table class="mt-16">
        <thead><tr><th>ID</th><th>Name</th><th>Engagement Sample</th></tr></thead>
        <tbody>
          ${previewRows.map((r) => `
            <tr>
              <td><code>${esc(r[idIdx] || '')}</code></td>
              <td>${esc(r[nameIdx] || '')}</td>
              <td class="muted">${esc(String(r[headers.indexOf('discussion_participation')] || '').slice(0, 48))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : '<p class="muted">No data rows found.</p>';

    previewBox.innerHTML = statusLine + tableHtml;
  }

  csvFileInput.addEventListener('change', inspectSelectedCsv);
  csvDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    csvDropzone.classList.add('is-dragover');
  });
  csvDropzone?.addEventListener('dragleave', () => csvDropzone.classList.remove('is-dragover'));
  csvDropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    csvDropzone.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) {
      csvFileInput.files = e.dataTransfer.files;
      inspectSelectedCsv();
    }
  });

  $('#importForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const file = csvFileInput.files[0];
    const communityId = $('#importCommunity').value;
    if (!file || !communityId) {
      setMsg($('#uploadMsg'), 'Choose a community and CSV file.', true);
      return;
    }
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Importing...');
    try {
      const csv = await file.text();
      const r = await api('/students/import', {
        method: 'POST',
        body: JSON.stringify({ communityId, csv })
      });
      setStepperState(4, 4);
      setMsg($('#uploadMsg'), `Imported/updated: ${r.imported}; rejected: ${r.rejected.length}.`);
      toast(`Imported ${r.imported} student record(s)`, 'ok');
      const rejEl = $('#uploadRejected');
      if (r.rejected.length) {
        rejEl.classList.remove('hidden');
        rejEl.innerHTML = `<div class="notice">${r.rejected.slice(0, 8).map((x) => `Row ${x.row} (${esc(x.studentId)}): ${esc(x.reason)}`).join('<br>')}</div>`;
      } else {
        rejEl.classList.add('hidden');
      }
      await Promise.all([loadCommunities(), loadRoleStats()]);
    } catch (err) {
      setMsg($('#uploadMsg'), err.message, true);
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  });

  // ---- Student Connections ----
  async function loadConnections() {
    if (!activeCommunityId || !token) return;
    try {
      const edges = await api(`/connections/${activeCommunityId}`);
      if (!edges.length) {
        $('#connectionList').innerHTML = '<div class="muted">No student-declared connections in this community yet.</div>';
        return;
      }
      $('#connectionList').innerHTML = edges.map((e) => {
        const involvesMe = currentUser?.role === 'student' &&
          (e.source === currentUser.studentId || e.target === currentUser.studentId);
        const peerId = e.source === currentUser?.studentId ? e.target : e.source;
        return `
          <div class="list-item">
            <div><code>${esc(e.source)}</code> &harr; <code>${esc(e.target)}</code></div>
            ${involvesMe ? `<button type="button" class="danger remove-conn-btn" data-peer="${esc(peerId)}">Remove</button>` : '<span class="muted">Undirected</span>'}
          </div>
        `;
      }).join('');

      $$('.remove-conn-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api('/connections', {
              method: 'DELETE',
              body: JSON.stringify({ communityId: activeCommunityId, targetStudentId: btn.dataset.peer })
            });
            setMsg($('#connMsg'), `Removed connection with ${btn.dataset.peer}.`);
            toast(`Removed connection with ${btn.dataset.peer}`, 'info');
            await Promise.all([loadConnections(), loadActiveGraph(), loadRoleStats()]);
          } catch (err) {
            setMsg($('#connMsg'), err.message, true);
            toast(err.message, 'err');
          }
        });
      });
    } catch (err) {
      $('#connectionList').textContent = err.message;
    }
  }

  $('#addConnectionBtn').addEventListener('click', async () => {
    const targetStudentId = $('#peerSelect').value;
    if (!activeCommunityId || !targetStudentId) {
      setMsg($('#connMsg'), 'Select a peer student first.', true);
      return;
    }
    try {
      const r = await api('/connections', {
        method: 'POST',
        body: JSON.stringify({ communityId: activeCommunityId, targetStudentId })
      });
      setMsg($('#connMsg'), r.message);
      toast(`Connected with ${targetStudentId}`, 'ok');
      await Promise.all([loadConnections(), loadActiveGraph(), loadRoleStats()]);
    } catch (err) {
      setMsg($('#connMsg'), err.message, true);
      toast(err.message, 'err');
    }
  });

  // ---- Interactive Canvas Graph Explorer (On-Demand Rendering, Zero Background Spin) ----
  const canvas = $('#graphCanvas');
  const ctx = canvas.getContext('2d');
  const tooltipEl = $('#graphTooltip');
  const inspectorBox = $('#inspectorPanelBox');

  const graphState = {
    nodes: [],
    edges: [],
    selectedId: null,
    hoveredId: null,
    search: '',
    categoryFilter: 'all',
    zoom: 1,
    panX: 0,
    panY: 0,
    draggingNode: null,
    panning: false,
    lastMouse: { x: 0, y: 0 },
    simTicks: 0,
    revealAlpha: 1,
    rafId: null
  };

  function getThemeGraphColors() {
    return {
      edge: cssVar('--graph-edge', 'rgba(198,203,210,0.18)'),
      edgeActive: cssVar('--graph-edge-active', '#F20D3A'),
      label: cssVar('--graph-label', '#E3E6EB'),
      stroke: cssVar('--graph-stroke', '#08090B'),
      self: cssVar('--crimson-laser', '#F20D3A'),
      catalyst: cssVar('--cat-catalyst', '#E59B38'),
      collaborator: cssVar('--cat-collaborator', '#3EB489'),
      observer: cssVar('--cat-observer', '#7FA6E8'),
      fallback: cssVar('--silver-chrome', '#C6CBD2')
    };
  }

  let paletteCache = getThemeGraphColors();
  window.addEventListener('edunexus:themechange', () => {
    paletteCache = getThemeGraphColors();
    requestDraw();
  });

  function classColor(node) {
    if (node.isSelf) return paletteCache.self;
    const k = classKey(node.class);
    if (k === 'catalyst') return paletteCache.catalyst;
    if (k === 'collaborator') return paletteCache.collaborator;
    if (k === 'observer') return paletteCache.observer;
    return paletteCache.fallback;
  }

  function drawNodeShape(node, r) {
    const k = classKey(node.class);
    ctx.beginPath();
    if (node.isSelf) {
      ctx.rect(node.x - r, node.y - r, r * 2, r * 2);
    } else if (k === 'catalyst') {
      ctx.moveTo(node.x, node.y - r * 1.15);
      ctx.lineTo(node.x + r * 1.15, node.y);
      ctx.lineTo(node.x, node.y + r * 1.15);
      ctx.lineTo(node.x - r * 1.15, node.y);
      ctx.closePath();
    } else if (k === 'observer') {
      ctx.moveTo(node.x, node.y - r * 1.15);
      ctx.lineTo(node.x + r * 1.05, node.y + r * 0.9);
      ctx.lineTo(node.x - r * 1.05, node.y + r * 0.9);
      ctx.closePath();
    } else {
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    }
  }

  function layoutGraph(nodes, edges) {
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const simNodes = nodes.map((n, i) => {
      const angle = (i / Math.max(nodes.length, 1)) * Math.PI * 2;
      const radius = Math.min(w, h) * 0.34;
      return {
        ...n,
        x: cx + Math.cos(angle) * radius + (Math.sin(i * 7) * 18),
        y: cy + Math.sin(angle) * radius + (Math.cos(i * 11) * 18),
        vx: 0,
        vy: 0
      };
    });
    const byId = new Map(simNodes.map((n) => [n.id, n]));
    const simEdges = edges.map((e) => ({ a: byId.get(e.source), b: byId.get(e.target) })).filter((e) => e.a && e.b);

    graphState.nodes = simNodes;
    graphState.edges = simEdges;
    graphState.simTicks = 110;
    graphState.zoom = 1;
    graphState.panX = 0;
    graphState.panY = 0;

    if (window.EdunexusMotion?.prefersReduced()) {
      while (graphState.simTicks > 0) stepSimulation();
      graphState.revealAlpha = 1;
    } else {
      graphState.revealAlpha = 0.08;
    }
    requestDraw();
  }

  function stepSimulation() {
    const nodes = graphState.nodes;
    if (!nodes.length || graphState.simTicks <= 0) return;
    graphState.simTicks -= 1;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const kRepel = nodes.length > 60 ? 850 : 1800;

    for (let i = 0; i < nodes.length; i += 1) {
      const n1 = nodes[i];
      n1.vx += (cx - n1.x) * 0.012;
      n1.vy += (cy - n1.y) * 0.012;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const n2 = nodes[j];
        const dx = n1.x - n2.x;
        const dy = n1.y - n2.y;
        const d2 = dx * dx + dy * dy + 16;
        const f = kRepel / d2;
        const fx = dx * f;
        const fy = dy * f;
        n1.vx += fx;
        n1.vy += fy;
        n2.vx -= fx;
        n2.vy -= fy;
      }
    }

    for (const e of graphState.edges) {
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const targetLen = nodes.length > 60 ? 48 : 85;
      const force = (dist - targetLen) * 0.035;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      e.a.vx += fx;
      e.a.vy += fy;
      e.b.vx -= fx;
      e.b.vy -= fy;
    }

    for (const n of nodes) {
      if (graphState.draggingNode === n) continue;
      n.vx *= 0.82;
      n.vy *= 0.82;
      n.x += Math.max(-14, Math.min(14, n.vx));
      n.y += Math.max(-14, Math.min(14, n.vy));
    }
  }

  function nodeMatchesFilter(n) {
    const q = graphState.search.trim().toLowerCase();
    const cat = graphState.categoryFilter;
    const textOk = !q || n.id.toLowerCase().includes(q) || String(n.label || '').toLowerCase().includes(q);
    const catOk = cat === 'all' || classKey(n.class) === cat;
    return textOk && catOk;
  }

  function drawFrame() {
    graphState.rafId = null;
    stepSimulation();
    if (graphState.revealAlpha < 1) {
      graphState.revealAlpha = Math.min(1, graphState.revealAlpha + 0.07);
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.globalAlpha = graphState.revealAlpha;
    ctx.translate(canvas.width / 2 + graphState.panX, canvas.height / 2 + graphState.panY);
    ctx.scale(graphState.zoom, graphState.zoom);
    ctx.translate(-canvas.width / 2, -canvas.height / 2);

    const sel = graphState.selectedId || graphState.hoveredId;
    const neighborSet = new Set();
    if (sel) {
      graphState.edges.forEach((e) => {
        if (e.a.id === sel) neighborSet.add(e.b.id);
        if (e.b.id === sel) neighborSet.add(e.a.id);
      });
    }

    for (const e of graphState.edges) {
      const highlight = sel && (e.a.id === sel || e.b.id === sel);
      ctx.strokeStyle = highlight ? paletteCache.edgeActive : paletteCache.edge;
      ctx.lineWidth = highlight ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(e.a.x, e.a.y);
      ctx.lineTo(e.b.x, e.b.y);
      ctx.stroke();
    }

    const q = graphState.search.trim();
    for (const n of graphState.nodes) {
      const matches = nodeMatchesFilter(n);
      const isSelected = n.id === graphState.selectedId;
      const isHovered = n.id === graphState.hoveredId;
      const isNbr = neighborSet.has(n.id);
      const r = Math.min(14, 4.5 + Math.sqrt(n.degree || 0) * 1.4);

      ctx.globalAlpha = graphState.revealAlpha * (matches ? (sel && !isSelected && !isHovered && !isNbr ? 0.3 : 1) : 0.12);
      ctx.fillStyle = classColor(n);
      drawNodeShape(n, isSelected || isHovered ? r + 2.5 : r);
      ctx.fill();

      if (isSelected || isHovered || isNbr || graphState.nodes.length <= 35) {
        ctx.strokeStyle = isSelected ? paletteCache.label : paletteCache.stroke;
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.stroke();
      }

      if (isSelected || isHovered || graphState.nodes.length <= 28 || (q && matches)) {
        ctx.fillStyle = paletteCache.label;
        ctx.font = '11px "IBM Plex Mono", Consolas, monospace';
        ctx.fillText(n.id, n.x + r + 4, n.y + 3);
      }
    }
    ctx.restore();

    if (graphState.simTicks > 0 || graphState.revealAlpha < 1 || graphState.draggingNode || graphState.panning) {
      requestDraw();
    }
  }

  function requestDraw() {
    if (graphState.rafId == null) {
      graphState.rafId = requestAnimationFrame(drawFrame);
    }
  }

  window.addEventListener('pagehide', () => {
    if (graphState.rafId != null) cancelAnimationFrame(graphState.rafId);
  });

  function toWorldCoords(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = (evt.clientX - rect.left) * scaleX;
    const cy = (evt.clientY - rect.top) * scaleY;
    const wx = (cx - canvas.width / 2 - graphState.panX) / graphState.zoom + canvas.width / 2;
    const wy = (cy - canvas.height / 2 - graphState.panY) / graphState.zoom + canvas.height / 2;
    return { wx, wy, cx, cy, localX: evt.clientX - rect.left, localY: evt.clientY - rect.top };
  }

  function inspectNode(node) {
    if (!node) return;
    graphState.selectedId = node.id;
    inspectorBox?.classList.add('has-selection');
    const nbrs = [];
    graphState.edges.forEach((e) => {
      if (e.a.id === node.id) nbrs.push(e.b);
      else if (e.b.id === node.id) nbrs.push(e.a);
    });
    $('#nodeInspector').innerHTML = `
      <div><b>${esc(node.id)}</b>${node.label && node.label !== node.id ? ` (${esc(node.label)})` : ''}</div>
      <div class="muted">Degree: ${node.degree} ${node.class ? `| Category: <span class="tag ${esc(classKey(node.class))}">${esc(node.class)}</span>` : ''}</div>
      <div class="subblock">
        <h4>Neighbors (${nbrs.length})</h4>
        <div class="pill-grid">${nbrs.length ? nbrs.map((nb) => `<button type="button" class="tag clickable-tag ${esc(classKey(nb.class))}" data-jump-id="${esc(nb.id)}">${esc(nb.id)}${nb.class ? ` (${esc(nb.class)})` : ''}</button>`).join('') : '<span class="muted">Isolated node</span>'}</div>
      </div>
    `;
    $$('[data-jump-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = graphState.nodes.find((n) => n.id === btn.dataset.jumpId);
        if (target) inspectNode(target);
      });
    });
    requestDraw();
  }

  canvas.addEventListener('mousedown', (evt) => {
    const { wx, wy, cx, cy } = toWorldCoords(evt);
    graphState.lastMouse = { x: cx, y: cy };
    const hit = graphState.nodes.find((n) => Math.hypot(n.x - wx, n.y - wy) <= 13);
    if (hit) {
      graphState.draggingNode = hit;
      inspectNode(hit);
    } else {
      graphState.panning = true;
    }
    requestDraw();
  });

  canvas.addEventListener('mousemove', (evt) => {
    const { wx, wy, localX, localY } = toWorldCoords(evt);
    if (!graphState.draggingNode && !graphState.panning) {
      const hit = graphState.nodes.find((n) => Math.hypot(n.x - wx, n.y - wy) <= 12);
      const prevHover = graphState.hoveredId;
      graphState.hoveredId = hit ? hit.id : null;
      if (prevHover !== graphState.hoveredId) requestDraw();
      if (hit && tooltipEl) {
        tooltipEl.classList.remove('hidden');
        tooltipEl.textContent = `${hit.id} | deg=${hit.degree}${hit.class ? ' | ' + hit.class : ''}`;
        tooltipEl.style.left = `${Math.min(canvas.clientWidth - 180, Math.max(8, localX + 12))}px`;
        tooltipEl.style.top = `${Math.max(8, localY - 26)}px`;
        canvas.style.cursor = 'pointer';
      } else if (tooltipEl) {
        tooltipEl.classList.add('hidden');
        canvas.style.cursor = 'grab';
      }
    }
  });

  canvas.addEventListener('mouseleave', () => {
    if (graphState.hoveredId !== null) {
      graphState.hoveredId = null;
      requestDraw();
    }
    tooltipEl?.classList.add('hidden');
  });

  window.addEventListener('mousemove', (evt) => {
    if (!graphState.draggingNode && !graphState.panning) return;
    const { wx, wy, cx, cy } = toWorldCoords(evt);
    if (graphState.draggingNode) {
      graphState.draggingNode.x = wx;
      graphState.draggingNode.y = wy;
    } else if (graphState.panning) {
      graphState.panX += cx - graphState.lastMouse.x;
      graphState.panY += cy - graphState.lastMouse.y;
      graphState.lastMouse = { x: cx, y: cy };
    }
    requestDraw();
  });

  window.addEventListener('mouseup', () => {
    graphState.draggingNode = null;
    graphState.panning = false;
  });

  canvas.addEventListener('wheel', (evt) => {
    evt.preventDefault();
    const factor = evt.deltaY < 0 ? 1.12 : 0.89;
    graphState.zoom = Math.max(0.35, Math.min(3.5, graphState.zoom * factor));
    requestDraw();
  }, { passive: false });

  $('#graphSearch').addEventListener('input', (e) => {
    graphState.search = e.target.value;
    requestDraw();
  });
  $$('#graphCategoryFilters [data-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      graphState.categoryFilter = chip.dataset.cat;
      $$('#graphCategoryFilters [data-cat]').forEach((c) => c.classList.toggle('active', c === chip));
      requestDraw();
    });
  });
  $('#relayoutGraphBtn').addEventListener('click', () => {
    graphState.simTicks = 120;
    requestDraw();
  });
  $('#resetZoomBtn').addEventListener('click', () => {
    graphState.zoom = 1;
    graphState.panX = 0;
    graphState.panY = 0;
    requestDraw();
  });

  async function loadActiveGraph() {
    const src = $('#graphSourceSelect').value;
    try {
      if (src === 'reference') {
        const g = await api('/public/graph-summary?limit=120');
        if (Array.isArray(g.stats?.classes) && g.stats.classes.length === 3) {
          activeClasses = g.stats.classes.map(String);
        }
        layoutGraph(g.sample_subgraph.nodes, g.sample_subgraph.edges);
        const st = g.stats;
        const assort = st.class_assortativity ?? st.personality_assortativity;
        window.EdunexusCharts?.renderDistributionBar($('#graphDistBar'), st.class_distribution, activeClasses);
        const srcTag = st.label_source === 'model_predictions' ? 'Model-predicted categories' : 'Ground-truth categories';
        $('#graphMetaBar').textContent =
          `Base Network: ${st.nodes} nodes, ${st.edges} edges | Homophily: ${(st.edge_homophily * 100).toFixed(1)}% | Assortativity: ${assort ?? 'n/a'} | ${srcTag} | Sample: ${g.sample_subgraph.node_count} nodes`;
      } else {
        if ($('#graphDistBar')) $('#graphDistBar').innerHTML = '';
        if (!token || !activeCommunityId) {
          layoutGraph([], []);
          $('#graphMetaBar').textContent = 'Sign in and select a community to view its graph.';
          return;
        }
        const g = await api(`/community/${activeCommunityId}/graph`);
        layoutGraph(g.nodes, g.edges);
        $('#graphMetaBar').textContent =
          `Community "${g.community.name}": ${g.nodes.length} students, ${g.edges.length} declared undirected edges`;
      }
      graphState.selectedId = null;
      inspectorBox?.classList.remove('has-selection');
      $('#nodeInspector').textContent = 'Click any node in the graph canvas to inspect its degree, category, and direct neighborhood.';
    } catch (err) {
      $('#graphMetaBar').textContent = err.message;
    }
  }

  $('#graphSourceSelect').addEventListener('change', loadActiveGraph);

  // ---- Predictions & Explainability ----
  function renderProbBars(probs, title, badgeClass, classes = activeClasses) {
    return `
      <div class="subblock">
        <div class="section-head-tight">
          <b>${esc(title)}</b>
          <span class="tag ${esc(classKey(badgeClass))}">${esc(badgeClass)}</span>
        </div>
        ${classes.map((cls) => {
          const val = Number(probs?.[cls] || 0);
          const key = classKey(cls);
          return `
            <div class="prob-row">
              <div class="prob-label"><span>${esc(cls)}</span><span>${val.toFixed(2)}%</span></div>
              <div class="bar-track"><div class="bar-fill bar-${esc(key)}" data-target-width="${val.toFixed(2)}" style="width:${Math.min(100, val)}%"></div></div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPredictionHistoryTable() {
    const body = $('#predictionHistoryBody');
    const q = ($('#historySearch')?.value || '').trim().toLowerCase();
    const filterMode = $('#historyFilter')?.value || 'all';

    const filtered = cachedPredictions.filter((p) => {
      const isLegacy = Boolean(p.isLegacy) || !activeClasses.includes(p.predictedClass);
      if (filterMode === 'baseline' && p.kind !== 'baseline') return false;
      if (filterMode === 'updated' && p.kind !== 'updated') return false;
      if (filterMode === 'active' && isLegacy) return false;
      if (filterMode === 'legacy' && !isLegacy) return false;
      if (q) {
        const hay = `${p.predictedClass} ${p.kind} ${p.modelVersion || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      body.innerHTML = '<tr><td colspan="7" class="muted">No matching prediction runs.</td></tr>';
      return;
    }

    body.innerHTML = filtered.slice().reverse().map((p) => {
      const isLegacy = Boolean(p.isLegacy) || !activeClasses.includes(p.predictedClass);
      const clsTag = `<span class="tag ${esc(classKey(p.predictedClass))}">${esc(p.predictedClass)}</span>`;
      if (isLegacy) {
        const legacyProbs = Object.entries(p.probabilities || {})
          .map(([k, v]) => `${k}: ${Number(v || 0).toFixed(2)}%`)
          .join(', ');
        return `
          <tr>
            <td>${new Date(p.createdAt).toLocaleString()}</td>
            <td><code>${esc(p.kind)}</code></td>
            <td>${clsTag} <span class="tag legacy" title="Saved under previous model checkpoint (${esc(legacyProbs)})">Legacy</span></td>
            <td class="muted" colspan="3" title="${esc(legacyProbs)}">Legacy checkpoint (${esc(legacyProbs)})</td>
            <td>${p.graphInfo?.communityEdges ?? p.graphVersion ?? 0}</td>
          </tr>
        `;
      }
      return `
        <tr>
          <td>${new Date(p.createdAt).toLocaleString()}</td>
          <td><code>${esc(p.kind)}</code></td>
          <td>${clsTag}</td>
          <td>${Number(p.probabilities?.Catalyst || 0).toFixed(2)}</td>
          <td>${Number(p.probabilities?.Collaborator || 0).toFixed(2)}</td>
          <td>${Number(p.probabilities?.Observer || 0).toFixed(2)}</td>
          <td>${p.graphInfo?.communityEdges ?? p.graphVersion ?? 0}</td>
        </tr>
      `;
    }).join('');
  }

  function renderPredictionHistory(items, animateBars = false) {
    cachedPredictions = items;
    renderPredictionHistoryTable();

    const activeItems = items.filter((p) => !p.isLegacy && activeClasses.includes(p.predictedClass));
    const latestBase = activeItems.filter((p) => p.kind === 'baseline').slice(-1)[0];
    const latestUpd = activeItems.filter((p) => p.kind === 'updated').slice(-1)[0];
    const compEl = $('#predictionComparison');
    if (latestBase || latestUpd) {
      const parts = [];
      if (latestBase) parts.push(renderProbBars(latestBase.probabilities, 'Latest Baseline (Isolated)', latestBase.predictedClass, activeClasses));
      if (latestUpd) parts.push(renderProbBars(latestUpd.probabilities, 'Latest Updated (Community Graph)', latestUpd.predictedClass, activeClasses));
      if (latestBase && latestUpd) {
        const deltas = activeClasses.map((c) => {
          const d = (latestUpd.probabilities?.[c] || 0) - (latestBase.probabilities?.[c] || 0);
          return `${c}: ${d >= 0 ? '+' : ''}${d.toFixed(2)} pp`;
        }).join(' | ');
        parts.push(`<div class="notice">Graph shift (Updated minus Baseline): ${esc(deltas)}</div>`);
      }
      parts.push('<div class="muted" style="margin-top:8px;font-size:12px;">Model predictions are statistical associations derived from the 6 engagement features and graph context, not causal effects or permanent student labels.</div>');
      compEl.innerHTML = parts.join('');
      if (animateBars) {
        compEl.querySelectorAll('.bar-fill[data-target-width]').forEach((bar) => {
          window.EdunexusMotion?.animateWidth(bar, bar.dataset.targetWidth);
        });
      }
    } else if (items.length) {
      compEl.innerHTML = '<div class="notice">Only legacy checkpoint predictions are recorded so far. Run Baseline or Updated above to evaluate with the active Catalyst / Collaborator / Observer model.</div>';
    }
  }

  $('#historySearch')?.addEventListener('input', renderPredictionHistoryTable);
  $('#historyFilter')?.addEventListener('change', renderPredictionHistoryTable);

  $('#exportHistoryCsvBtn')?.addEventListener('click', () => {
    if (!cachedPredictions.length) {
      toast('No prediction history available to export', 'info');
      return;
    }
    const lines = ['createdAt,kind,predictedClass,isLegacy,Catalyst,Collaborator,Observer,communityEdges'];
    cachedPredictions.forEach((p) => {
      const isLeg = Boolean(p.isLegacy) || !activeClasses.includes(p.predictedClass);
      lines.push([
        new Date(p.createdAt).toISOString(),
        p.kind,
        p.predictedClass,
        isLeg,
        Number(p.probabilities?.Catalyst || 0).toFixed(2),
        Number(p.probabilities?.Collaborator || 0).toFixed(2),
        Number(p.probabilities?.Observer || 0).toFixed(2),
        p.graphInfo?.communityEdges ?? p.graphVersion ?? 0
      ].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'edunexus_prediction_history.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast('Exported prediction history CSV', 'ok');
  });

  async function loadPredictionHistory(animateBars = false) {
    if (!currentUser || currentUser.role !== 'student') return;
    try {
      const items = await api('/predictions/me');
      renderPredictionHistory(items, animateBars);
    } catch {
      // ignore for non-student
    }
  }

  async function runPrediction(kind) {
    if (!activeCommunityId) {
      setMsg($('#predictMsg'), 'Select an active community first.', true);
      toast('Select an active community first', 'err');
      return;
    }
    const btn = kind === 'baseline' ? $('#runBaselineBtn') : $('#runUpdatedBtn');
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Running...');
    try {
      const res = await api('/predict', {
        method: 'POST',
        body: JSON.stringify({ communityId: activeCommunityId, kind })
      });
      setMsg(
        $('#predictMsg'),
        `Saved ${kind} prediction: ${res.prediction.predictedClass} (${res.graph?.community_edges ?? 0} community edges active).`
      );
      toast(`${kind} prediction: ${res.prediction.predictedClass}`, 'ok');
      await loadPredictionHistory(true);
      updateNextActionBar();
    } catch (err) {
      setMsg($('#predictMsg'), err.message, true);
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  }

  $('#runBaselineBtn').addEventListener('click', () => runPrediction('baseline'));
  $('#runUpdatedBtn').addEventListener('click', () => runPrediction('updated'));

  $('#explainBtn').addEventListener('click', async () => {
    if (!activeCommunityId) {
      toast('Sign in as a student and select a community first', 'err');
      return;
    }
    const btn = $('#explainBtn');
    const panel = $('#explainPanel');
    const chartBox = $('#explainMaskChart');
    window.EdunexusMotion?.setButtonLoading(btn, true, 'Computing...');
    panel.textContent = 'Computing 6-feature masking sensitivity and Gradient x Input attributions...';
    try {
      const res = await api('/ml/explain', {
        method: 'POST',
        body: JSON.stringify({ communityId: activeCommunityId, kind: 'updated' })
      });
      if (chartBox) {
        chartBox.innerHTML = '';
        if ((res.feature_group_attributions || []).length) {
          chartBox.className = 'chart-box';
          window.EdunexusCharts?.renderMaskingSensitivityChart(
            chartBox,
            res.feature_group_attributions,
            res.predicted_class
          );
        }
      }
      const groupsHtml = (res.feature_group_attributions || []).map((g) => `
        <div class="list-item">
          <div>
            <code>${esc(g.feature)}</code>
            <small class="muted"> (${esc(g.kind)}, ${esc(g.dimensions)} dims)</small>
          </div>
          <span class="tag ${g.direction === 'supports' ? 'ok' : 'err'}">${g.mask_sensitivity_pp >= 0 ? '+' : ''}${g.mask_sensitivity_pp} pp</span>
        </div>
      `).join('');
      const termsHtml = (res.top_feature_attributions || res.top_tfidf_attributions || []).slice(0, 8).map((t) => `
        <div class="list-item">
          <code>${esc(t.term)}</code>
          <span class="tag ${t.direction === 'supports' ? 'ok' : 'err'}">${t.direction} (${t.attribution >= 0 ? '+' : ''}${t.attribution})</span>
        </div>
      `).join('');
      const nbrsHtml = (res.neighbors || []).length
        ? res.neighbors.map((n) => `<span class="tag ${esc(classKey(n.predicted_class))}">${esc(n.student_id)}: ${esc(n.predicted_class)}</span>`).join('')
        : '<span class="muted">No direct community neighbors connected.</span>';
      const shiftHtml = (res.classes || activeClasses).map((c) => {
        const u = Number(res.updated_probabilities?.[c] || 0).toFixed(2);
        const d = Number(res.graph_shift_delta?.[c] || 0);
        return `${esc(c)}: ${u}% (${d >= 0 ? '+' : ''}${d.toFixed(2)} pp)`;
      }).join(' | ');
      const gates = res.learned_gates || {};
      const gateNote = gates.hop1_self_alpha != null
        ? ` | Hop gates: alpha1=${gates.hop1_self_alpha}, alpha2=${gates.hop2_self_alpha}`
        : '';
      panel.innerHTML = `
        <div class="muted">Target category: <span class="tag ${esc(classKey(res.predicted_class))}">${esc(res.predicted_class)}</span> | Direct edges: ${res.graph?.direct_edges || 0}${esc(gateNote)}</div>
        <div class="muted" style="margin-top:6px;font-size:12px;">${shiftHtml}</div>
        ${groupsHtml ? `<div class="subblock"><h4>6-Feature Masking Sensitivity (${esc(res.predicted_class)})</h4><div class="list-stack">${groupsHtml}</div></div>` : ''}
        <div class="subblock"><h4>Top Hybrid Feature Attributions (Gradient x Input)</h4><div class="list-stack">${termsHtml}</div></div>
        <div class="subblock"><h4>Connected Peers</h4><div class="pill-grid">${nbrsHtml}</div></div>
      `;
      toast('Explanation computed', 'ok');
    } catch (err) {
      panel.textContent = err.message;
      toast(err.message, 'err');
    } finally {
      window.EdunexusMotion?.setButtonLoading(btn, false);
    }
  });

  // ---- GNN Benchmarks & Disjoint Historical Validation ----
  function renderConfusionMatrix(modelEntry, classes) {
    const box = $('#confusionBox');
    box.classList.remove('hidden');
    const cm = modelEntry.val_confusion_matrix || [];
    const totalN = cm.reduce((acc, row) => acc + row.reduce((s, v) => s + Number(v || 0), 0), 0);
    const cells = ['<div class="cm-cell cm-head">True / Pred</div>', ...classes.map((c) => `<div class="cm-cell cm-head">${esc(c)}</div>`)];
    cm.forEach((row, i) => {
      cells.push(`<div class="cm-cell cm-head">${esc(classes[i])}</div>`);
      row.forEach((val, j) => cells.push(`<div class="cm-cell ${i === j ? 'cm-diag' : ''}">${val}</div>`));
    });
    box.innerHTML = `
      <h4>${esc(modelEntry.model)}: Validation Confusion Matrix (n=${totalN})</h4>
      <p class="muted">${esc(modelEntry.notes || '')}</p>
      <div class="cm-grid">${cells.join('')}</div>
    `;
  }

  async function renderHistoricalValidation(summaryOverride = null) {
    const box = $('#historicalValidationBox');
    if (!box) return;
    try {
      const res = await api('/public/historical-predictions?limit=30');
      const s = res.summary || summaryOverride;
      const recs = res.records || [];
      if (!s || !s.present) {
        box.textContent = 'No historical validation archive available.';
        return;
      }
      const perClassHtml = (s.per_class || []).map((pc) => `
        <span class="tag ${esc(classKey(pc.category))}">${esc(pc.category)}: P=${(pc.precision * 100).toFixed(1)}% R=${(pc.recall * 100).toFixed(1)}% F1=${pc.f1.toFixed(3)} (n=${pc.support})</span>
      `).join('');
      const rowsHtml = recs.slice(0, 12).map((r) => `
        <tr>
          <td><code>${esc(r.user_id)}</code></td>
          <td>${esc(r.name)}</td>
          <td><span class="tag ${esc(classKey(r.predicted_category))}">${esc(r.predicted_category)}</span></td>
          <td><span class="tag ${esc(classKey(r.actual_category))}">${esc(r.actual_category)}</span></td>
          <td>${Number(r.catalyst_probability || 0).toFixed(2)}%</td>
          <td>${Number(r.collaborator_probability || 0).toFixed(2)}%</td>
          <td>${Number(r.observer_probability || 0).toFixed(2)}%</td>
          <td><span class="tag ${r.is_correct ? 'ok' : 'err'}">${r.is_correct ? 'Correct' : 'Miss'}</span></td>
        </tr>
      `).join('');
      box.innerHTML = `
        <p class="muted">
          ${s.total_records} unseen validation users (${esc(s.id_range?.min || 'USR20001')} to ${esc(s.id_range?.max || 'USR20300')}, overlap=${s.base_id_overlap_count ?? 0}).
          Accuracy: <b>${s.accuracy != null ? (s.accuracy * 100).toFixed(2) + '%' : 'n/a'}</b> (${s.correct_count ?? 0}/${s.total_records}) |
          Macro F1: <b>${s.macro_f1 != null ? s.macro_f1.toFixed(4) : 'n/a'}</b>
        </p>
        <div class="pill-grid">${perClassHtml}</div>
        ${rowsHtml ? `
          <div class="table-wrap mt-16">
            <table>
              <thead>
                <tr>
                  <th>User ID</th>
                  <th>Name</th>
                  <th>Predicted</th>
                  <th>Actual</th>
                  <th>Catalyst</th>
                  <th>Collaborator</th>
                  <th>Observer</th>
                  <th>Match</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        ` : ''}
      `;
    } catch {
      box.textContent = 'Unable to load historical validation records.';
    }
  }

  async function loadBenchmarks() {
    const body = $('#benchmarkTableBody');
    const confusionBox = $('#confusionBox');
    const chartBox = $('#benchmarkChartBox');
    body.innerHTML = '<tr><td colspan="9" class="muted">Loading evaluation benchmarks...</td></tr>';
    try {
      const data = await api('/public/benchmarks');
      cachedBenchmarks = data;
      if (Array.isArray(data.dataset?.classes) && data.dataset.classes.length === 3) {
        activeClasses = data.dataset.classes.map(String);
      }
      if (data.evaluated === false || !data.models?.length) {
        confusionBox.classList.add('hidden');
        confusionBox.innerHTML = '';
        if (chartBox) chartBox.innerHTML = '';
        const cm = data.checkpoint_metrics || {};
        const valAcc = cm.validation_accuracy != null ? `${(Number(cm.validation_accuracy) * 100).toFixed(2)}%` : 'n/a';
        const macroF1 = cm.macro_f1 != null ? Number(cm.macro_f1).toFixed(4) : 'n/a';
        $('#benchmarkMeta').textContent =
          data.message || 'Active checkpoint loaded, but independent comparative benchmarks are not available yet.';
        body.innerHTML = `
          <tr>
            <td><b>${esc(cm.checkpoint || 'social_influence_gcn_model.pth')}</b></td>
            <td>GCN (${esc((data.dataset?.classes || activeClasses).join(' / '))})</td>
            <td>Yes</td>
            <td>${cm.parameters ? Number(cm.parameters).toLocaleString() : '32,693'}</td>
            <td>n/a (checkpoint ep=${esc(cm.best_epoch ?? 'n/a')})</td>
            <td><b>${valAcc}</b> (checkpoint metadata)</td>
            <td>${macroF1}</td>
            <td>n/a</td>
            <td>n/a</td>
          </tr>
        `;
        return;
      }

      $('#benchmarkMeta').textContent =
        `Base Graph: ${data.dataset.total_nodes} nodes, ${data.dataset.total_edges} edges (${data.dataset.train_nodes} train / ${data.dataset.val_nodes} base val, seed=${data.dataset.seed}) + ${data.dataset.disjoint_val_nodes || 300} disjoint inductive val users. Classes: ${data.dataset.classes.join(', ')}. Click a row to inspect its confusion matrix.`;

      window.EdunexusCharts?.renderBenchmarkChart(chartBox, data.models);

      body.innerHTML = data.models.map((m, idx) => `
        <tr class="clickable ${idx === 0 ? 'is-selected-row' : ''}" data-midx="${idx}">
          <td><b>${esc(m.model)}</b></td>
          <td>${esc(m.family)}</td>
          <td>${m.uses_graph ? 'Yes' : 'No'}</td>
          <td>${m.parameters.toLocaleString()}</td>
          <td>${(m.train_accuracy * 100).toFixed(2)}%</td>
          <td><b>${(m.val_accuracy * 100).toFixed(2)}%</b></td>
          <td>${m.val_macro_f1.toFixed(4)}</td>
          <td>${m.val_roc_auc_ovr.toFixed(4)}</td>
          <td>${m.inference_latency_ms.toFixed(2)} ms</td>
        </tr>
      `).join('');

      $$('#benchmarkTableBody tr.clickable').forEach((row) => {
        row.addEventListener('click', () => {
          $$('#benchmarkTableBody tr.clickable').forEach((r) => r.classList.remove('is-selected-row'));
          row.classList.add('is-selected-row');
          const entry = cachedBenchmarks.models[Number(row.dataset.midx)];
          renderConfusionMatrix(entry, cachedBenchmarks.dataset.classes);
        });
      });
      if (data.models.length) {
        renderConfusionMatrix(data.models[0], data.dataset.classes);
      }
      await renderHistoricalValidation(data.historical_validation || null);
    } catch (err) {
      body.innerHTML = `<tr><td colspan="9" class="muted">${esc(err.message)}</td></tr>`;
    }
  }

  $('#loadBenchmarksBtn').addEventListener('click', loadBenchmarks);
  $('#refresh').addEventListener('click', () => { loadHealth(); loadModelInfo(); toast('Refreshed runtime status', 'info'); });

  // ---- Initial Route Resolution ----
  const joinMatch = window.location.pathname.match(/^\/join\/([a-fA-F0-9]+)$/);
  if (joinMatch) {
    $('#inviteTokenInput').value = joinMatch[1];
    switchAuthTab('activatePanel');
    navigateTo('auth', false);
  } else {
    const hashRoute = window.location.hash.replace(/^#/, '');
    navigateTo(VIEW_TITLES[hashRoute] ? hashRoute : 'overview', false);
  }
  window.addEventListener('hashchange', () => {
    const h = window.location.hash.replace(/^#/, '');
    if (VIEW_TITLES[h]) navigateTo(h, false);
  });

  loadHealth();
  loadModelInfo();
  loadActiveGraph();
  loadBenchmarks();
  refreshSession();
})();
