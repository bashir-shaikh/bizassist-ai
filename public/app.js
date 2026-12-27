'use strict';
/* BizAssist AI frontend — vanilla JS, no build step. */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
let toastTimer;
function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3800);
}
function visitorId(publicId) {
  const key = 'bizassist-visitor-' + publicId;
  let id = localStorage.getItem(key);
  if (!id) { id = 'visitor-' + Math.random().toString(36).slice(2, 12); localStorage.setItem(key, id); }
  return id;
}

/* ---------------- Reusable customer chat ---------------- */
function mountChat(root, business, { compact = false } = {}) {
  const vid = visitorId(business.publicId);
  const chipsByType = {
    gym: ['Membership kitna hai?', 'Timing kya hai?', 'Free trial hai?', 'Shower aur locker hai?'],
    restaurant: ['Wi-Fi hai kya?', 'Menu prices kya hai?', 'Timing kya hai?', 'Delivery hota hai?'],
    coaching: ['Fees kitni hai?', 'Free demo class hai?', 'Batch timing kya hai?'],
    clinic: ['Appointment kaise book karun?', 'Charges kitne hai?', 'Timing kya hai?'],
    retail: ['Prices kya hai?', 'Delivery hota hai?', 'Shop timing kya hai?'],
    other: ['Prices kya hai?', 'Timing kya hai?', 'Location kahan hai?'],
  };
  root.innerHTML = `
    <div class="chat-box" aria-live="polite"></div>
    <div class="chips">${(chipsByType[business.type] || chipsByType.other).map((c) => `<button class="chip" type="button">${esc(c)}</button>`).join('')}</div>
    <div class="action-row">
      <button type="button" data-action="lead">👥 I'm interested</button>
      <button type="button" data-action="booking">📅 Book now</button>
      <button type="button" data-action="complaint">🎫 Complaint</button>
      <button type="button" data-action="handoff">🙋 Talk to human</button>
    </div>
    <div class="action-slot"></div>
    <form class="chat-form">
      <input name="message" autocomplete="off" placeholder="Ask ${esc(business.name)}… e.g. &quot;prices kya hai?&quot;" aria-label="Chat message">
      <button class="send-btn" type="submit" aria-label="Send">➤</button>
    </form>
    ${business.ready === false ? '<p class="small" style="color:#fcd34d">⚠ Setup incomplete preview — this assistant is still being taught complete business details.</p>' : ''}`;
  const box = $('.chat-box', root);
  const slot = $('.action-slot', root);
  function addMsg(sender, body, source, queued) {
    const div = document.createElement('div');
    div.className = 'msg ' + sender;
    div.innerHTML = esc(body)
      + (source ? `<span class="source">Source: ${esc(source)}</span>` : '')
      + (queued ? '<span class="queue-note">Sent to owner queue — the owner will teach this answer.</span>' : '');
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    return div;
  }
  addMsg('assistant', business.widget?.greeting || `Hello! I'm the AI assistant for ${business.name}. How can I help you today?`);
  // Restore conversation (shows human replies after takeover).
  api(`/api/public/businesses/${business.publicId}/messages?visitorId=${encodeURIComponent(vid)}`)
    .then(({ messages }) => {
      if (messages.length) {
        box.innerHTML = '';
        for (const m of messages) addMsg(m.sender === 'customer' ? 'customer' : m.sender, m.body, m.source);
      }
    }).catch(() => {});
  async function send(message) {
    if (!message.trim()) return;
    addMsg('customer', message);
    slot.innerHTML = '';
    try {
      const res = await api(`/api/public/businesses/${business.publicId}/chat`, {
        method: 'POST', body: { message, visitorId: vid },
      });
      addMsg('assistant', res.answer, res.source, res.queued);
      if (res.action) showActionForm(res.action);
    } catch (err) { toast(err.message, true); }
  }
  function showActionForm(kind) {
    const titles = { lead: "I'm interested", booking: 'Book now', complaint: 'Raise a complaint', handoff: 'Talk to a human' };
    slot.innerHTML = `
      <form class="inline-form" data-kind="${kind}">
        <strong>${titles[kind]}</strong>
        <input name="name" placeholder="Your name" required>
        <input name="phone" placeholder="Phone / WhatsApp number" required>
        ${kind === 'lead' ? '<input name="interest" placeholder="What are you interested in?">' : ''}
        ${kind === 'booking' ? `<input name="service" placeholder="Service (e.g. free trial, table for 4)">
          <input name="preferredTime" placeholder="Preferred date & time">` : ''}
        ${kind === 'complaint' || kind === 'handoff' ? '<textarea name="details" rows="3" placeholder="Please describe…"></textarea>' : ''}
        <button class="btn primary" type="submit">Submit</button>
      </form>`;
    $('form', slot).addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await api(`/api/public/businesses/${business.publicId}/actions/${kind}`, {
          method: 'POST', body: { ...fd, visitorId: vid },
        });
        slot.innerHTML = '';
        addMsg('system', `Done. Your reference is ${res.reference}. Our team will follow up soon.`);
        toast('Submitted. Reference ' + res.reference);
      } catch (err) { toast(err.message, true); }
    });
  }
  $('.chat-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('input[name=message]', root);
    const value = input.value; input.value = '';
    send(value);
  });
  $$('.chip', root).forEach((chip) => chip.addEventListener('click', () => send(chip.textContent)));
  $$('[data-action]', root).forEach((btn) => btn.addEventListener('click', () => showActionForm(btn.dataset.action)));
  if (compact) box.style.minHeight = '220px';
  return { send, addMsg };
}

