// Redone's client page: a client opens the private link from their salesperson, reads the proposal, picks add-ons,
// checks the 203 contract, initials, and signs, once. It talks only to two cloud functions (client_proposal and
// client_sign) with the link's code; it needs no sign-in and keeps nothing on the phone.
// An invoice link (#inv=…, cloud update 24) opens the invoice instead: what's owed, what it's for and how to pay
// (client_invoice only).
'use strict';
const CFG = window.PAGE || {};
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const usd = (n) => '$' + (Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const okUrl = (u) => typeof u === 'string' && (/^https:\/\//.test(u) || (CFG.test && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)));
const img = (u, alt = '') => (okUrl(u) ? `<img src="${esc(u)}" alt="${esc(alt)}" loading="lazy">` : '<span class="ph"></span>');
const digits = (p) => String(p || '').replace(/[^\d+]/g, '');
const fmtDay = (d) => { if (!d) return ''; const x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00') : new Date(d); return isNaN(x) ? String(d) : x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
const fmtAt = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const TOKEN = decodeURIComponent((location.hash || '').replace(/^#(t=)?/, '')).trim();
const INVT = /^#inv=/.test(location.hash || '') ? decodeURIComponent(location.hash.slice(5)).trim() : ''; // an invoice link
const usd2 = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const STEPS = ['Proposal', 'Contract', 'Initials', 'Sign', 'Done'];
const isCo = () => P?.snap?.type === 'co'; // a change order: review, sign, done
const steps = () => (isCo() ? ['Review', 'Sign', 'Done'] : STEPS);
const st = { step: 0, add: {}, ini: {}, iniImg: null, age65: null, arb: false, name: '', consent: false, busy: false, err: '' };
let P = null; // what the cloud sent: { state, snap, signed }

async function rpc(fn, body) {
  let r;
  try { r = await fetch(`${CFG.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', referrerPolicy: 'no-referrer' }); }
  catch { throw new Error('No connection. Check your signal and try again.'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* not JSON */ }
  if (!r.ok) throw new Error((j && j.message) || 'Something went wrong. Please try again.');
  return j;
}

// ---------- the money: the cloud works out the same numbers when they sign ----------
const S = () => P.snap;
const chosen = () => (S().addons || []).filter((a) => st.add[a.id]);
function money(addons = chosen()) {
  const total = Number(S().total || 0) + addons.reduce((t, a) => t + Number(a.amt || 0), 0);
  const dep = Math.min(1000, Math.round(total * 10) / 100);
  const rows = (S().pay || []).map((r) => ({ n: r.n, a: Number(r.a) || 0 }));
  if (!rows.length) rows.push({ n: 'Down payment, at signing', a: 0 }, { n: 'The rest, as the work gets done', a: Number(S().total || 0) - Number(S().deposit || 0) });
  const diff = dep - rows[0].a; rows[0].a = dep; if (rows[1]) rows[1].a -= diff;
  for (const a of addons) rows.push({ n: `${a.n}: when that work is done`, a: Number(a.amt) || 0 });
  return { total, dep, rows };
}
const payTable = (m) => `<table class="pay">${m.rows.map((r, i) => `<tr><td>${i ? i + '. ' : ''}${esc(r.n)}</td><td>${usd(r.a)}</td></tr>`).join('')}</table>`;
function workText(addons = chosen()) {
  const items = (S().secs || []).flatMap((s) => s.items).map((x) => x.n).filter(Boolean);
  return `${S().title}: ${[...items, ...addons.map((a) => a.n)].join('; ')}`;
}
function cancelBy(at, days) { // midnight of the 3rd (or 5th, 65 and over) business day after signing
  const d = new Date(at); let n = 0;
  while (n < days) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n++; }
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

// ---------- the pages ----------
function header() {
  const s = P?.snap?.sales || P?.sales || {}, ph = digits(s.phone || P?.snap?.company?.phone);
  $('#call').innerHTML = ph ? `<a href="tel:${esc(ph)}" aria-label="Call ${esc(s.name || 'Redone')}">Call</a><a href="sms:${esc(ph)}" aria-label="Text ${esc(s.name || 'Redone')}">Text</a>` : '';
  const pr = $('#prog'); pr.hidden = !!INVT || P?.state !== 'open';
  pr.innerHTML = steps().map((x, i) => `<i class="${i <= st.step ? 'on' : ''}" title="${x}"></i>`).join('');
}
function proposal() {
  const s = S(), m = money(), ro = P.state !== 'open';
  return `<div class="cover ${okUrl(s.cover) ? '' : 'plain'}">${okUrl(s.cover) ? `<img class="cv" src="${esc(s.cover)}" alt="">` : ''}<div class="cap"><small>Proposal #${esc(s.no)} · ${esc(fmtDay(s.made))}</small><b>${esc(s.title)} for ${esc(s.client?.name)}</b></div></div>
  <div class="in"><p class="lt">${esc(s.letter)}</p>
    ${(s.insp || []).filter(okUrl).length ? `<div class="strip">${s.insp.filter(okUrl).map((u) => img(u)).join('')}</div>` : ''}
    <div class="tot mt"><span>Your project</span><b>${usd(m.total)}</b></div>
    ${(s.addons || []).length ? `<h4>Add-ons you can pick</h4>${s.addons.map((a) => `<label class="ad ${ro ? 'ro' : ''}"><input type="checkbox" data-add="${esc(a.id)}" ${st.add[a.id] ? 'checked' : ''} ${ro ? 'disabled' : ''}>${okUrl(a.pic) ? img(a.pic) : ''}<span>${esc(a.n)}${a.d ? `<small>${esc(a.d)}</small>` : ''}</span><b>+${usd(a.amt)}</b></label>`).join('')}` : ''}
    <h4>What’s included</h4>${(s.secs || []).map((sec) => `${(s.secs.length > 1) ? `<div class="sec">${esc(sec.n)}</div>` : ''}${sec.items.map((x) => `<div class="inc">${img(x.pic, x.n)}<div><b>${esc(x.n)}</b>${x.d ? `<small>${esc(x.d)}</small>` : ''}${x.g ? `<span class="tag">${esc(x.g)}</span>` : ''}</div></div>`).join('')}`).join('')}
    ${(s.attach || []).filter((a) => okUrl(a.url)).length ? `<h4>Attached</h4>${s.attach.filter((a) => okUrl(a.url)).map((a) => `<a class="att" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer"><i>${esc(a.ext || 'PDF')}</i><span><b>${esc(a.name)}</b><small>Tap to open</small></span></a>`).join('')}` : ''}
    <h4>How you pay</h4>${payTable(m)}
    <p class="hint">California law: the down payment can’t be more than $1,000 or 10% of the price, whichever is less, and you never pay ahead of the work.</p>
    ${ro ? '' : `<button class="cta" data-go="1">Approve and sign</button><p class="hint center">This link is just for you. It works until ${esc(fmtDay(P.expires))}.</p>`}</div>`;
}
function contract() {
  const s = S(), m = money(), c = s.client || {}, co = s.company || {};
  return `<div class="in"><p class="step">Step 2 of 4 · Your contract</p>
    <p class="lt">This is California’s Home Improvement Contract (form 203), filled in for you. Please check that everything is right.</p>
    <dl class="kv"><dt>Contractor</dt><dd>${esc(co.name)}<small>License ${esc(co.license)} · ${esc([co.street, co.city].filter(Boolean).join(', '))}</small></dd>
      <dt>Owner</dt><dd>${esc(c.name)}<small>${esc([c.phone, c.email].filter(Boolean).join(' · '))}</small></dd>
      <dt>Work at</dt><dd>${esc([c.street, c.city].filter(Boolean).join(', ') || 'The address on file')}</dd>
      <dt>The work</dt><dd class="plain">${esc(workText())}</dd>
      <dt>Start</dt><dd>${esc(fmtDay(s.start) || 'To be scheduled')}</dd><dt>Finish</dt><dd>${esc(fmtDay(s.finish) || 'To be scheduled')}</dd>
      <dt>Contract price</dt><dd>${usd(m.total)}</dd><dt>Down payment</dt><dd>${usd(m.dep)}</dd><dt>Finance charge</dt><dd>None</dd>
      <dt>Salesperson</dt><dd>${esc(s.sales?.name)}${s.sales?.his ? `<small>HIS registration ${esc(s.sales.his)}</small>` : ''}</dd></dl>
    <h4>Schedule of progress payments</h4>${payTable(m)}
    <details class="nt"><summary>The notices that are part of this contract</summary><p>Notice of cancellation, the three-day (or five-day, for 65 and over) right to cancel, arbitration of disputes, the mechanics lien warning, information about the Contractors State License Board, and the insurance notice. Read them in the full contract below. You also get them in your signed copy.</p></details>
    ${okUrl(s.form) ? `<a class="att" href="${esc(s.form)}" target="_blank" rel="noopener noreferrer"><i>PDF</i><span><b>The full contract and notices</b><small>5 pages, before your details are filled in</small></span></a>` : ''}
    <button class="cta" data-go="2">It’s right. Next: initials</button><button class="lnk" data-go="0">Back to the proposal</button></div>`;
}
function initials() {
  const box = (k, label) => `<div class="ini"><button class="${st.ini[k] ? 'done' : ''}" data-ini="${k}" aria-pressed="${!!st.ini[k]}" aria-label="${esc(label)}">${st.ini[k] ? `<img src="${st.iniImg}" alt="Your initials">` : 'Tap to initial'}</button><small>${label}</small></div>`;
  const ready = st.ini.copy && st.ini.age && st.ini.cancel && st.age65 !== null;
  if (!st.iniImg) return `<div class="in"><p class="step">Step 3 of 4 · Initials</p><p class="lt">First, draw your initials once with your finger. Then tap each box to place them.</p>
    <div class="pad small" id="iniPad"><canvas aria-label="Draw your initials here"></canvas><button class="clr" data-clr="iniPad">Clear</button></div>
    <button class="cta dark" data-adopt="1">Use these initials</button><button class="lnk" data-go="1">Back</button></div>`;
  return `<div class="in"><p class="step">Step 3 of 4 · Initials</p>
    <div class="box"><h3>You get a complete copy</h3><p>You receive a fully filled-in copy of this contract and all the notices listed in it.</p>${box('copy', 'Initial here')}</div>
    <div class="box"><h3>Is any owner 65 or older?</h3><p>This decides how long you have to cancel: 3 business days, or 5 if any owner is 65 or older.</p>
      <div class="seg2" role="group" aria-label="Is any owner 65 or older?"><button class="${st.age65 === false ? 'on' : ''}" data-age="0" aria-pressed="${st.age65 === false}">No, all under 65</button><button class="${st.age65 === true ? 'on' : ''}" data-age="1" aria-pressed="${st.age65 === true}">Yes, 65 or older</button></div>${box('age', 'Initial your answer')}</div>
    <div class="box"><h3>Notice of right to cancel: ${st.age65 ? '5-day (owners 65 and over)' : '3-day'}</h3><p>The law requires that we give you a notice explaining your right to cancel. Initial to confirm you got it. The cancellation form is in your copy.</p>${box('cancel', 'Initial the box')}</div>
    <div class="box"><h3>Arbitration of disputes <span class="opt">· optional</span></h3><p>Initial only if you agree to settle any dispute by arbitration instead of in court. Read the arbitration section in the full contract first. It’s your choice either way.</p>${box('arb', 'Initial only if you agree')}</div>
    <button class="lnk" data-reini="1">Draw my initials again</button>
    <button class="cta" data-go="3" ${ready ? '' : 'disabled'}>Next: sign</button>${ready ? '' : '<p class="hint center">Initial the first three boxes and answer the age question to go on.</p>'}<button class="lnk" data-go="1">Back</button></div>`;
}
function sign() {
  const m = money();
  return `<div class="in"><p class="step">Step 4 of 4 · Sign</p>
    <div class="tot"><span>You’re approving</span><b>${usd(m.total)}</b></div>
    <label class="fld">Your full name<input id="nm" value="${esc(st.name || S().client?.name || '')}" autocomplete="name" maxlength="120"></label>
    <p class="hint tight">Sign with your finger:</p>
    <div class="pad" id="sigPad"><canvas aria-label="Sign here"></canvas><span class="x" aria-hidden="true">✕</span><span class="ln"></span><button class="clr" data-clr="sigPad">Clear</button></div>
    <label class="chk"><input type="checkbox" id="ok" ${st.consent ? 'checked' : ''}><span>I agree to sign this contract electronically, and that my electronic signature counts the same as signing on paper.</span></label>
    ${st.err ? `<p class="err" role="alert">${esc(st.err)}</p>` : ''}
    <button class="cta" data-sign="1" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Signing…' : 'Sign the contract'}</button>
    <p class="hint">Today’s date and time go on it. Once you sign, it can’t be signed again or changed.</p><button class="lnk" data-go="2">Back</button></div>`;
}
function coLine(x) { return `<div class="inc">${img(x.pic, x.n)}<div><span class="cotag ${x.k === 'rm' ? 'rm' : ''}">${x.k === 'rm' ? 'TAKE OUT' : 'ADD'}</span> <b>${esc(x.n)}</b>${x.d ? `<small>${esc(x.d)}</small>` : ''}</div><b class="amt ${x.amt < 0 ? 'minus' : ''}">${x.amt > 0 ? '+' : ''}${usd(x.amt)}</b></div>`; }
const coSum = (s) => `<dl class="kv"><dt>Contract now</dt><dd>${usd(s.before)}</dd><dt>This change</dt><dd>${s.change > 0 ? '+' : ''}${usd(s.change)}</dd><dt>New contract total</dt><dd>${usd(s.after)}</dd><dt>Finish date</dt><dd>${s.days ? `${esc(fmtDay(s.finish_before) || 'As scheduled')} → ${esc(fmtDay(s.finish_after) || '')} (+${s.days} work day${s.days === 1 ? '' : 's'})` : 'No change'}</dd></dl>`;
function coReview() {
  const s = S();
  return `<div class="in"><p class="step">Change order #${esc(s.co_no)} · contract #${esc(s.contract_no)}</p><h2>${esc(s.title)}</h2><p class="lt">${esc(s.letter)}</p>
    <h4>What changes</h4>${(s.lines || []).map(coLine).join('')}
    <h4>The money and the time</h4>${coSum(s)}
    <h4>How it’s paid</h4><p class="lt">${esc(s.pay)}</p>
    <p class="hint">Everything else in your contract stays the same.</p>
    <button class="cta" data-go="1">Approve and sign</button></div>`;
}
function coSign() {
  return `<div class="in"><p class="step">Sign the change order</p>
    <div class="tot"><span>New contract total</span><b>${usd(S().after)}</b></div>
    <label class="fld">Your full name<input id="nm" value="${esc(st.name || S().client?.name || '')}" autocomplete="name" maxlength="120"></label>
    <p class="hint tight">Sign with your finger:</p>
    <div class="pad" id="sigPad"><canvas aria-label="Sign here"></canvas><span class="x" aria-hidden="true">✕</span><span class="ln"></span><button class="clr" data-clr="sigPad">Clear</button></div>
    <label class="chk"><input type="checkbox" id="ok" ${st.consent ? 'checked' : ''}><span>I agree to sign this change order electronically, and that my electronic signature counts the same as signing on paper.</span></label>
    ${st.err ? `<p class="err" role="alert">${esc(st.err)}</p>` : ''}
    <button class="cta" data-sign="1" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Signing…' : 'Sign the change order'}</button><button class="lnk" data-go="0">Back</button></div>`;
}
function coSignedPage() {
  const g = P.signed, s = S(), first = String(g.name || '').split(' ')[0];
  return `<div class="in center"><div class="okc" aria-hidden="true">✓</div><h2>${P.state === 'done' ? 'All set' : 'Thank you'}${first ? ', ' + esc(first) : ''}!</h2>
    <p class="lt">You signed change order #${esc(s.co_no)} on ${esc(fmtAt(g.at))}.${P.state === 'done' ? ' Redone signed too.' : ' Redone signs next, then your copy shows up here.'}</p>
    <div class="left">${okUrl(g.pdf) ? `<a class="att" href="${esc(g.pdf)}" target="_blank" rel="noopener noreferrer"><i>PDF</i><span><b>Your signed change order</b><small>Tap to open or save</small></span></a>` : `<div class="att"><i>PDF</i><span><b>Your signed change order</b><small>${P.state === 'done' ? 'Being prepared. Check back in a few minutes.' : 'Ready after Redone signs'}</small></span></div>`}
    ${coSum(s)}</div></div>`;
}
function signedPage() {
  if (isCo()) return coSignedPage();
  const g = P.signed, s = S(), first = String(g.name || '').split(' ')[0];
  const ad = (s.addons || []).filter((a) => (g.addons || []).includes(a.id));
  const m = { ...money(ad), total: Number(g.total), dep: Number(g.deposit) };
  return `<div class="in center"><div class="okc" aria-hidden="true">✓</div><h2>${P.state === 'done' ? 'You’re all set' : 'Thank you'}${first ? ', ' + esc(first) : ''}!</h2>
    <p class="lt">You signed on ${esc(fmtAt(g.at))}.${P.state === 'done' ? ` ${esc(s.company?.name || 'Redone')} signed too.` : ' Redone signs next, then your copy shows up here.'}</p>
    <div class="left">
    ${okUrl(g.pdf) ? `<a class="att" href="${esc(g.pdf)}" target="_blank" rel="noopener noreferrer"><i>PDF</i><span><b>Your signed contract</b><small>Tap to open or save</small></span></a>` : `<div class="att"><i>PDF</i><span><b>Your signed contract</b><small>${P.state === 'done' ? 'Being prepared. Check back in a few minutes.' : 'Ready after Redone signs, usually the same day'}</small></span></div>`}
    <div class="law"><b>Your right to cancel:</b> you can cancel until midnight on ${esc(cancelBy(g.at, g.age65 ? 5 : 3))}. The cancellation form is in your copy.</div>
    <dl class="kv"><dt>Price</dt><dd>${usd(m.total)}</dd><dt>Down payment</dt><dd>${usd(m.dep)}</dd>${ad.length ? `<dt>Add-ons</dt><dd>${esc(ad.map((a) => a.n).join(', '))}</dd>` : ''}<dt>Signed by</dt><dd>${esc(g.name)}</dd></dl>
    <h4>How you pay</h4>${payTable(m)}
    <div class="law"><b>Next:</b> ${esc(s.sales?.name || 'Your salesperson')} will call you about the ${usd(m.dep)} down payment and the start date.</div></div></div>`;
}
const PAGES = [proposal, contract, initials, sign];
const pages = () => (isCo() ? [coReview, coSign] : PAGES);

function draw() {
  header();
  const app = $('#app');
  if (!P) return;
  if (P.state === 'missing') { app.innerHTML = `<div class="msg"><h1>This link doesn’t work</h1><p>It may have been replaced by a newer one. Please ask your salesperson to send it again.</p></div>`; return; }
  if (P.state === 'expired') { const s = P.sales || {}; app.innerHTML = `<div class="msg"><h1>This link has expired</h1><p>Please ask ${esc(s.name || 'your salesperson')} for a new one${digits(s.phone) ? ` at <a href="tel:${esc(digits(s.phone))}">${esc(s.phone)}</a>` : ''}.</p></div>`; return; }
  if (P.state === 'signed' || P.state === 'done') { app.innerHTML = signedPage() + foot(); return; }
  app.innerHTML = pages()[st.step]() + foot();
  if (!isCo() && st.step === 2 && !st.iniImg) pad('iniPad');
  if ((isCo() && st.step === 1) || (!isCo() && st.step === 3)) pad('sigPad');
}
// ---------- an invoice (update 24): what's owed, what it's for, and how to pay ----------
function invoicePage() {
  const s = P.snap || {}, pi = (P.pay && typeof P.pay === 'object') ? P.pay : {}, first = s.client?.first || '';
  const left = Math.max(0, Math.round((Number(P.amount) - Number(P.paid)) * 100) / 100), paid = P.state === 'paid';
  const payee = pi.payee || s.company?.name || 'Redone Remodeling & Building Inc', mail = pi.mail || [s.company?.street, s.company?.city].filter(Boolean).join(', ');
  const cos = (s.cos || []).map((c) => `change order #${c.no}`).join(', '), place = [s.client?.street, s.client?.city].filter(Boolean).join(', ');
  return `<div class="in"><p class="step">Invoice #${esc(P.no)}</p><h2>${esc(P.title)}</h2>
    ${P.note ? `<p class="lt">${first ? `Hi ${esc(first)}, ` : ''}${esc(P.note)}</p>` : ''}
    ${paid ? `<div class="tot ok"><span>Paid in full</span><b>✓ ${usd2(P.amount)}</b></div><p class="lt mt">Thank you${first ? ', ' + esc(first) : ''}! Nothing is owed on this invoice.</p>` : `<div class="tot"><span>Amount due</span><b>${usd2(left)}</b></div>`}
    ${paid ? '' : payHTML(pi, left, payee, mail)}
    <h4>Details</h4><dl class="kv"><dt>For</dt><dd>${esc(s.row || P.title)}${cos ? ` (with ${esc(cos)})` : ''}</dd>${place ? `<dt>Project</dt><dd>${esc(place)}</dd>` : ''}${s.contract_no ? `<dt>Contract</dt><dd>#${esc(s.contract_no)}${Number(s.contract_total) > 0 ? ` · ${usd(s.contract_total)}${(s.cos || []).length ? ' with change orders' : ''}` : ''}</dd>` : ''}<dt>This invoice</dt><dd>${usd2(P.amount)}</dd>${Number(P.paid) > 0 ? `<dt>Paid on it</dt><dd>${usd2(P.paid)}</dd>` : ''}<dt>Due</dt><dd>${P.due ? esc(fmtDay(P.due)) : 'On receipt'}</dd>${P.sent_at ? `<dt>Sent</dt><dd>${esc(fmtDay(P.sent_at))}</dd>` : ''}</dl>
    <button class="cta dark noprint" data-print="1">Print or save as PDF</button></div>`;
}
// How to pay (cloud update 25): Pay online first (Stripe's secure page; the client never types card or bank numbers
// here), then Zelle and check. Only the ways Ron allowed on this invoice show. A bank payment that's on its way hides
// the buttons, so it isn't paid twice.
function payHTML(pi, left, payee, mail) {
  const ways = Array.isArray(P.ways) && P.ways.length ? P.ways : ['bank', 'card', 'zelle', 'check'], L = P.links || {}, on = P.online || null;
  const safe = (u) => (/^https:\/\/[a-z0-9.-]+\.stripe\.com\//i.test(u || '') ? u : '');
  // Beam's pay page (cloud update 27), when Ron pasted a Beam invoice link: one button, and no other Pay online buttons.
  const beam = ways.includes('beam') && /^https:\/\/([a-z0-9-]+\.)*trybeam\.com\//i.test(L.beam || '') ? L.beam : '';
  // QuickBooks' own pay page (cloud update 26), when Ron picked QuickBooks for the "Pay online" buttons: one button.
  const qb = !beam && (ways.includes('bank') || ways.includes('card')) && /^https:\/\/([a-z0-9-]+\.)*intuit\.com\//i.test(L.qb || '') ? L.qb : '';
  const bank = !beam && !qb && ways.includes('bank') && safe(L.bank), card = !beam && !qb && ways.includes('card') && safe(L.card);
  const zelle = ways.includes('zelle') && pi.zelle, check = ways.includes('check');
  // Payment services Ron added (cloud update 28): "Pay with PayPal" beside the other buttons; financing as its own box.
  const svcs = Object.values(L.svc && typeof L.svc === 'object' ? L.svc : {}).filter((x) => x && /^https:\/\/[a-z0-9.-]+(\/|$)/i.test(x.url || '') && x.n);
  const note = (n) => { const sv = (Array.isArray(pi.services) ? pi.services : []).find((y) => y && y.n === n); return sv?.note ? String(sv.note) : ''; };
  const svPay = svcs.filter((x) => x.kind !== 'finance'), svFin = svcs.filter((x) => x.kind === 'finance');
  const svBtns = svPay.map((x) => `<a class="cta svc paylink noprint" href="${esc(x.url)}" rel="noopener">Pay with ${esc(x.n)}</a><p class="hint paynote noprint">${note(x.n) ? esc(note(x.n)) + ' · ' : ''}On ${esc(x.n)}’s secure page.</p>`).join('');
  const fin = svFin.map((x) => `<div class="howbox fin noprint"><b>Pay over time</b>${note(x.n) ? esc(note(x.n)) + '. ' : ''}You can apply for financing with ${esc(x.n)}, on ${esc(x.n)}’s secure page.<a class="cta svc paylink" href="${esc(x.url)}" rel="noopener">See financing options with ${esc(x.n)}</a></div>`).join('');
  let online = '';
  if (on?.state === 'pending') online = `<div class="howbox wait noprint"><b>Your bank payment is on the way</b>${usd2(on.amt)} from your bank account, started ${esc(fmtDay(on.at))}. It takes about 4 business days to clear; this page shows Paid when it does. Nothing more to do.</div>`;
  else if (beam || qb || bank || card || svPay.length) online = `${on?.state === 'failed' ? `<div class="howbox bad noprint"><b>Your bank payment didn’t go through</b>The ${usd2(on.amt)} payment started ${esc(fmtDay(on.at))} was sent back by your bank. You can try again below, or pay another way.</div>` : ''}<h4 class="noprint">Pay online</h4>
    ${beam ? `<a class="cta beam paylink noprint" href="${esc(beam)}" rel="noopener">Pay with Beam</a><p class="hint paynote noprint">Bank account or card, on Beam’s secure page.</p>` : ''}
    ${qb ? `<a class="cta paylink noprint" href="${esc(qb)}" rel="noopener">${ways.includes('bank') && ways.includes('card') ? 'Pay online: bank or card' : ways.includes('bank') ? 'Pay from your bank account' : 'Pay by card'}</a><p class="hint paynote noprint">Secure, by QuickBooks (Intuit).</p>` : ''}
    ${bank ? `<a class="cta paylink noprint" href="${esc(bank)}" rel="noopener">Pay from your bank account</a><p class="hint paynote noprint">Secure, by Stripe. Takes about 4 business days to clear.</p>` : ''}
    ${card ? `<a class="cta ${bank ? 'dark ' : ''}paylink noprint" href="${esc(card)}" rel="noopener">Pay by card</a><p class="hint paynote noprint">Secure, by Stripe.</p>` : ''}
    ${svBtns}`;
  const other = `${zelle ? `<div class="howbox"><b>Zelle</b>Send ${usd2(left)} to <span class="sel">${esc(pi.zelle)}</span> (${esc(payee)}). Put “Invoice ${esc(P.no)}” in the memo.</div>` : ''}
    ${check || !zelle ? `<div class="howbox"><b>Check</b>Payable to ${esc(payee)}, with “Invoice ${esc(P.no)}” in the memo. Hand it to your project manager${mail ? `, or mail it to ${esc(mail)}` : ''}.</div>` : ''}`;
  if (on?.state === 'pending') return online; // it's being paid: no other ways, so it isn't paid twice
  return `${online}<h4>${online ? 'Or' : 'How to pay'}</h4>${other}${pi.note ? `<p class="hint">${esc(pi.note)}</p>` : ''}${fin}`;
}
function drawInv() {
  header();
  const app = $('#app');
  if (!P || P.state === 'missing') { app.innerHTML = '<div class="msg"><h1>This link doesn’t work</h1><p>Please ask Redone to send your invoice again.</p></div>'; return; }
  if (P.state === 'void') { app.innerHTML = '<div class="msg"><h1>This invoice was cancelled</h1><p>Nothing is owed on it. If Redone sent you a newer one, please use that link.</p></div>'; return; }
  document.title = `Invoice #${P.no} · Redone Remodeling & Building`;
  app.innerHTML = invoicePage() + foot();
}
const foot = () => `<p class="foot">${esc(S()?.company?.name || 'Redone Remodeling & Building Inc')} · License ${esc(S()?.company?.license || '')}</p>`;
function go(n) { st.step = n; st.err = ''; draw(); window.scrollTo(0, 0); }

// ---------- drawing pads ----------
const pads = {};
function pad(id) {
  const box = document.getElementById(id); if (!box) return;
  const c = box.querySelector('canvas'), r = c.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
  const g = c.getContext('2d'); g.scale(d, d); g.lineWidth = id === 'sigPad' ? 2.6 : 3; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  const p = pads[id] = { c, n: 0 }; let on = false, last = null;
  const at = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.addEventListener('pointerdown', (e) => { e.preventDefault(); on = true; c.setPointerCapture(e.pointerId); last = at(e); g.beginPath(); g.arc(last[0], last[1], 1.1, 0, 7); g.fillStyle = '#111'; g.fill(); p.n++; });
  c.addEventListener('pointermove', (e) => { if (!on) return; e.preventDefault(); const q = at(e); g.beginPath(); g.moveTo(...last); g.lineTo(...q); g.stroke(); last = q; p.n++; });
  const up = () => { on = false; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
}
function padImage(id) { // the drawing, trimmed, as a small see-through PNG
  const p = pads[id]; if (!p || p.n < 4) return null;
  const { c } = p, g = c.getContext('2d'), w = c.width, h = c.height, px = g.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (px[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 - x0 < 6 || y1 - y0 < 4) return null;
  const m = 8, o = document.createElement('canvas'), k = Math.min(1, 600 / (x1 - x0 + 2 * m));
  o.width = Math.round((x1 - x0 + 2 * m) * k); o.height = Math.round((y1 - y0 + 2 * m) * k);
  const og = o.getContext('2d'); // see-through, so it never covers the form's printing
  og.drawImage(c, x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}

// ---------- signing ----------
async function signIt() {
  st.name = $('#nm').value.trim(); st.consent = $('#ok').checked; st.err = '';
  const sig = padImage('sigPad');
  if (st.name.length < 2) st.err = 'Please type your full name.';
  else if (!sig) st.err = 'Please sign in the box with your finger.';
  else if (!st.consent) st.err = 'Please tick the box to agree to sign electronically.';
  if (st.err) return draw();
  st.busy = true; draw();
  try {
    await rpc('client_sign', { t: TOKEN, b: isCo() ? { v: S().v, consent: true, name: st.name, sig } : { v: S().v, consent: true, name: st.name, sig, initials: st.iniImg, age65: st.age65, arb: !!st.ini.arb, ini: { copy: !!st.ini.copy, age: !!st.ini.age, cancel: !!st.ini.cancel }, addons: chosen().map((a) => a.id) } });
    P = await rpc('client_proposal', { t: TOKEN }); st.busy = false; st.step = isCo() ? 2 : 4; draw(); window.scrollTo(0, 0);
  } catch (e) {
    st.busy = false; st.err = e.message;
    if (/updated/.test(e.message)) { P = await rpc('client_proposal', { t: TOKEN }).catch(() => P); st.step = 0; st.err = ''; draw(); alert(e.message); return; }
    draw();
  }
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  if (d.reload) return location.reload();
  if (d.print) return window.print();
  if (d.go !== undefined) return go(Number(d.go));
  if (d.clr) { const p = pads[d.clr]; if (p) { p.c.getContext('2d').clearRect(0, 0, p.c.width, p.c.height); p.n = 0; } return; }
  if (d.adopt) { const im = padImage('iniPad'); if (!im) return alert('Please draw your initials in the box first.'); st.iniImg = im; return draw(); }
  if (d.reini) { st.iniImg = null; st.ini = {}; return draw(); }
  if (d.ini) { st.ini[d.ini] = !st.ini[d.ini]; return draw(); }
  if (d.age !== undefined) { const v = d.age === '1'; if (st.age65 !== v) { st.age65 = v; st.ini.age = false; st.ini.cancel = false; } return draw(); }
  if (d.sign) return signIt();
});
document.addEventListener('change', (e) => { if (e.target.dataset.add) { st.add[e.target.dataset.add] = e.target.checked; draw(); } });

(async () => {
  if (INVT) { // an invoice
    document.title = 'Your invoice · Redone Remodeling & Building';
    $('#app').innerHTML = '<p class="load">Opening your invoice…</p>';
    if (!CFG.url) { P = { state: 'missing' }; return drawInv(); }
    try { P = await rpc('client_invoice', { t: INVT }); }
    catch (e) { $('#app').innerHTML = `<div class="msg"><h1>We couldn’t open your invoice</h1><p>${esc(e.message)}</p><button class="cta dark" data-reload="1">Try again</button></div>`; return; }
    if (!P || !P.state) P = { state: 'missing' };
    return drawInv();
  }
  if (!CFG.url || !TOKEN) { P = { state: 'missing' }; return draw(); }
  try { P = await rpc('client_proposal', { t: TOKEN }); }
  catch (e) { $('#app').innerHTML = `<div class="msg"><h1>We couldn’t open your proposal</h1><p>${esc(e.message)}</p><button class="cta dark" data-reload="1">Try again</button></div>`; return; }
  if (!P || !P.state) P = { state: 'missing' };
  draw();
})();
