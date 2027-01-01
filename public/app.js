(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { dashboard: null, accounts: [], categories: [], transactions: [], budgets: [], goals: [], page: "dashboard", busy: false };
  const API = "/api/finance";
  const money = paisa => new Intl.NumberFormat("en-NP", { style: "currency", currency: "NPR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((Number(paisa) || 0) / 100);
  const paisa = value => Math.round(Number(value) * 100);
  const dateToday = () => new Date().toLocaleDateString("en-CA");
  const dateLabel = value => value ? new Date(value + "T00:00:00").toLocaleDateString("en-NP", { day: "2-digit", month: "short", year: "numeric" }) : "â€”";
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  let toastTimer;
  function toast(message) { const el=$("#toast"); el.textContent=message; el.classList.add("show"); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"),3000); }
  async function request(path, options={}) {
    const token = window.ANTEMA_AUTH?.getAccessToken?.();
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {})
    };

    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${API}${path}`, {
      ...options,
      headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Request failed (${response.status})`);
    }

    return data;
  }
  function icon(name) { return `<i data-lucide="${name}"></i>`; }
  function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }
  function accountIcon(type) { return ({ bank:"landmark", cash:"banknote", savings:"piggy-bank", wallet:"smartphone", other:"wallet" })[type] || "wallet"; }
  function accountName(id) { return state.accounts.find(a=>a.id===id)?.name || "Unknown account"; }
  function categoryName(id) { return state.categories.find(c=>c.id===id)?.name || "Uncategorized"; }
  function typeLabel(type) { return type === "income" ? "Income" : type === "expense" ? "Expense" : "Transfer"; }
  function amountClass(type) { return type === "income" ? "amount-income" : type === "expense" ? "amount-expense" : "amount-transfer"; }
  function signedAmount(t) { return `${t.transaction_type==="income"?"+":t.transaction_type==="expense"?"âˆ’":""}${money(t.amount_paisa)}`; }
  function transactionAccount(t) { return t.transaction_type==="transfer" ? `${t.from_account_name || accountName(t.from_account_id)} â†’ ${t.to_account_name || accountName(t.to_account_id)}` : (t.account_name || accountName(t.account_id)); }
  function renderTransactionRow(t, withActions=false) {
    const label = t.description || typeLabel(t.transaction_type);
    const sub = t.transaction_type==="transfer" ? "Account transfer" : (t.category_name || categoryName(t.category_id));
    return `<tr><td><div class="transaction-cell"><span class="transaction-icon">${icon(t.transaction_type==="income"?"arrow-down-left":t.transaction_type==="expense"?"arrow-up-right":"arrow-left-right")}</span><span><strong>${escapeHTML(label)}</strong><small>${escapeHTML(sub)}</small></span></div></td><td>${escapeHTML(transactionAccount(t))}</td>${withActions?`<td>${escapeHTML(t.category_name || categoryName(t.category_id) || "â€”")}</td>`:""}<td class="date-cell">${dateLabel(t.transaction_date)}</td><td><span class="type-badge ${t.transaction_type}">${typeLabel(t.transaction_type)}</span></td><td class="align-right ${amountClass(t.transaction_type)}">${signedAmount(t)}</td>${withActions?`<td><div class="row-actions"><button data-edit="${t.id}" title="Edit">${icon("pencil")}</button><button data-delete="${t.id}" title="Delete">${icon("trash-2")}</button></div></td>`:""}</tr>`;
  }
  async function loadAll() {
    try {
      const results = await Promise.allSettled([
        request("/dashboard"),
        request("/accounts"),
        request("/categories"),
        request("/transactions?limit=500"),
        request("/budgets"),
        request("/goals")
      ]);

      const get = (index, fallback) =>
        results[index].status === "fulfilled" ? results[index].value : fallback;

      const dashboard = get(0, {});
      const accounts = get(1, []);
      state.dashboard = dashboard;
      state.accounts = Array.isArray(accounts) ? accounts :
        (Array.isArray(accounts?.value) ? accounts.value :
        (Array.isArray(dashboard?.accounts) ? dashboard.accounts : []));
      state.categories = get(2, []);
      state.transactions = get(3, []);
      state.budgets = get(4, []);
      state.goals = get(5, []);

      results.forEach((result, index) => {
        if (result.status === "rejected") {
          console.warn("[ANTEMA] Resource load failed:", index, result.reason);
        }
      });

      renderAll();
      console.log("[ANTEMA] Loaded accounts:", state.accounts.length);
    } catch (error) {
      toast(error.message);
      console.error(error);
    }
  }
  function renderAll() {
    renderDashboard(); renderTransactions(); renderAccounts(); renderCategories(); renderBudgets(); renderGoals(); updateAIContext(); populateSelects(); refreshIcons();
  }
  function renderDashboard() {
    const d=state.dashboard; if(!d)return;
    $("#totalBalance").textContent=money(d.totals.balance_paisa);
    $("#totalIncome").textContent=money(d.totals.income_paisa);
    $("#totalExpense").textContent=money(d.totals.expense_paisa);
    $("#netCashflow").textContent=money(d.totals.net_cashflow_paisa);
    $("#netCashflow").style.color=d.totals.net_cashflow_paisa>=0?"var(--green)":"#ff7185";
    $("#cashflowFoot").textContent=d.totals.net_cashflow_paisa>=0?"Positive cash flow this month":"Negative cash flow this month";
    $("#periodLabel").textContent=d.period.default_period?"This month":`${d.period.from} â€“ ${d.period.to}`;
    $("#todayLabel").textContent=new Date().toLocaleDateString("en-NP",{weekday:"short",day:"numeric",month:"short",year:"numeric"});
    const accounts=d.accounts||[];
    $("#dashboardAccounts").innerHTML=accounts.length?accounts.filter(a=>a.is_active!==0).slice(0,4).map(a=>`<div class="mini-account"><span class="account-symbol">${icon(accountIcon(a.account_type))}</span><span class="mini-account-copy"><strong>${escapeHTML(a.name)}</strong><small>${escapeHTML(a.account_type)}</small></span><strong class="mini-account-balance">${money(a.balance_paisa)}</strong></div>`).join(""):`<div class="empty-state compact-empty">No accounts yet. Add your first account.</div>`;
    const recent=d.recent_transactions||[];
    $("#recentRows").innerHTML=recent.length?recent.slice(0,6).map(t=>renderTransactionRow(t)).join(""):`<tr><td colspan="5" class="table-empty">No transactions yet. Add your first transaction.</td></tr>`;
    drawChart(); refreshIcons();
  }
  function drawChart() {
    const canvas=$("#cashflowChart"), empty=$("#chartEmpty"), ctx=canvas.getContext("2d");
    const rect=canvas.getBoundingClientRect(), ratio=window.devicePixelRatio||1;
    canvas.width=Math.max(1,rect.width*ratio); canvas.height=Math.max(1,rect.height*ratio); ctx.setTransform(ratio,0,0,ratio,0,0);
    const w=rect.width,h=rect.height; ctx.clearRect(0,0,w,h);
    const monthStart=state.dashboard?.period?.from;
    const monthEnd=state.dashboard?.period?.to;
    const items=state.transactions.filter(t=>t.status==="posted" && t.transaction_type!=="transfer" && (!monthStart||t.transaction_date>=monthStart) && (!monthEnd||t.transaction_date<=monthEnd));
    if(!items.length){empty.classList.add("visible");return;} empty.classList.remove("visible");
    const days=Number(monthEnd?.slice(-2))||new Date().getDate(), income=Array(days).fill(0), expense=Array(days).fill(0);
    items.forEach(t=>{const day=Number(t.transaction_date.slice(-2))-1;if(day>=0&&day<days)(t.transaction_type==="income"?income:expense)[day]+=Number(t.amount_paisa)/100;});
    const max=Math.max(1,...income,...expense), left=8,right=8,top=12,bottom=24,chartH=h-top-bottom,chartW=w-left-right;
    ctx.font="9px DM Sans"; ctx.textBaseline="middle";
    for(let i=0;i<4;i++){const y=top+(chartH/3)*i;ctx.strokeStyle="#292932";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();}
    const step=chartW/days, barW=Math.max(2,Math.min(8,step*.28));
    for(let i=0;i<days;i++){const x=left+i*step+step/2;const ih=income[i]/max*(chartH-7),eh=expense[i]/max*(chartH-7);ctx.fillStyle="#38c995";ctx.beginPath();ctx.roundRect(x-barW-1,top+chartH-ih,barW,ih,3);ctx.fill();ctx.fillStyle="#f0445f";ctx.beginPath();ctx.roundRect(x+1,top+chartH-eh,barW,eh,3);ctx.fill();}
    [1,Math.ceil(days/4),Math.ceil(days/2),Math.ceil(days*3/4),days].forEach(day=>{const x=left+(day-.5)*step;ctx.fillStyle="#777783";ctx.textAlign="center";ctx.fillText(String(day),x,h-9);});
  }
  function renderTransactions() {
    const search=($("#transactionSearch")?.value||"").toLowerCase(), type=$("#typeFilter")?.value||"", account=$("#accountFilter")?.value||"";
    const rows=state.transactions.filter(t=>(!type||t.transaction_type===type)&&(!account||t.account_id===account||t.from_account_id===account||t.to_account_id===account)&&(!search||`${t.description} ${t.category_name} ${t.account_name} ${t.from_account_name} ${t.to_account_name}`.toLowerCase().includes(search)));
    $("#transactionRows").innerHTML=rows.length?rows.map(t=>renderTransactionRow(t,true)).join(""):`<tr><td colspan="7" class="table-empty">No matching transactions.</td></tr>`;
    $("#transactionCount").textContent=`${rows.length} transaction${rows.length===1?"":"s"}`;
    refreshIcons();
  }
  function accountProviderType(provider) {
    const name = String(provider || "").trim().toLowerCase();

    const wallets = [
      "esewa", "khalti", "ime pay", "prabhupay",
      "cellpay", "moru", "mypay", "namaste pay"
    ];

    if (name === "cash") return "cash";
    if (wallets.includes(name)) return "wallet";
    if (name.includes("cooperative") || name.includes("microfinance") ||
        name.includes("finance")) return "savings";
    if (name.includes("bank") || name.includes("bikas bank") ||
        name.includes("development bank") || name === "other bank") return "bank";

    return "other";
  }

  // ACCOUNTS_BANKING_HUB_V1 â€” renders live saved accounts, never demo balances.
  const accountHubUI = { selectedId: null, filter: "all", showTotal: true, revealNumber: false };

  function accountHubMeta(account) {
    const provider = String(account.institution || account.name || "Account");
    const lower = provider.toLowerCase();
    let slug = "generic";
    if (lower.includes("esewa")) slug = "esewa";
    else if (lower.includes("khalti")) slug = "khalti";
    else if (lower.includes("nic")) slug = "nicasia";
    else if (lower.includes("global ime")) slug = "globalime";
    else if (lower.includes("nepal bank") || lower.includes("nbl")) slug = "nbl";
    const type = String(account.account_type || "").toLowerCase();
    const kind = type === "bank" || type === "savings" || lower.includes("bank") || lower.includes("limited") ? "bank" : "wallet";
    const short = ({esewa:"eS",khalti:"K",nicasia:"NIC",globalime:"G",nbl:"NBL",generic:"ANT"})[slug];
    const logo = ({esewa:"/images/providers/esewa.svg",khalti:"/images/providers/khalti.ico",nicasia:"/images/providers/nic-asia.png",globalime:"/images/providers/global-ime.ico",nbl:"/images/providers/nepal-bank.ico"})[slug];
    return { provider, slug, kind, short, logo };
  }

  function accountHubActive() {
    return state.accounts.filter(a => a.deleted_at == null && a.is_active !== false && a.is_active !== 0);
  }

  function accountHubMaskedNumber(value) {
    const raw = String(value || "").trim();
    if (!raw) return "No account number saved";
    return "â€¢â€¢â€¢â€¢ â€¢â€¢â€¢â€¢ " + raw.slice(-4);
  }

  function accountHubTransactions(account) {
    return state.transactions.filter(t =>
      String(t.account_id || "") === String(account.id) ||
      String(t.from_account_id || "") === String(account.id) ||
      String(t.to_account_id || "") === String(account.id)
    ).sort((a,b) => String(b.transaction_date || "").localeCompare(String(a.transaction_date || ""))).slice(0,3);
  }

  function accountHubAmountForTransaction(tx, account) {
    if (tx.transaction_type === "transfer") {
      return String(tx.to_account_id || "") === String(account.id) ? Number(tx.amount_paisa || 0) : -Number(tx.amount_paisa || 0);
    }
    return tx.transaction_type === "income" ? Number(tx.amount_paisa || 0) : -Number(tx.amount_paisa || 0);
  }

  function accountHubBrand(account, meta) {
    if (meta.logo) {
      return `<img src="${meta.logo}" alt="" class="w-9 h-9 rounded-xl object-contain bg-white/90 p-1" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex'"><span class="banking-brand-mark" style="display:none">${meta.short}</span>`;
    }
    return `<span class="banking-brand-mark">${meta.short}</span>`;
  }

  function accountHubTilt(card) {
    if (card.dataset.tiltReady) return;
    card.dataset.tiltReady = "1";
    card.addEventListener("pointermove", event => {
      if (event.pointerType === "touch") return;
      const rect = card.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - .5;
      const y = (event.clientY - rect.top) / rect.height - .5;
      card.style.transform = `perspective(900px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translateY(-2px)`;
    });
    card.addEventListener("pointerleave", () => { card.style.transform = ""; });
  }

  function renderAccounts() {
    const root = $("#page-accounts");
    if (!root) return;
    const active = accountHubActive();
    const banks = active.filter(a => accountHubMeta(a).kind === "bank");
    const wallets = active.filter(a => accountHubMeta(a).kind === "wallet");
    const visible = accountHubUI.filter === "bank" ? banks : accountHubUI.filter === "wallet" ? wallets : active;
    if (!visible.some(a => String(a.id) === String(accountHubUI.selectedId))) {
      accountHubUI.selectedId = visible[0]?.id ?? null;
      accountHubUI.revealNumber = false;
    }

    root.querySelector('[data-filter="all"]').textContent = `All (${active.length})`;
    root.querySelector('[data-filter="wallet"]').textContent = `Wallets (${wallets.length})`;
    root.querySelector('[data-filter="bank"]').textContent = `Bank Cards (${banks.length})`;
    $$(".filter-tab", root).forEach(tab => {
      const selected = tab.dataset.filter === accountHubUI.filter;
      tab.className = `filter-tab flex-1 sm:flex-none px-4 py-2 rounded-xl text-sm font-semibold transition ${selected ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:text-white"}`;
      tab.setAttribute("aria-selected", String(selected));
    });

    const totalPaisa = active.reduce((sum,a) => sum + Number(a.balance_paisa || 0), 0);
    $("#totalBalanceDisplay").textContent = accountHubUI.showTotal ? money(totalPaisa) : "Rs. â€¢â€¢â€¢,â€¢â€¢â€¢.â€¢â€¢";
    $("#toggleTotalBtn").textContent = accountHubUI.showTotal ? "Hide" : "Show";
    $("#bankCountDisplay").textContent = banks.length;
    $("#walletCountDisplay").textContent = wallets.filter(a => String(a.account_type || "").toLowerCase() === "wallet").length;
    $("#cashCountDisplay").textContent = wallets.filter(a => String(a.account_type || "").toLowerCase() === "cash").length;

    const bankSection = $("#bankSection"), walletSection = $("#walletSection");
    bankSection.hidden = accountHubUI.filter === "wallet";
    walletSection.hidden = accountHubUI.filter === "bank";

    const cardHTML = account => {
      const meta = accountHubMeta(account);
      const selected = String(account.id) === String(accountHubUI.selectedId);
      const number = accountHubMaskedNumber(account.account_number);
      const balance = accountHubUI.showTotal ? money(account.balance_paisa) : "Rs. â€¢â€¢â€¢,â€¢â€¢â€¢";
      const logo = accountHubBrand(account, meta);
      const title = escapeHTML(meta.provider);
      const subtitle = escapeHTML(account.name || meta.provider);
      if (meta.kind === "bank") {
        return `<article tabindex="0" role="button" aria-label="View ${title} account details" data-account-card="${escapeHTML(account.id)}" class="card-3d bank-card-visual ${"bg-" + meta.slug} rounded-3xl p-5 sm:p-6 text-white select-none ${selected ? "card-selected" : "border border-white/15"}">
          <div class="flex items-start justify-between gap-2 mb-6 relative z-10">
            <div class="flex items-center gap-3">${logo}<div><h3 class="font-bold text-base leading-tight">${title}</h3><p class="text-[11px] text-white/75">${subtitle}</p></div></div>
            <span class="text-[10px] font-bold uppercase px-2 py-1 rounded-full bg-black/20 border border-white/20">Bank</span>
          </div>
          <div class="flex items-center justify-between mb-5 relative z-10">
            <svg viewBox="0 0 44 32" class="w-10 h-7" aria-hidden="true"><defs><linearGradient id="antemaChip${escapeHTML(account.id)}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f7e29a"/><stop offset="50%" stop-color="#d4a64a"/><stop offset="100%" stop-color="#f2d57c"/></linearGradient></defs><rect x="1" y="1" width="42" height="30" rx="6" fill="url(#antemaChip${escapeHTML(account.id)})" stroke="rgba(0,0,0,.28)" stroke-width="1.2"/><path d="M1 12h14m14 0h14M1 20h14m14 0h14M15 1v30M29 1v30M15 12h14v8H15z" fill="none" stroke="rgba(90,60,10,.55)" stroke-width="1.1"/></svg>
            <span class="font-mono text-sm sm:text-base tracking-[0.14em] text-white/95">${escapeHTML(number)}</span>
          </div>
          <div class="flex items-end justify-between gap-2 relative z-10">
            <div><p class="text-[10px] uppercase tracking-widest text-white/65">Available Balance</p><p class="text-lg font-bold font-mono">${balance}</p></div>
            <div class="text-right"><p class="text-[10px] uppercase tracking-widest text-white/65 mb-0.5">${escapeHTML(String(account.account_type || "Account").toUpperCase())}</p><span class="font-extrabold italic tracking-tighter text-white text-xl">BANK</span></div>
          </div>
        </article>`;
      }
      return `<article tabindex="0" role="button" aria-label="View ${title} wallet details" data-account-card="${escapeHTML(account.id)}" class="card-3d ${"bg-" + meta.slug} rounded-3xl p-5 sm:p-6 text-white select-none ${selected ? "card-selected" : "border border-white/15"}">
        <div class="flex items-start justify-between gap-2 mb-5 relative z-10">
          <div class="flex items-center gap-3">${logo}<div><h3 class="font-bold text-base leading-tight">${title}</h3><p class="text-[11px] text-white/80">${subtitle}</p></div></div>
          <span class="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-white/15 border border-white/20">Active</span>
        </div>
        <div class="mb-5 relative z-10"><p class="text-[10px] uppercase tracking-widest text-white/70">Account Number</p><p class="font-mono text-sm tracking-wider text-white/95 mt-0.5">${escapeHTML(number)}</p></div>
        <div class="flex items-end justify-between gap-3 relative z-10">
          <div><p class="text-[10px] uppercase tracking-widest text-white/70">Balance</p><p class="text-xl font-bold font-mono">${balance}</p></div>
          <div class="flex items-center gap-2">
            <button data-wallet-action="load" data-account-id="${escapeHTML(account.id)}" type="button" class="px-3 py-1.5 rounded-xl bg-white text-slate-950 text-xs font-bold hover:bg-slate-200 transition">Load</button>
            <button data-wallet-action="send" data-account-id="${escapeHTML(account.id)}" type="button" class="px-3 py-1.5 rounded-xl bg-white/20 border border-white/25 text-white text-xs font-bold hover:bg-white/30 transition">Send</button>
          </div>
        </div>
      </article>`;
    };

    $("#bankCardsGrid").innerHTML = (accountHubUI.filter === "wallet" ? [] : banks).map(cardHTML).join("") ||
      (accountHubUI.filter === "wallet" ? "" : `<div class="account-empty md:col-span-2">No bank cards added yet. Use <strong>Add Account / Card</strong> to add one.</div>`);
    $("#walletsGrid").innerHTML = (accountHubUI.filter === "bank" ? [] : wallets).map(cardHTML).join("") ||
      (accountHubUI.filter === "bank" ? "" : `<div class="account-empty md:col-span-2">No digital wallets or cash accounts added yet. Add one to see it here.</div>`);
    $$(".card-3d", root).forEach(accountHubTilt);

    const selected = visible.find(a => String(a.id) === String(accountHubUI.selectedId));
    const panel = $("#detailsPanel");
    if (!selected) {
      panel.innerHTML = `<div class="flex flex-col items-center text-center py-10"><div class="rounded-2xl bg-white/5 p-4 mb-4"><i data-lucide="wallet" class="w-8 h-8 text-slate-400"></i></div><h2 class="text-lg font-bold text-white">No account linked yet</h2><p class="text-sm text-slate-400 mt-2 max-w-xs">Add a bank account, digital wallet or cash account to see its balance and recent activity here.</p><button id="emptyAddAccountBtn" type="button" class="mt-5 rounded-xl bg-white text-slate-950 px-4 py-2.5 text-sm font-bold">Add Account / Card</button></div>`;
      $("#emptyAddAccountBtn").addEventListener("click", openAccountPicker);
      refreshIcons();
      return;
    }

    const meta = accountHubMeta(selected);
    const recent = accountHubTransactions(selected);
    const monthPrefix = new Date().toISOString().slice(0,7);
    const monthlyExpenses = state.transactions.filter(t =>
      t.transaction_type === "expense" &&
      String(t.account_id || "") === String(selected.id) &&
      String(t.transaction_date || "").startsWith(monthPrefix)
    ).reduce((sum,t) => sum + Number(t.amount_paisa || 0), 0);
    const shownNumber = accountHubUI.revealNumber ? (selected.account_number || "Not provided") : accountHubMaskedNumber(selected.account_number);
    panel.innerHTML = `
      <div class="flex items-start justify-between gap-3 mb-5">
        <div class="flex items-center gap-3">${accountHubBrand(selected,meta)}<div><h2 class="text-lg font-bold text-white leading-tight">${escapeHTML(meta.provider)}</h2><p class="text-xs text-slate-400">${escapeHTML(selected.name || meta.provider)} Â· ${meta.kind === "bank" ? "Bank account" : "Digital wallet / cash"}</p></div></div>
        <span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Saved</span>
      </div>
      <div class="rounded-2xl bg-white/[0.04] border border-white/10 p-4 mb-5">
        <div class="text-xs uppercase tracking-wider text-slate-400">Available Balance</div>
        <div class="text-2xl font-extrabold font-mono text-white mt-1">${accountHubUI.showTotal ? money(selected.balance_paisa) : "Rs. â€¢â€¢â€¢,â€¢â€¢â€¢.â€¢â€¢"}</div>
        <div class="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
          <span class="text-slate-400">Account Number</span>
          <div class="flex items-center gap-2"><span class="font-mono text-slate-200">${escapeHTML(shownNumber)}</span><button id="revealToggleBtn" type="button" class="text-sky-400 hover:text-sky-300 font-semibold transition">${accountHubUI.revealNumber ? "Hide" : "Reveal"}</button></div>
        </div>
        <div class="mt-2 flex items-center justify-between gap-2 text-xs"><span class="text-slate-400">Account record ID</span><span class="font-mono text-slate-300">${escapeHTML(String(selected.id).slice(0,12))}</span></div>
      </div>
      <div class="grid grid-cols-2 gap-3 mb-5">
        <button id="copyAccountBtn" type="button" class="account-detail-action rounded-2xl px-4 py-3 text-sm font-semibold bg-white/10 hover:bg-white/15 border border-white/10 text-white transition">Copy Account No.</button>
        <button id="editSelectedAccountBtn" type="button" class="account-detail-action rounded-2xl px-4 py-3 text-sm font-semibold bg-white text-slate-950 hover:bg-slate-200 transition">Edit Account</button>
      </div>
      <div class="mb-6">
        <div class="flex items-center justify-between text-xs mb-2"><span class="text-slate-400 font-medium">This Month's Expenses</span><span class="font-mono text-slate-200">${money(monthlyExpenses)}</span></div>
        <p class="text-[11px] text-slate-500">Calculated from saved transactions for this account. No spending limit is assumed.</p>
      </div>
      <div>
        <h3 class="text-xs font-bold uppercase tracking-[0.16em] text-slate-400 mb-3">Recent Transactions</h3>
        <div class="space-y-2.5">${recent.length ? recent.map(tx => {
          const amount = accountHubAmountForTransaction(tx,selected);
          const positive = amount >= 0;
          return `<div class="account-tx-row flex items-center justify-between gap-3 p-3 rounded-2xl transition"><div class="min-w-0"><p class="text-sm font-semibold text-white truncate">${escapeHTML(tx.description || typeLabel(tx.transaction_type))}</p><p class="text-xs text-slate-400">${escapeHTML(dateLabel(tx.transaction_date))} Â· ${escapeHTML(tx.transaction_type || "Transaction")}</p></div><span class="text-sm font-bold font-mono whitespace-nowrap ${positive ? "text-emerald-400" : "text-slate-100"}">${positive ? "+" : "âˆ’"}${money(Math.abs(amount))}</span></div>`;
        }).join("") : `<div class="account-empty">No transactions recorded for this account yet.</div>`}</div>
      </div>
      <div class="mt-5 pt-4 border-t border-white/10 flex items-center justify-between gap-3"><span class="text-xs text-slate-500">Account management</span><button id="archiveSelectedAccountBtn" type="button" class="text-xs font-semibold text-rose-300 hover:text-rose-200">Archive account</button></div>
    `;

    $("#revealToggleBtn").addEventListener("click", () => { accountHubUI.revealNumber = !accountHubUI.revealNumber; renderAccounts(); });
    $("#copyAccountBtn").addEventListener("click", async () => {
      if (!selected.account_number) { toast("No account number is saved for this account."); return; }
      try { await navigator.clipboard.writeText(String(selected.account_number)); toast("Account number copied."); }
      catch (_) { toast("Clipboard access is unavailable in this browser."); }
    });
    $("#editSelectedAccountBtn").addEventListener("click", () => openAccount(selected));
    $("#archiveSelectedAccountBtn").addEventListener("click", () => archiveAccount(selected.id));
    refreshIcons();
  }

  function openAccountPicker() {
    const modal = $("#addModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    refreshIcons();
  }

  function closeAccountPicker() {
    const modal = $("#addModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }

  function handleAccountHubClick(event) {
    const walletAction = event.target.closest("[data-wallet-action]");
    if (walletAction) {
      event.stopPropagation();
      const account = state.accounts.find(a => String(a.id) === String(walletAction.dataset.accountId));
      if (!account) return;
      openTransaction();
      $("#transactionType").value = walletAction.dataset.walletAction === "load" ? "income" : "expense";
      toggleTransferFields();
      populateSelects();
      $("#transactionAccount").value = account.id;
      $("#transactionDescription").value = walletAction.dataset.walletAction === "load" ? `Wallet load â€” ${account.name}` : `Wallet payment â€” ${account.name}`;
      return;
    }
    const card = event.target.closest("[data-account-card]");
    if (card) {
      accountHubUI.selectedId = card.dataset.accountCard;
      accountHubUI.revealNumber = false;
      renderAccounts();
    }
  }

  function renderCategories() {
    const render=list=>list.length?list.map(c=>`<div class="category-item"><span>${escapeHTML(c.icon||"")} ${escapeHTML(c.name)}</span><small>${c.is_default?"Default":"Custom"}</small></div>`).join(""):`<div class="empty-state">No categories found.</div>`;
    $("#expenseCategories").innerHTML=render(state.categories.filter(c=>c.category_type==="expense"));
    $("#incomeCategories").innerHTML=render(state.categories.filter(c=>c.category_type==="income"));
  }
  function populateSelects() {
    const active=state.accounts.filter(a=>a.is_active!==0&&a.deleted_at==null);
    const opts=active.map(a=>`<option value="${a.id}">${escapeHTML(a.name)}</option>`).join("");
    $("#transactionAccount").innerHTML=opts;$("#fromAccount").innerHTML=opts;$("#toAccount").innerHTML=opts;
    $("#accountFilter").innerHTML=`<option value="">All accounts</option>${opts}`;
    const updateCategory=()=>{const type=$("#transactionType").value;const cats=state.categories.filter(c=>c.category_type===type);$("#transactionCategory").innerHTML=`<option value="">Uncategorized</option>${cats.map(c=>`<option value="${c.id}">${escapeHTML(c.name)}</option>`).join("")}`;};
    updateCategory();
  }
  function updateAIContext() {
    const d=state.dashboard;if(!d)return;
    $("#aiBalance").textContent=money(d.totals.balance_paisa);$("#aiIncome").textContent=money(d.totals.income_paisa);$("#aiExpense").textContent=money(d.totals.expense_paisa);$("#aiAccounts").textContent=String(state.accounts.filter(a=>a.is_active!==0).length);
  }
  function navigate(page) {
    state.page=page;
    $$(".page-view").forEach(el=>el.classList.toggle("active",el.id===`page-${page}`));
    $$(".nav-link").forEach(el=>el.classList.toggle("active",el.dataset.page===page));
    const labels={dashboard:"Overview",transactions:"Transactions",accounts:"Accounts",categories:"Categories",assistant:"AI Assistant",budgets:"Budgets",goals:"Savings goals"};
    $("#pageCrumb").textContent=labels[page]||"Overview";$("#sidebar").classList.remove("open");window.scrollTo({top:0,behavior:"smooth"});
    if(page==="assistant")updateAIContext();
  }
  function openTransaction(t=null) {
    $("#transactionForm").reset();$("#editTransactionId").value=t?.id||"";$("#transactionType").value=t?.transaction_type||"expense";
    populateSelects();$("#transactionDate").value=t?.transaction_date||dateToday();$("#transactionAmount").value=t?(Number(t.amount_paisa)/100).toFixed(2):"";
    $("#transactionDescription").value=t?.description||"";$("#transactionNotes").value=t?.notes||"";
    if(t?.transaction_type==="transfer"){ $("#fromAccount").value=t.from_account_id;$("#toAccount").value=t.to_account_id; }
    else {$("#transactionAccount").value=t?.account_id||state.accounts.find(a=>a.is_active!==0)?.id||"";$("#transactionCategory").value=t?.category_id||"";}
    $("#modalTitle").textContent=t?"Edit transaction":"New transaction";$("#modalEyebrow").textContent=t?"UPDATE RECORD":"FINANCIAL RECORD";$("#saveTransaction").textContent=t?"Save changes":"Save transaction";$("#transactionError").textContent="";
    toggleTransferFields();$("#modalBackdrop").hidden=false;refreshIcons();
  }
  function closeTransaction(){ $("#modalBackdrop").hidden=true; }
  function toggleTransferFields(){const transfer=$("#transactionType").value==="transfer";$("#regularFields").hidden=transfer;$("#transferFields").hidden=!transfer;$("#transactionAccount").required=!transfer;$("#fromAccount").required=transfer;$("#toAccount").required=transfer;$("#transactionCategory").disabled=transfer;}
  function openAccount(account = null) {
    $("#accountForm").reset();
    $("#editAccountId").value = account?.id || "";
    $("#accountName").value = account?.name || "";
    $("#accountType").value = account?.account_type || "bank";
    $("#accountInstitution").value = account?.institution || "";
    $("#accountNumber").value = account?.account_number || "";
    $("#accountOpening").value = account ? (Number(account.opening_balance_paisa || 0) / 100).toFixed(2) : "0";
    $("#accountError").textContent = "";
    $("#accountModalTitle").textContent = account ? "Edit account" : "Add account";
    $("#saveAccountButton").textContent = account ? "Save changes" : "Create account";
    $("#accountModalBackdrop").hidden = false;
  }
  function closeAccount(){ $("#accountModalBackdrop").hidden=true; }
  async function saveTransaction(event) {
    event.preventDefault();const id=$("#editTransactionId").value,type=$("#transactionType").value;
    const payload={transaction_type:type,amount_paisa:paisa($("#transactionAmount").value),transaction_date:$("#transactionDate").value,description:$("#transactionDescription").value.trim(),notes:$("#transactionNotes").value.trim(),status:"posted",source:"manual"};
    if(type==="transfer"){payload.from_account_id=$("#fromAccount").value;payload.to_account_id=$("#toAccount").value;}
    else{payload.account_id=$("#transactionAccount").value;payload.category_id=$("#transactionCategory").value||null;}
    const button=$("#saveTransaction");button.disabled=true;button.textContent="Saving...";
    try{await request(id?`/transactions/${id}`:"/transactions",{method:id?"PUT":"POST",body:JSON.stringify(payload)});closeTransaction();await loadAll();toast(id?"Transaction updated":"Transaction saved");}
    catch(error){$("#transactionError").textContent=error.message;}
    finally{button.disabled=false;button.textContent=id?"Save changes":"Save transaction";}
  }
  async function saveAccount(event) {
    event.preventDefault();
    const id = $("#editAccountId").value;
    const payload = {
      name: $("#accountName").value.trim(),
      account_type: $("#accountType").value,
      institution: $("#accountInstitution").value,
      account_number: $("#accountNumber").value.trim(),
      opening_balance_paisa: paisa($("#accountOpening").value)
    };
    try {
      await request(id ? "/accounts/" + encodeURIComponent(id) : "/accounts", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(payload)
      });
      closeAccount();
      await loadAll();
      toast(id ? "Account updated" : "Account created");
    } catch (error) {
      $("#accountError").textContent = error.message;
    }
  }

  async function archiveAccount(id) {
    const account = state.accounts.find(a => a.id === id);
    if (!account || !confirm("Archive " + account.name + "? Existing transactions will be preserved.")) return;
    try {
      await request("/accounts/" + encodeURIComponent(id), { method: "DELETE" });
      await loadAll();
      toast("Account archived");
    } catch (error) {
      toast(error.message);
    }
  }
  async function addCategory(type){const name=prompt(`New ${type} category name:`);if(!name||!name.trim())return;try{await request("/categories",{method:"POST",body:JSON.stringify({name:name.trim(),category_type:type})});await loadAll();toast("Category added");}catch(error){toast(error.message);}}
  async function deleteTransaction(id){if(!confirm("Delete this transaction? This will remove it from your active records."))return;try{await request(`/transactions/${id}`,{method:"DELETE"});await loadAll();toast("Transaction deleted");}catch(error){toast(error.message);}}
  async function sendChat(event){event.preventDefault();const input=$("#chatInput"),message=input.value.trim();if(!message||state.busy)return;appendMessage("user",message);input.value="";state.busy=true;$("#sendChat").disabled=true;const thinking=appendMessage("assistant","ANTEMA is thinkingâ€¦");
    const d=state.dashboard;const financeContext=d?`Current finance snapshot (NPR): total balance ${money(d.totals.balance_paisa)}, income this month ${money(d.totals.income_paisa)}, expenses this month ${money(d.totals.expense_paisa)}, net cash flow ${money(d.totals.net_cashflow_paisa)}. Accounts: ${state.accounts.map(a=>`${a.name} (${a.account_type}): ${money(a.balance_paisa)}`).join("; ")||"none"}. Recent transactions: ${state.transactions.slice(0,12).map(t=>`${t.transaction_date} ${t.transaction_type} ${money(t.amount_paisa)} ${t.description||""}`).join("; ")||"none"}. Do not invent missing financial data. Clearly distinguish facts from suggestions.`:"No finance data available.";
    try{const response=await fetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:`You are ANTEMA, a careful personal finance assistant. Use only the finance facts below when discussing this user's actual finances. Do not claim to access or change records. Give practical, concise guidance. ${financeContext}\n\nUser question: ${message}`})});const data=await response.json();if(!response.ok)throw new Error(data.error||"AI request failed");thinking.remove();appendMessage("assistant",data.answer||"I couldn't generate a response.");}
    catch(error){thinking.remove();appendMessage("assistant",`I couldn't reach your local AI: ${error.message}. Check that Ollama is running and try again.`);}
    finally{state.busy=false;$("#sendChat").disabled=false;}
  }
  function appendMessage(role,text){const wrap=document.createElement("div");wrap.className=role==="user"?"user-message":"assistant-message";wrap.innerHTML=role==="assistant"?`<div class="message-avatar">${icon("sparkles")}</div><div class="message-bubble"></div>`:`<div class="message-bubble"></div>`;$(".message-bubble",wrap).textContent=text;$("#chatMessages").append(wrap);$("#chatMessages").scrollTop=$("#chatMessages").scrollHeight;refreshIcons();return wrap;}

  function renderBudgets() {
    const root = $("#budgetList");
    if (!root) return;
    if (!state.budgets.length) {
      root.innerHTML = '<div class="empty-state">No budgets yet. Create your first budget to start tracking expenses.</div>';
      return;
    }
    root.innerHTML = state.budgets.map(b => {
      const spent = Number(b.spent_paisa || 0);
      const limit = Number(b.amount_paisa || 0);
      const percent = limit > 0 ? Math.min(100, spent / limit * 100) : 0;
      const remaining = limit - spent;
      return `<article class="panel" style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div><strong>${escapeHTML(b.category_name || categoryName(b.category_id))}</strong>
          <div class="muted-text">${escapeHTML(b.period)} Â· ${dateLabel(b.start_date)} â€“ ${b.end_date ? dateLabel(b.end_date) : "No end date"}</div></div>
          <div class="row-actions"><button data-budget-edit="${escapeHTML(b.id)}" title="Edit">${icon("pencil")}</button><button data-budget-delete="${escapeHTML(b.id)}" title="Delete">${icon("trash-2")}</button></div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:18px;gap:10px"><strong>${money(spent)} spent</strong><span>of ${money(limit)}</span></div>
        <div style="height:9px;background:var(--line);border-radius:20px;overflow:hidden;margin:10px 0"><div style="height:100%;width:${percent}%;background:${percent>=100?"var(--red)":"var(--green)"};border-radius:20px"></div></div>
        <small>${remaining >= 0 ? money(remaining) + " remaining" : money(Math.abs(remaining)) + " over budget"}</small>
      </article>`;
    }).join("");
    refreshIcons();
  }

  function renderGoals() {
    const root = $("#goalList");
    if (!root) return;
    if (!state.goals.length) {
      root.innerHTML = '<div class="empty-state">No savings goals yet. Create a goal and track your progress.</div>';
      return;
    }
    root.innerHTML = state.goals.map(g => {
      const target = Number(g.target_amount_paisa || 0);
      const saved = Number(g.saved_amount_paisa || 0);
      const percent = target > 0 ? Math.min(100, saved / target * 100) : 0;
      return `<article class="panel" style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div><strong>${escapeHTML(g.name)}</strong><div class="muted-text">Target date: ${dateLabel(g.target_date)} Â· ${escapeHTML(g.status)}</div></div>
          <div class="row-actions"><button data-goal-edit="${escapeHTML(g.id)}" title="Edit">${icon("pencil")}</button><button data-goal-delete="${escapeHTML(g.id)}" title="Delete">${icon("trash-2")}</button></div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:18px;gap:10px"><strong>${money(saved)} saved</strong><span>of ${money(target)}</span></div>
        <div style="height:9px;background:var(--line);border-radius:20px;overflow:hidden;margin:10px 0"><div style="height:100%;width:${percent}%;background:var(--green);border-radius:20px"></div></div>
        <small>${percent.toFixed(1)}% complete Â· ${money(Math.max(0,target-saved))} remaining</small>
        ${g.notes ? `<p class="muted-text">${escapeHTML(g.notes)}</p>` : ""}
      </article>`;
    }).join("");
    refreshIcons();
  }

  async function addBudget(existing = null) {
    const expenseCategories = state.categories.filter(c => c.category_type === "expense");
    if (!expenseCategories.length) return toast("Create an expense category first.");
    const categoryList = expenseCategories.map((c,i) => `${i+1}. ${c.name}`).join("\n");
    const selected = prompt("Choose expense category by number:\n" + categoryList,
      String(Math.max(1, expenseCategories.findIndex(c=>c.id===existing?.category_id)+1)));
    if (selected === null) return;
    const category = expenseCategories[Number(selected)-1];
    if (!category) return toast("Invalid category selection.");
    const amount = prompt("Budget amount (NPR):", existing ? String(existing.amount_paisa/100) : "");
    if (amount === null) return;
    const period = prompt("Period: weekly, monthly, or yearly", existing?.period || "monthly");
    if (period === null) return;
    const start = prompt("Start date (YYYY-MM-DD):", existing?.start_date || dateToday());
    if (start === null) return;
    const end = prompt("End date (YYYY-MM-DD), or leave blank:", existing?.end_date || "");
    if (end === null) return;
    const payload = { category_id: category.id, amount_paisa: paisa(amount), period: period.trim().toLowerCase(), start_date: start.trim(), end_date: end.trim() || null };
    try {
      await request(existing ? "/budgets/"+encodeURIComponent(existing.id) : "/budgets", {
        method: existing ? "PUT" : "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
      });
      toast(existing ? "Budget updated." : "Budget created.");
      await loadAll();
    } catch(e) { toast(e.message); }
  }

  async function addGoal(existing = null) {
    const name = prompt("Savings goal name:", existing?.name || "");
    if (name === null) return;
    const target = prompt("Target amount (NPR):", existing ? String(existing.target_amount_paisa/100) : "");
    if (target === null) return;
    const saved = prompt("Amount already saved (NPR):", existing ? String(existing.saved_amount_paisa/100) : "0");
    if (saved === null) return;
    const targetDate = prompt("Target date (YYYY-MM-DD), or leave blank:", existing?.target_date || "");
    if (targetDate === null) return;
    const notes = prompt("Notes (optional):", existing?.notes || "");
    if (notes === null) return;
    const status = prompt("Status: active, completed, paused, or cancelled", existing?.status || "active");
    if (status === null) return;
    const payload = { name: name.trim(), target_amount_paisa: paisa(target), saved_amount_paisa: paisa(saved), target_date: targetDate.trim() || null, notes, status: status.trim().toLowerCase() };
    try {
      await request(existing ? "/goals/"+encodeURIComponent(existing.id) : "/goals", {
        method: existing ? "PUT" : "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
      });
      toast(existing ? "Savings goal updated." : "Savings goal created.");
      await loadAll();
    } catch(e) { toast(e.message); }
  }

  async function deleteBudget(id) {
    if (!confirm("Delete this budget?")) return;
    try { await request("/budgets/"+encodeURIComponent(id), {method:"DELETE"}); toast("Budget deleted."); await loadAll(); }
    catch(e) { toast(e.message); }
  }

  async function deleteGoal(id) {
    if (!confirm("Delete this savings goal?")) return;
    try { await request("/goals/"+encodeURIComponent(id), {method:"DELETE"}); toast("Savings goal deleted."); await loadAll(); }
    catch(e) { toast(e.message); }
  }

  function bindEvents(){
    $$(".nav-link").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
    $$("[data-go]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.go)));
    $("#menuToggle").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
    $("#refreshButton").addEventListener("click",loadAll);
    $("#addBudget").addEventListener("click",()=>addBudget());
    $("#addGoal").addEventListener("click",()=>addGoal());
    $("#budgetList").addEventListener("click",e=>{const edit=e.target.closest("[data-budget-edit]"),del=e.target.closest("[data-budget-delete]");if(edit){const b=state.budgets.find(x=>x.id===edit.dataset.budgetEdit);if(b)addBudget(b);}if(del)deleteBudget(del.dataset.budgetDelete);});
    $("#goalList").addEventListener("click",e=>{const edit=e.target.closest("[data-goal-edit]"),del=e.target.closest("[data-goal-delete]");if(edit){const g=state.goals.find(x=>x.id===edit.dataset.goalEdit);if(g)addGoal(g);}if(del)deleteGoal(del.dataset.goalDelete);});

    ["topAddTransaction","addTransactionPage"].forEach(id=>$("#"+id).addEventListener("click",()=>{if(!state.accounts.some(a=>a.is_active!==0)){toast("Add an account before recording a transaction.");navigate("accounts");return;}openTransaction();}));
    const oldAddAccount = $("#addAccountFromDash"); if (oldAddAccount) oldAddAccount.addEventListener("click", () => navigate("accounts"));
    $("#closeModal").addEventListener("click",closeTransaction);$("#cancelModal").addEventListener("click",closeTransaction);
    $("#closeAccountModal").addEventListener("click",closeAccount);
    $("#cancelAccountModal").addEventListener("click",closeAccount);
    $("#accountInstitution").addEventListener("change", () => {
      const provider = $("#accountInstitution").value;
      if (!provider) return;
      $("#accountType").value = accountProviderType(provider);
      if (!$("#accountName").value.trim()) $("#accountName").value = provider;
    });
    // ACCOUNTS_BANKING_HUB_V1 interactions
    $("#bankCardsGrid").addEventListener("click", handleAccountHubClick);
    $("#walletsGrid").addEventListener("click", handleAccountHubClick);
    $("#bankCardsGrid").addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const card = event.target.closest("[data-account-card]");
      if (!card) return;
      event.preventDefault();
      accountHubUI.selectedId = card.dataset.accountCard;
      renderAccounts();
    });
    $("#walletsGrid").addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const card = event.target.closest("[data-account-card]");
      if (!card) return;
      event.preventDefault();
      accountHubUI.selectedId = card.dataset.accountCard;
      renderAccounts();
    });
    $$(".filter-tab").forEach(tab => tab.addEventListener("click", () => {
      accountHubUI.filter = tab.dataset.filter;
      accountHubUI.revealNumber = false;
      renderAccounts();
    }));
    $("#toggleTotalBtn").addEventListener("click", () => {
      accountHubUI.showTotal = !accountHubUI.showTotal;
      renderAccounts();
    });
    $("#openAddModalBtn").addEventListener("click", openAccountPicker);
    $("#closeAddModalBtn").addEventListener("click", closeAccountPicker);
    $("#cancelAddModalBtn").addEventListener("click", closeAccountPicker);
    $("#addModal").addEventListener("click", event => {
      if (event.target.id === "addModal") closeAccountPicker();
      const quick = event.target.closest("[data-quick-link]");
      if (!quick) return;
      const provider = quick.dataset.quickLink;
      closeAccountPicker();
      openAccount(null, { institution: provider, name: provider, account_type: accountProviderType(provider) });
    });
    $("#transactionForm").addEventListener("submit",saveTransaction);$("#accountForm").addEventListener("submit",saveAccount);
    $("#transactionType").addEventListener("change",()=>{toggleTransferFields();populateSelects();});
    $("#transactionRows").addEventListener("click",e=>{const edit=e.target.closest("[data-edit]"),del=e.target.closest("[data-delete]");if(edit){const t=state.transactions.find(x=>x.id===edit.dataset.edit);if(t)openTransaction(t);}if(del)deleteTransaction(del.dataset.delete);});
    ["transactionSearch","typeFilter","accountFilter"].forEach(id=>$("#"+id).addEventListener(id==="transactionSearch"?"input":"change",renderTransactions));
    $("#addExpenseCategory").addEventListener("click",()=>addCategory("expense"));$("#addIncomeCategory").addEventListener("click",()=>addCategory("income"));
    $("#chatForm").addEventListener("submit",sendChat);
    $$(".suggestion").forEach(b=>b.addEventListener("click",()=>{$("#chatInput").value=b.dataset.prompt;$("#chatInput").focus();}));
    $("#modalBackdrop").addEventListener("click",e=>{if(e.target.id==="modalBackdrop")closeTransaction();});
    $("#accountModalBackdrop").addEventListener("click",e=>{if(e.target.id==="accountModalBackdrop")closeAccount();});
    document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeTransaction();closeAccount();closeAccountPicker();$("#sidebar").classList.remove("open");}});
    window.addEventListener("resize",()=>{if(state.dashboard)drawChart();});
  }
  document.addEventListener("DOMContentLoaded",async()=>{bindEvents();refreshIcons();$("#transactionDate").value=dateToday();const authenticated=await window.ANTEMA_AUTH.init();console.log("[ANTEMA DEBUG] Authenticated:",authenticated);console.log("[ANTEMA DEBUG] Auth object:",window.ANTEMA_AUTH);if(authenticated){console.log("[ANTEMA DEBUG] Loading finance data...");await loadAll();console.log("[ANTEMA DEBUG] Accounts after load:",state.accounts);}else{console.error("[ANTEMA DEBUG] Finance data not loaded because authentication returned false.");}});
})();