/* ---------------- Demo section ---------------- */
let demoBusinesses = [];
async function initDemo() {
  const switchEl = $('#demo-switch');
  try {
    const { businesses } = await api('/api/demo-businesses');
    demoBusinesses = businesses;
    if (!businesses.length) {
      switchEl.innerHTML = '<p class="muted">Demo businesses are not seeded on this server.</p>';
      return;
    }
    switchEl.innerHTML = businesses.map((b, i) => `
      <button type="button" role="tab" data-i="${i}" class="${i === 0 ? 'active' : ''}">
        ${esc(b.name)} <small>${esc(b.typeLabel)} · Knowledge ${b.knowledgeScore}% · Demo</small>
      </button>`).join('');
    const select = (i) => {
      $$('button', switchEl).forEach((btn, j) => btn.classList.toggle('active', i === j));
      mountChat($('#demo-chat'), businesses[i]);
    };
    $$('button', switchEl).forEach((btn) => btn.addEventListener('click', () => select(Number(btn.dataset.i))));
    select(0);
  } catch (err) {
    switchEl.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
}

/* ---------------- Owner area ---------------- */
const state = { owner: null, businesses: [], selectedId: null, tab: 'overview', dashboard: null, templates: [] };

function renderAuthActions() {
  const el = $('#auth-actions');
  if (state.owner) {
    el.innerHTML = `<span class="muted small">Hi, ${esc(state.owner.name)}</span>
      <button class="btn small ghost" id="logout-btn" type="button">Log out</button>`;
    $('#logout-btn').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
      state.owner = null; state.businesses = []; state.selectedId = null;
      renderAuthActions(); renderOwner();
      toast('Logged out.');
    });
  } else {
    el.innerHTML = '<a class="btn small primary" href="#owner">Owner login</a>';
  }
}

function renderOwner() {
  const root = $('#owner-root');
  if (!state.owner) {
    root.innerHTML = `
      <h2>Owner dashboard</h2>
      <p class="muted">Create your business, teach your assistant complete details, and watch leads, bookings and questions arrive.</p>
      <div class="auth-grid">
        <section class="panel">
          <h3>Create owner account</h3>
          <form class="form-grid" id="register-form">
            <label>Your name <input name="name" required autocomplete="name"></label>
            <label>Email <input name="email" type="email" required autocomplete="email"></label>
            <label>Password (min 8 characters) <input name="password" type="password" required autocomplete="new-password"></label>
            <button class="btn primary" type="submit">Create account</button>
          </form>
        </section>
        <section class="panel">
          <h3>Log in</h3>
          <form class="form-grid" id="login-form">
            <label>Email <input name="email" type="email" required autocomplete="email"></label>
            <label>Password <input name="password" type="password" required autocomplete="current-password"></label>
            <button class="btn primary" type="submit">Log in</button>
          </form>
        </section>
      </div>`;
    $('#register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { owner } = await api('/api/auth/register', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        state.owner = owner; renderAuthActions(); await loadBusinesses();
        toast('Welcome to BizAssist AI, ' + owner.name + '.');
      } catch (err) { toast(err.message, true); }
    });
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { owner } = await api('/api/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        state.owner = owner; renderAuthActions(); await loadBusinesses();
        toast('Welcome back, ' + owner.name + '.');
      } catch (err) { toast(err.message, true); }
    });
    return;
  }
  root.innerHTML = `
    <h2>Owner dashboard</h2>
    <div class="biz-switch" id="owner-biz-switch"></div>
    <div id="owner-main"></div>`;
  renderBusinessSwitch();
  renderOwnerMain();
}

function renderBusinessSwitch() {
  const el = $('#owner-biz-switch');
  if (!el) return;
  el.innerHTML = state.businesses.map((b) => `
    <button type="button" data-id="${b.id}" class="${b.id === state.selectedId ? 'active' : ''}">
      ${esc(b.name)} <small>${esc(b.typeLabel)} · Knowledge ${b.knowledgeScore}% · ${b.ready ? 'Ready' : 'Setup incomplete'}</small>
    </button>`).join('') + '<button type="button" id="new-biz-btn">➕ Add business<small>Guided setup with templates</small></button>';
  $$('button[data-id]', el).forEach((btn) => btn.addEventListener('click', () => {
    state.selectedId = Number(btn.dataset.id); state.tab = 'overview';
    renderBusinessSwitch(); renderOwnerMain();
  }));
  $('#new-biz-btn').addEventListener('click', () => { state.selectedId = null; renderBusinessSwitch(); renderOwnerMain(); });
}

async function loadBusinesses() {
  const { businesses } = await api('/api/businesses');
  state.businesses = businesses;
  if (!state.selectedId && businesses.length) state.selectedId = businesses[0].id;
  renderOwner();
}

function selectedBusiness() { return state.businesses.find((b) => b.id === state.selectedId) || null; }

function renderOwnerMain() {
  const main = $('#owner-main');
  const business = selectedBusiness();
  if (!business) {
    main.innerHTML = `
      <section class="panel">
        <h3>Add your business</h3>
        <p class="muted">Choose a template to start with sensible services and policies, then complete the guided setup so customers can ask anything and get an answer.</p>
        <form class="form-grid" id="create-biz-form">
          <div class="two-col">
            <label>Business name <input name="name" required placeholder="e.g. Sharma Coaching Classes"></label>
            <label>Business type
              <select name="type">${state.templates.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join('')}</select>
            </label>
          </div>
          <label>Description <textarea name="description" rows="2" placeholder="What does your business do, and who is it for?"></textarea></label>
          <div class="two-col">
            <label>Opening hours <input name="hours" placeholder="Mon–Sat 9 AM–9 PM"></label>
            <label>Location <input name="location" placeholder="Full address"></label>
          </div>
          <div class="two-col">
            <label>Contact / WhatsApp <input name="contact" placeholder="+91 …"></label>
            <label>Languages <input name="languages" value="English, Hindi, Hinglish"></label>
          </div>
          <label><span><input type="checkbox" name="useTemplate" checked style="width:auto"> Start with template services &amp; policies</span></label>
          <button class="btn primary" type="submit">Create business &amp; start setup</button>
        </form>
      </section>`;
    $('#create-biz-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      fd.useTemplate = !!fd.useTemplate;
      try {
        const { business: created } = await api('/api/businesses', { method: 'POST', body: fd });
        state.selectedId = created.id; state.tab = 'setup';
        await loadBusinesses();
        toast(created.name + ' created. Now complete the setup so your assistant can answer everything.');
      } catch (err) { toast(err.message, true); }
    });
    return;
  }
  const tabs = [
    ['overview', 'Overview'], ['setup', 'Setup & Knowledge'], ['teach', 'Teach assistant'],
    ['import', 'Import documents'], ['inbox', 'Inbox'], ['records', 'Leads & bookings'],
    ['widget', 'Website widget'], ['quality', 'Quality'],
  ];
  main.innerHTML = `
    <div class="tabs" role="tablist">${tabs.map(([key, label]) =>
      `<button type="button" data-tab="${key}" class="${state.tab === key ? 'active' : ''}">${label}</button>`).join('')}</div>
    <div id="tab-body"><p class="muted">Loading…</p></div>`;
  $$('[data-tab]', main).forEach((btn) => btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab; renderOwnerMain();
  }));
  const renderers = {
    overview: renderOverview, setup: renderSetup, teach: renderTeach, import: renderImport,
    inbox: renderInbox, records: renderRecords, widget: renderWidget, quality: renderQuality,
  };
  renderers[state.tab]($('#tab-body'), business).catch((err) => {
    $('#tab-body').innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  });
}

async function refreshDashboard(business) {
  state.dashboard = await api(`/api/businesses/${business.id}/dashboard`);
  return state.dashboard;
}
async function refreshBusinessesKeepTab() {
  const { businesses } = await api('/api/businesses');
  state.businesses = businesses;
  renderBusinessSwitch();
}

async function renderOverview(root, business) {
  const d = await refreshDashboard(business);
  const b = d.business; const s = d.stats;
  const maxDay = Math.max(1, ...d.insights.last7Days.map((x) => x.messages));
  root.innerHTML = `
    <section class="panel">
      <div class="score-ring">
        <div class="ring" style="--p:${b.knowledgeScore}"><i>${b.knowledgeScore}%</i></div>
        <div>
          <h3>${esc(b.name)} <span class="badge ${b.ready ? 'ready' : 'incomplete'}">${b.ready ? 'Ready' : 'Setup incomplete'}</span></h3>
          <p class="muted">Knowledge Score — how completely your assistant knows this business.
          ${b.ready ? 'Essentials are complete.' : 'Complete the essentials in Setup & Knowledge so customers can ask anything and get an answer.'}</p>
          ${b.missing?.length ? `<p class="small">Still missing: ${b.missing.map((m) => esc(m.label)).join(' · ')}</p>` : ''}
        </div>
      </div>
      <div class="stat-grid">
        <div class="stat"><b>${s.conversations}</b><span>Conversations</span></div>
        <div class="stat"><b>${Math.round(s.autoAnswerRate * 100)}%</b><span>Auto-answered (${s.autoAnswered} answered, ${s.unknown} unknown)</span></div>
        <div class="stat"><b>${s.leads}</b><span>Leads (${Math.round(s.leadConversion * 100)}% of conversations)</span></div>
        <div class="stat"><b>${s.bookings}</b><span>Bookings · ${s.openTickets} open tickets · ${s.pendingUnanswered} unanswered</span></div>
      </div>
      <h3>Last 7 days</h3>
      <div class="bar-row">${d.insights.last7Days.map((x) => `
        <div class="bar-col"><div class="bar" style="height:${Math.max(4, (x.messages / maxDay) * 80)}px"></div>${x.day.slice(5)}<br>${x.messages} msgs</div>`).join('')}
      </div>
      <div class="two-col" style="margin-top:1rem">
        <div><h3>Top customer questions</h3>
          ${d.insights.topQuestions.length ? `<ul>${d.insights.topQuestions.map((x) => `<li>${esc(x.question)} <span class="muted">×${x.count}</span></li>`).join('')}</ul>` : '<p class="muted">No customer questions yet. Share your widget or try the chat below.</p>'}
        </div>
        <div><h3>Missing knowledge</h3>
          ${d.insights.missingKnowledge.length ? `<ul>${d.insights.missingKnowledge.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="small muted">Teach these in the Teach assistant tab.</p>` : '<p class="muted">Nothing missing right now. 🎉</p>'}
        </div>
      </div>
    </section>
    <section class="panel" style="margin-top:1rem">
      <h3>Preview your assistant</h3>
      <p class="muted small">This is exactly what customers see. Public link id: <code>${esc(b.publicId)}</code></p>
      <div id="owner-preview-chat"></div>
    </section>
    <section class="panel" style="margin-top:1rem">
      <h3>Activity log</h3>
      ${d.activity.length ? `<div class="table-wrap"><table><tr><th>When</th><th>Event</th><th>Details</th></tr>
        ${d.activity.map((a) => `<tr><td>${esc((a.created_at || '').slice(0, 16).replace('T', ' '))}</td><td>${esc(a.event)}</td><td>${esc(a.details)}</td></tr>`).join('')}</table></div>`
        : '<p class="muted">No activity yet.</p>'}
    </section>`;
  mountChat($('#owner-preview-chat', root), b, { compact: true });
}

async function renderSetup(root, business) {
  const d = await refreshDashboard(business);
  const b = d.business;
  root.innerHTML = `
    <section class="panel">
      <h3>Setup &amp; Knowledge — ${b.knowledgeScore}% complete ${b.ready ? '<span class="badge ready">Ready</span>' : '<span class="badge incomplete">Setup incomplete</span>'}</h3>
      <ul class="checklist">${(b.checklist || []).map((item) => `
        <li><span>${item.done ? '✅' : '⬜'} ${esc(item.label)}${item.essential ? ' <span class="badge">essential</span>' : ''}</span>
        <span class="muted small">${esc(item.hint || '')}</span></li>`).join('')}
      </ul>
      <form class="form-grid" id="profile-form">
        <div class="two-col">
          <label>Business name <input name="name" value="${esc(b.name)}" required></label>
          <label>Business type <select name="type">${state.templates.map((t) =>
            `<option value="${t.key}" ${t.key === b.type ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
        </div>
        <label>Description <textarea name="description" rows="2">${esc(b.description)}</textarea></label>
        <div class="two-col">
          <label>Opening hours <input name="hours" value="${esc(b.hours)}" placeholder="Mon–Sat 9 AM–9 PM"></label>
          <label>Location <input name="location" value="${esc(b.location)}"></label>
        </div>
        <div class="two-col">
          <label>Contact / WhatsApp <input name="contact" value="${esc(b.contact)}"></label>
          <label>Languages <input name="languages" value="${esc(b.languages)}"></label>
        </div>
        <label>Policies (booking, cancellation, refund…) <textarea name="policies" rows="3">${esc(b.policies)}</textarea></label>
        <button class="btn primary" type="submit">Save profile</button>
      </form>
    </section>
    <section class="panel" style="margin-top:1rem">
      <h3>Services &amp; prices</h3>
      <div class="table-wrap"><table><tr><th>Name</th><th>Price</th><th>Description</th><th></th></tr>
      ${d.services.map((s) => `<tr><td>${esc(s.name)}</td><td>${inr(s.price)}</td><td>${esc(s.description)}</td>
        <td><button class="btn small danger" data-del-service="${s.id}" type="button">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No services yet.</td></tr>'}
      </table></div>
      <form class="form-grid" id="service-form" style="margin-top:1rem">
        <div class="two-col">
          <label>Service name <input name="name" required></label>
          <label>Price (₹) <input name="price" type="number" min="0" step="1" required></label>
        </div>
        <label>Description <input name="description"></label>
        <button class="btn primary" type="submit">Add service</button>
      </form>
    </section>
    <section class="panel" style="margin-top:1rem">
      <h3>Knowledge entries (${d.knowledge.length})</h3>
      <div class="table-wrap"><table><tr><th>Title</th><th>Answer</th><th>Source</th><th></th></tr>
      ${d.knowledge.map((k) => `<tr><td>${esc(k.title)}</td><td>${esc(k.body)}</td><td class="muted">${esc(k.source)}</td>
        <td><button class="btn small danger" data-del-knowledge="${k.id}" type="button">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No knowledge yet. Use Teach assistant or Import documents.</td></tr>'}
      </table></div>
      <form class="form-grid" id="knowledge-form" style="margin-top:1rem">
        <label>Question / title <input name="title" required placeholder="e.g. Do you have Wi-Fi?"></label>
        <label>Answer <textarea name="body" rows="2" required></textarea></label>
        <label>Keywords (English + Hinglish) <input name="keywords" placeholder="wifi internet password laptop"></label>
        <button class="btn primary" type="submit">Add knowledge</button>
      </form>
      <hr style="border-color:var(--line);margin:1.4rem 0">
      <button class="btn danger" id="delete-biz" type="button">Delete this business</button>
    </section>`;
  $('#profile-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/businesses/${business.id}`, { method: 'PUT', body: Object.fromEntries(new FormData(e.target).entries()) });
      await refreshBusinessesKeepTab(); renderSetup(root, selectedBusiness());
      toast('Profile saved.');
    } catch (err) { toast(err.message, true); }
  });
  $('#service-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/businesses/${business.id}/services`, { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
      await refreshBusinessesKeepTab(); renderSetup(root, selectedBusiness());
      toast('Service added.');
    } catch (err) { toast(err.message, true); }
  });
  $('#knowledge-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/businesses/${business.id}/knowledge`, { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
      await refreshBusinessesKeepTab(); renderSetup(root, selectedBusiness());
      toast('Knowledge added. Your assistant can use it now.');
    } catch (err) { toast(err.message, true); }
  });
  $$('[data-del-service]', root).forEach((btn) => btn.addEventListener('click', async () => {
    await api(`/api/businesses/${business.id}/services/${btn.dataset.delService}`, { method: 'DELETE' });
    await refreshBusinessesKeepTab(); renderSetup(root, selectedBusiness());
  }));
  $$('[data-del-knowledge]', root).forEach((btn) => btn.addEventListener('click', async () => {
    await api(`/api/businesses/${business.id}/knowledge/${btn.dataset.delKnowledge}`, { method: 'DELETE' });
    await refreshBusinessesKeepTab(); renderSetup(root, selectedBusiness());
  }));
  $('#delete-biz', root).addEventListener('click', async () => {
    if (!confirm(`Delete ${business.name} and all its data? This cannot be undone.`)) return;
    await api(`/api/businesses/${business.id}`, { method: 'DELETE' });
    state.selectedId = null;
    await loadBusinesses();
    toast('Business deleted.');
  });
}

async function renderTeach(root, business) {
  const [{ questions }, d] = await Promise.all([
    api(`/api/businesses/${business.id}/question-bank`),
    refreshDashboard(business),
  ]);
  const pending = d.unanswered.filter((u) => u.status === 'pending');
  root.innerHTML = `
    <section class="panel">
      <h3>Teach your assistant</h3>
      <p class="muted">Answer the questions your customers actually ask. Example answers show what complete looks like — edit them to your real details. Saved answers work in chat immediately.</p>
      <form class="form-grid" id="teach-form">
        ${questions.map((item, i) => `
          <label>${item.taught ? '✅' : '⬜'} ${esc(item.question)}
            <textarea name="answer-${i}" rows="2" placeholder="Example: ${esc(item.example)}"></textarea>
          </label>`).join('')}
        <button class="btn primary" type="submit">Save taught answers</button>
      </form>
    </section>
    <section class="panel" style="margin-top:1rem">
      <h3>Unanswered customer questions (${pending.length})</h3>
      ${pending.length ? pending.map((u) => `
        <form class="form-grid unanswered-form" data-id="${u.id}" style="margin-bottom:1rem">
          <label>Customer asked: “${esc(u.question)}”
            <textarea name="answer" rows="2" required placeholder="Write the correct answer once — the assistant will use it next time."></textarea>
          </label>
          <button class="btn primary" type="submit">Teach this answer</button>
        </form>`).join('') : '<p class="muted">No unanswered questions. Your assistant is covering everything customers ask. 🎉</p>'}
    </section>`;
  $('#teach-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const answers = questions
      .map((item, i) => ({ question: item.question, answer: String(fd.get('answer-' + i) || '').trim() }))
      .filter((a) => a.answer);
    if (!answers.length) return toast('Write at least one answer first.', true);
    try {
      const res = await api(`/api/businesses/${business.id}/teach`, { method: 'POST', body: { answers } });
      await refreshBusinessesKeepTab();
      toast(`${res.saved} answers taught. Knowledge Score is now ${res.business.knowledgeScore}%.`);
      renderTeach(root, selectedBusiness());
    } catch (err) { toast(err.message, true); }
  });
  $$('.unanswered-form', root).forEach((form) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/businesses/${business.id}/unanswered/${form.dataset.id}/teach`, {
        method: 'POST', body: { answer: new FormData(form).get('answer') },
      });
      await refreshBusinessesKeepTab();
      toast('Taught. Ask the same question in chat — the assistant knows it now.');
      renderTeach(root, selectedBusiness());
    } catch (err) { toast(err.message, true); }
  }));
}

async function renderImport(root, business) {
  root.innerHTML = `
    <section class="panel">
      <h3>Import menu, price list or FAQs</h3>
      <p class="muted">Paste text or upload a .txt / text-based PDF (max 5 MB). Entries are shown for review before saving,
      and chat answers will cite the document as their source. Scanned image PDFs have no text layer and will show a clear error.</p>
      <form class="form-grid" id="import-form">
        <label>Paste text (one fact per line, e.g. “Wi-Fi: Free for customers”)
          <textarea name="text" rows="7" placeholder="Wi-Fi: Free for customers, ask staff for the password&#10;Parking: Free two-wheeler parking outside"></textarea>
        </label>
        <label>Or upload a file <input name="file" type="file" accept=".txt,.pdf,text/plain,application/pdf"></label>
        <button class="btn primary" type="submit">Preview entries</button>
      </form>
      <div id="import-preview"></div>
    </section>`;
  $('#import-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const file = fd.get('file');
    const body = { text: String(fd.get('text') || ''), filename: 'pasted-text.txt' };
    try {
      if (file && file.size) {
        if (file.size > 5 * 1024 * 1024) throw new Error('File is too large. Maximum size is 5 MB.');
        body.filename = file.name;
        body.contentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        body.text = '';
      }
      const preview = await api(`/api/businesses/${business.id}/import/preview`, { method: 'POST', body });
      const slot = $('#import-preview', root);
      slot.innerHTML = `
        <h3>Review ${preview.entries.length} entries from ${esc(preview.filename)}</h3>
        <form class="form-grid" id="import-save-form">
          ${preview.entries.map((entry, i) => `
            <div class="two-col">
              <label>Title <input name="title-${i}" value="${esc(entry.title)}"></label>
              <label>Answer <input name="body-${i}" value="${esc(entry.body)}"></label>
            </div>`).join('')}
          <button class="btn primary" type="submit">Save reviewed entries</button>
        </form>`;
      $('#import-save-form', slot).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const sfd = new FormData(ev.target);
        const entries = preview.entries.map((_entry, i) => ({
          title: sfd.get('title-' + i), body: sfd.get('body-' + i),
        })).filter((x) => x.title && x.body);
        try {
          const res = await api(`/api/businesses/${business.id}/import/save`, {
            method: 'POST', body: { filename: preview.filename, entries },
          });
          await refreshBusinessesKeepTab();
          toast(`${res.saved} entries saved from ${preview.filename}.`);
          slot.innerHTML = '';
        } catch (err) { toast(err.message, true); }
      });
    } catch (err) { toast(err.message, true); }
  });
}

async function renderInbox(root, business) {
  const d = await refreshDashboard(business);
  root.innerHTML = `
    <section class="panel">
      <h3>Conversation inbox</h3>
      <p class="muted">Take over any conversation — the AI pauses, your reply appears in the customer chat, and handing back restores AI answering.</p>
      ${d.conversations.length ? `<div class="table-wrap"><table><tr><th>Conversation</th><th>Mode</th><th>Last message</th><th>Updated</th><th></th></tr>
        ${d.conversations.map((cv) => `<tr>
          <td>#${cv.id}<br><span class="muted small">${esc(cv.visitor_id)}</span></td>
          <td><span class="badge ${cv.mode === 'human' ? 'incomplete' : 'ready'}">${cv.mode === 'human' ? 'Human' : 'AI'}</span></td>
          <td>${esc(cv.lastMessage)}</td><td>${esc((cv.updated_at || '').slice(0, 16).replace('T', ' '))}</td>
          <td><button class="btn small" data-open-conv="${cv.id}" type="button">Open</button></td></tr>`).join('')}
        </table></div>` : '<p class="muted">No conversations yet. Chat with your assistant in the Overview preview.</p>'}
      <div id="conv-detail" style="margin-top:1rem"></div>
    </section>`;
  $$('[data-open-conv]', root).forEach((btn) => btn.addEventListener('click', () => openConversation(root, business, Number(btn.dataset.openConv))));
}
async function openConversation(root, business, conversationId) {
  const slot = $('#conv-detail', root);
  const { conversation, messages } = await api(`/api/businesses/${business.id}/conversations/${conversationId}/messages`);
  slot.innerHTML = `
    <h3>Conversation #${conversation.id} — ${conversation.mode === 'human' ? 'Human mode (AI paused)' : 'AI mode'}</h3>
    <div class="chat-box">${messages.map((m) => `
      <div class="msg ${m.sender === 'customer' ? 'customer' : m.sender}">${esc(m.body)}
      ${m.source ? `<span class="source">Source: ${esc(m.source)}</span>` : ''}
      <span class="source">${esc(m.sender)} · ${esc((m.created_at || '').slice(11, 16))}</span></div>`).join('')}
    </div>
    <div style="display:flex;gap:.6rem;flex-wrap:wrap;margin-top:.8rem">
      ${conversation.mode === 'ai'
        ? '<button class="btn primary" id="takeover-btn" type="button">Take over (pause AI)</button>'
        : '<button class="btn primary" id="handback-btn" type="button">Hand back to AI</button>'}
    </div>
    <form class="chat-form" id="human-reply-form">
      <input name="body" placeholder="Reply as the business team…" autocomplete="off">
      <button class="send-btn" type="submit" aria-label="Send reply">➤</button>
    </form>`;
  const act = async (action, body = {}) => {
    try {
      await api(`/api/businesses/${business.id}/conversations/${conversationId}/${action}`, { method: 'POST', body });
      toast(action === 'takeover' ? 'You have taken over. AI is paused.' : action === 'handback' ? 'Handed back to AI.' : 'Reply sent.');
      renderInbox(root, business).then(() => openConversation(root, business, conversationId));
    } catch (err) { toast(err.message, true); }
  };
  const takeover = $('#takeover-btn', slot); if (takeover) takeover.addEventListener('click', () => act('takeover'));
  const handback = $('#handback-btn', slot); if (handback) handback.addEventListener('click', () => act('handback'));
  $('#human-reply-form', slot).addEventListener('submit', (e) => {
    e.preventDefault();
    act('reply', { body: new FormData(e.target).get('body') });
  });
}

async function renderRecords(root, business) {
  const d = await refreshDashboard(business);
  const statusSelect = (table, record, options) => `
    <select data-record-table="${table}" data-record-id="${record.id}" aria-label="Status">
      ${options.map((o) => `<option value="${o}" ${record.status === o ? 'selected' : ''}>${o}</option>`).join('')}
    </select>`;
  root.innerHTML = `
    <section class="panel"><h3>Leads (${d.leads.length})</h3>
      ${d.leads.length ? `<div class="table-wrap"><table><tr><th>Ref</th><th>Name</th><th>Phone</th><th>Interest</th><th>Status</th><th>Follow-up</th></tr>
        ${d.leads.map((l) => `<tr><td>${esc(l.reference)}</td><td>${esc(l.name)}</td><td>${esc(l.phone)}</td><td>${esc(l.interest)}</td>
          <td>${statusSelect('leads', l, ['new', 'contacted', 'converted', 'lost'])}</td>
          <td><input type="date" data-followup="${l.id}" value="${esc(l.follow_up_due || '')}" style="width:auto">
            <button class="btn small" data-copy-draft="${esc(l.followUpDraft)}" type="button">Copy follow-up draft</button></td></tr>`).join('')}
        </table></div>` : '<p class="muted">No leads yet.</p>'}
    </section>
    <section class="panel" style="margin-top:1rem"><h3>Bookings (${d.bookings.length})</h3>
      ${d.bookings.length ? `<div class="table-wrap"><table><tr><th>Ref</th><th>Name</th><th>Phone</th><th>Service</th><th>Preferred time</th><th>Status</th></tr>
        ${d.bookings.map((bk) => `<tr><td>${esc(bk.reference)}</td><td>${esc(bk.name)}</td><td>${esc(bk.phone)}</td><td>${esc(bk.service)}</td><td>${esc(bk.preferred_time)}</td>
          <td>${statusSelect('bookings', bk, ['requested', 'confirmed', 'completed', 'cancelled'])}</td></tr>`).join('')}
        </table></div>` : '<p class="muted">No bookings yet.</p>'}
    </section>
    <section class="panel" style="margin-top:1rem"><h3>Tickets &amp; handoffs (${d.tickets.length})</h3>
      ${d.tickets.length ? `<div class="table-wrap"><table><tr><th>Ref</th><th>Type</th><th>Customer</th><th>Details</th><th>Status</th></tr>
        ${d.tickets.map((t) => `<tr><td>${esc(t.reference)}</td><td>${esc(t.kind)}</td><td>${esc(t.name)} ${esc(t.phone)}</td><td>${esc(t.details)}</td>
          <td>${statusSelect('tickets', t, ['open', 'in_progress', 'resolved', 'closed'])}</td></tr>`).join('')}
        </table></div>` : '<p class="muted">No tickets yet.</p>'}
    </section>`;
  $$('[data-record-table]', root).forEach((sel) => sel.addEventListener('change', async () => {
    const row = sel.closest('tr');
    const follow = row ? row.querySelector('[data-followup]') : null;
    try {
      await api(`/api/businesses/${business.id}/records/${sel.dataset.recordTable}/${sel.dataset.recordId}`, {
        method: 'PUT', body: { status: sel.value, followUpDue: follow ? follow.value : undefined },
      });
      toast('Status updated.');
    } catch (err) { toast(err.message, true); }
  }));
  $$('[data-followup]', root).forEach((input) => input.addEventListener('change', async () => {
    const row = input.closest('tr');
    const sel = row.querySelector('[data-record-table]');
    try {
      await api(`/api/businesses/${business.id}/records/leads/${input.dataset.followup}`, {
        method: 'PUT', body: { status: sel.value, followUpDue: input.value },
      });
      toast('Follow-up date saved.');
    } catch (err) { toast(err.message, true); }
  }));
  $$('[data-copy-draft]', root).forEach((btn) => btn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(btn.dataset.copyDraft).catch(() => {});
    toast('Follow-up draft copied. Paste it into WhatsApp or SMS — BizAssist does not send it for you yet.');
  }));
}

async function renderWidget(root, business) {
  const origin = location.origin;
  const snippet = `<script src="${origin}/widget.js" data-business="${business.publicId}"><\/script>`;
  root.innerHTML = `
    <section class="panel">
      <h3>Website widget</h3>
      <p class="muted">Paste this snippet into any business website. It opens only <strong>${esc(business.name)}</strong>'s assistant,
      answering only from this business's knowledge.</p>
      <code class="snippet">${esc(snippet)}</code>
      <p style="margin-top:.7rem"><button class="btn primary" id="copy-snippet" type="button">Copy embed snippet</button></p>
      <form class="form-grid" id="widget-form">
        <div class="two-col">
          <label>Assistant name <input name="name" value="${esc(business.widget.name)}"></label>
          <label>Brand colour <input name="colour" type="color" value="${esc(business.widget.colour)}" style="height:48px"></label>
        </div>
        <label>Greeting <input name="greeting" value="${esc(business.widget.greeting)}"></label>
        <label>Position <select name="position">
          <option value="right" ${business.widget.position === 'right' ? 'selected' : ''}>Bottom right</option>
          <option value="left" ${business.widget.position === 'left' ? 'selected' : ''}>Bottom left</option>
        </select></label>
        <button class="btn primary" type="submit">Save widget settings</button>
      </form>
    </section>
    <section class="panel" style="margin-top:1rem">
      <h3>Live preview on a mock business website</h3>
      <div class="widget-preview">
        <h3>${esc(business.name)}</h3>
        <p>${esc(business.description || 'Welcome to our business website.')}</p>
        <p class="small">${esc(business.hours)} · ${esc(business.location)}</p>
        <iframe class="widget-frame" id="widget-frame" title="Widget preview"
          src="/widget.html?business=${encodeURIComponent(business.publicId)}"></iframe>
        <button class="widget-fab" id="widget-fab" type="button"
          style="background:${esc(business.widget.colour)};${business.widget.position === 'left' ? 'left:16px;right:auto' : ''}">💬 Chat with us</button>
      </div>
      <p class="muted small">Preview uses the real widget page and this business's live knowledge.</p>
    </section>`;
  $('#copy-snippet', root).addEventListener('click', async () => {
    await navigator.clipboard.writeText(snippet).catch(() => {});
    toast('Embed snippet copied.');
  });
  $('#widget-fab', root).addEventListener('click', () => {
    const frame = $('#widget-frame', root);
    frame.style.display = frame.style.display === 'block' ? 'none' : 'block';
  });
  $('#widget-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/businesses/${business.id}/widget`, { method: 'PUT', body: Object.fromEntries(new FormData(e.target).entries()) });
      await refreshBusinessesKeepTab();
      toast('Widget settings saved.');
      renderWidget(root, selectedBusiness());
    } catch (err) { toast(err.message, true); }
  });
}

async function renderQuality(root, business) {
  const { runs } = await api('/api/evaluation/runs').catch(() => ({ runs: [] }));
  root.innerHTML = `
    <section class="panel">
      <h3>Quality evaluation</h3>
      <p class="muted">Runs 46 real questions through the same answering logic customers use, against the two labelled demo
      businesses: grounded answers, Hinglish, facilities including Wi-Fi, unknown-question honesty, cross-business
      isolation, and greetings/small talk. This is evidence on a demo test set, not general accuracy.</p>
      <button class="btn primary" id="run-eval" type="button">Run evaluation</button>
      <div id="eval-result" style="margin-top:1rem">
        ${runs.length ? `<p class="muted">Latest run: <strong>${runs[0].passed}/${runs[0].total} passed</strong>
          · grounded ${Math.round(runs[0].grounded_rate * 100)}%
          · honesty ${Math.round(runs[0].honesty_rate * 100)}%
          · isolation ${Math.round(runs[0].isolation_rate * 100)}%
          · conversation ${Math.round(runs[0].conversation_rate * 100)}%
          · ${esc((runs[0].created_at || '').slice(0, 16).replace('T', ' '))}</p>` : '<p class="muted">No evaluation run yet.</p>'}
      </div>
    </section>`;
  $('#run-eval', root).addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'Running…';
    try {
      const ev = await api('/api/evaluation/run', { method: 'POST', body: {} });
      $('#eval-result', root).innerHTML = `
        <div class="stat-grid">
          <div class="stat"><b>${ev.passed}/${ev.total}</b><span>Questions passed</span></div>
          <div class="stat"><b>${Math.round(ev.groundedRate * 100)}%</b><span>Grounded answers</span></div>
          <div class="stat"><b>${Math.round(ev.honestyRate * 100)}%</b><span>Unknown honesty</span></div>
          <div class="stat"><b>${Math.round(ev.isolationRate * 100)}%</b><span>Tenant isolation</span></div>
        </div>
        <p class="muted small">Conversation (greetings/small talk): ${Math.round(ev.conversationRate * 100)}%. ${esc(ev.note)}</p>
        <div class="table-wrap"><table><tr><th>Result</th><th>Business</th><th>Category</th><th>Question</th><th>Expected</th><th>Actual</th><th>Source</th></tr>
        ${ev.results.map((r) => `<tr><td class="${r.pass ? 'pass' : 'fail'}">${r.pass ? 'PASS' : 'FAIL'}</td>
          <td>${esc(r.business)}</td><td>${esc(r.category)}</td><td>${esc(r.question)}</td>
          <td>${esc(r.expect)}</td><td>${esc(r.actual)}</td><td class="muted">${esc(r.source || '—')}</td></tr>`).join('')}
        </table></div>`;
      toast(`Evaluation complete: ${ev.passed}/${ev.total} passed.`);
    } catch (err) { toast(err.message, true); }
    e.target.disabled = false; e.target.textContent = 'Run evaluation';
  });
}

/* ---------------- Init ---------------- */
(async function init() {
  try {
    const [config, templates, me] = await Promise.all([
      api('/api/config'), api('/api/templates'), api('/api/auth/me'),
    ]);
    state.templates = templates.templates;
    state.owner = me.owner;
    $('#footer-meta').textContent = `Version ${config.version} · Demo mode ${config.demoMode ? 'on (labelled demo businesses)' : 'off'}`
      + (config.supportEmail ? ` · Support: ${config.supportEmail}` : '');
  } catch { /* landing still renders */ }
  renderAuthActions();
  await initDemo();
  if (state.owner) await loadBusinesses(); else renderOwner();
})();
