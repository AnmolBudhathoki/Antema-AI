(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { dashboard: null, accounts: [], categories: [], transactions: [], budgets: [], goals: [], page: "dashboard", busy: false };
  const API = "/api/finance";
  const money = paisa => new Intl.NumberFormat("en-NP", { style: "currency", currency: "NPR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((Number(paisa) || 0) / 100);
  const paisa = value => Math.round(Number(value) * 100);
  const dateToday = () => new Date().toLocaleDateString("en-CA");
  const dateLabel = value => value ? new Date(value + "T00:00:00").toLocaleDateString("en-NP", { day: "2-digit", month: "short", year: "numeric" }) : "—";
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
  function signedAmount(t) { return `${t.transaction_type==="income"?"+":t.transaction_type==="expense"?"−":""}${money(t.amount_paisa)}`; }
  function transactionAccount(t) { return t.transaction_type==="transfer" ? `${t.from_account_name || accountName(t.from_account_id)} → ${t.to_account_name || accountName(t.to_account_id)}` : (t.account_name || accountName(t.account_id)); }
  function renderTransactionRow(t, withActions=false) {
    const label = t.description || typeLabel(t.transaction_type);
    const sub = t.transaction_type==="transfer" ? "Account transfer" : (t.category_name || categoryName(t.category_id));
    return `<tr><td><div class="transaction-cell"><span class="transaction-icon">${icon(t.transaction_type==="income"?"arrow-down-left":t.transaction_type==="expense"?"arrow-up-right":"arrow-left-right")}</span><span><strong>${escapeHTML(label)}</strong><small>${escapeHTML(sub)}</small></span></div></td><td>${escapeHTML(transactionAccount(t))}</td>${withActions?`<td>${escapeHTML(t.category_name || categoryName(t.category_id) || "—")}</td>`:""}<td class="date-cell">${dateLabel(t.transaction_date)}</td><td><span class="type-badge ${t.transaction_type}">${typeLabel(t.transaction_type)}</span></td><td class="align-right ${amountClass(t.transaction_type)}">${signedAmount(t)}</td>${withActions?`<td><div class="row-actions"><button data-edit="${t.id}" title="Edit">${icon("pencil")}</button><button data-delete="${t.id}" title="Delete">${icon("trash-2")}</button></div></td>`:""}</tr>`;
  }
  async function loadAll() {
    try {
      const [dashboard, accounts, categories, transactions, budgets, goals] = await Promise.all([
        request("/dashboard"), request("/accounts"), request("/categories"), request("/transactions?limit=500"), request("/budgets"), request("/goals")
      ]);
      state.dashboard=dashboard; state.accounts=accounts; state.categories=categories; state.transactions=transactions; state.budgets=budgets; state.goals=goals;
      renderAll();
    } catch (error) { toast(error.message); console.error(error); }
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
    $("#periodLabel").textContent=d.period.default_period?"This month":`${d.period.from} – ${d.period.to}`;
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
    if (["eSewa", "Khalti"].includes(provider)) return "wallet";
    if (provider === "Cash") return "cash";
    if (["NIC ASIA Bank", "Global IME Bank", "Nepal Bank Limited", "Other Bank"].includes(provider)) return "bank";
    return "other";
  }

  function accountMark(provider) {
    const marks = {
      "eSewa": "eS", "Khalti": "K", "NIC ASIA Bank": "NIC",
      "Global IME Bank": "G", "Nepal Bank Limited": "NBL",
      "Cash": "Rs", "Other Bank": "BK"
    };
    return marks[provider] || "ANT";
  }

  // DIRECT_PROVIDER_CARDS_V1

  function providerLogoHTML(provider) {
    const fallback = '<span class="provider-logo-fallback" style="background:' + provider.color + '">' + provider.mark + '</span>';
    if (!provider.logo) return fallback;
    return '<img src="' + provider.logo + '" alt="' + escapeHTML(provider.name) + ' logo" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\'">' + fallback.replace('style="background:', 'style="display:none;background:');
  }

  const accountProviders = [
    {name:"eSewa", type:"wallet", mark:"eS", color:"#42a83e", logo:"/images/providers/esewa.svg"},
    {name:"Khalti", type:"wallet", mark:"K", color:"#6941b8", logo:"/images/providers/khalti.ico"},
    {name:"NIC ASIA Bank", type:"bank", mark:"NIC", color:"#d52b36", logo:"/images/providers/nic-asia.png"},
    {name:"Global IME Bank", type:"bank", mark:"G", color:"#2477bd", logo:"/images/providers/global-ime.ico"},
    {name:"Nepal Bank Limited", type:"bank", mark:"NBL", color:"#25845b", logo:""},
    {name:"Cash", type:"cash", mark:"Rs", color:"#b58a36"}
  ];

  function renderAccounts() {
    const active = state.accounts.filter(a => a.deleted_at == null && a.is_active !== false);
    const providerGrid = $("#providerGrid");

    if (providerGrid) {
      providerGrid.innerHTML = accountProviders.map(p => {
        const count = active.filter(a => a.institution === p.name).length;
        return `<article class="provider-card">
          <div class="provider-card-top">
            <span class="provider-logo" style="--provider-color:${p.color}">${providerLogoHTML(p)}</span>
            <span class="provider-category">${p.type === "wallet" ? "DIGITAL WALLET" : p.type === "cash" ? "CASH" : "BANK ACCOUNT"}</span>
          </div>
          <h3>${escapeHTML(p.name)}</h3>
          <p>${count ? count + " account(s) added" : "Ready to connect"}</p>
          <button type="button" class="provider-add-button" ${count ? `data-provider-view="${escapeHTML(p.name)}"` : `data-provider-add="${escapeHTML(p.name)}"`}>${count ? "View balance" : `<span>+</span> Add ${escapeHTML(p.name)}`}</button>
        </article>`;
      }).join("");
    }

    $("#accountGrid").innerHTML = active.length ? active.map(a => {
      const provider = a.institution || a.name;
      const number = a.account_number ? "•••• " + a.account_number.slice(-4) : "No account number added";
      return `<article class="account-card" data-account-card="${escapeHTML(a.id)}">
        <div class="account-card-top">
          <span class="account-symbol">${icon(accountIcon(a.account_type))}</span>
          <span class="account-type">${escapeHTML(a.account_type)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:12px;margin:12px 0">
          <span class="account-provider-mark">${escapeHTML(accountMark(provider))}</span>
          <div><h3 style="margin:0">${escapeHTML(provider)}</h3><small style="color:var(--muted)">${escapeHTML(a.name)}</small></div>
        </div>
        <div class="balance">${money(a.balance_paisa)}</div>
        <div class="opening">${escapeHTML(number)}</div>
        <div class="opening">Opening balance · ${money(a.opening_balance_paisa)}</div>
        <div style="display:flex;gap:8px;margin-top:16px">
          <button type="button" class="small-outline" data-account-edit="${escapeHTML(a.id)}">Edit</button>
          <button type="button" class="small-outline" data-account-delete="${escapeHTML(a.id)}">Archive</button>
        </div>
      </article>`;
    }).join("") : `<div class="empty-state">No accounts added yet. Choose a provider above to add your first account.</div>`;
  }

  async function addProviderAccount(providerName) {
    const provider = accountProviders.find(p => p.name === providerName);
    if (!provider) return;

    const button = document.querySelector('[data-provider-add="' + providerName + '"]');
    if (button) button.disabled = true;

    try {
      await request("/accounts", {
        method: "POST",
        body: JSON.stringify({
          name: provider.name,
          institution: provider.name,
          account_type: provider.type,
          account_number: "",
          opening_balance_paisa: 0
        })
      });
      await loadAll();
      toast(provider.name + " account added.");
    } catch (error) {
      toast(error.message || "Could not add account.");
      if (button) button.disabled = false;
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
  async function sendChat(event){event.preventDefault();const input=$("#chatInput"),message=input.value.trim();if(!message||state.busy)return;appendMessage("user",message);input.value="";state.busy=true;$("#sendChat").disabled=true;const thinking=appendMessage("assistant","ANTEMA is thinking…");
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
          <div class="muted-text">${escapeHTML(b.period)} · ${dateLabel(b.start_date)} – ${b.end_date ? dateLabel(b.end_date) : "No end date"}</div></div>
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
          <div><strong>${escapeHTML(g.name)}</strong><div class="muted-text">Target date: ${dateLabel(g.target_date)} · ${escapeHTML(g.status)}</div></div>
          <div class="row-actions"><button data-goal-edit="${escapeHTML(g.id)}" title="Edit">${icon("pencil")}</button><button data-goal-delete="${escapeHTML(g.id)}" title="Delete">${icon("trash-2")}</button></div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:18px;gap:10px"><strong>${money(saved)} saved</strong><span>of ${money(target)}</span></div>
        <div style="height:9px;background:var(--line);border-radius:20px;overflow:hidden;margin:10px 0"><div style="height:100%;width:${percent}%;background:var(--green);border-radius:20px"></div></div>
        <small>${percent.toFixed(1)}% complete · ${money(Math.max(0,target-saved))} remaining</small>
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
    // PROVIDER_LOGOS_BALANCE_V2
    $("#providerGrid").addEventListener("click", event => {
      const add = event.target.closest("[data-provider-add]");
      const view = event.target.closest("[data-provider-view]");
      if (add) addProviderAccount(add.dataset.providerAdd);
      if (view) {
        const account = state.accounts.find(a => a.institution === view.dataset.providerView && a.deleted_at == null && a.is_active !== false);
        const card = account && document.querySelector('[data-account-card="' + account.id + '"]');
        if (card) {
          card.scrollIntoView({behavior:"smooth",block:"center"});
          card.classList.add("account-card-highlight");
          setTimeout(() => card.classList.remove("account-card-highlight"), 1800);
        }
      }
    });
    $("#accountGrid").addEventListener("click", event => {
      const edit = event.target.closest("[data-account-edit]");
      const del = event.target.closest("[data-account-delete]");
      if (edit) {
        const account = state.accounts.find(a => a.id === edit.dataset.accountEdit);
        if (account) openAccount(account);
      }
      if (del) archiveAccount(del.dataset.accountDelete);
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
    document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeTransaction();closeAccount();$("#sidebar").classList.remove("open");}});
    window.addEventListener("resize",()=>{if(state.dashboard)drawChart();});
  }
  document.addEventListener("DOMContentLoaded",async()=>{bindEvents();refreshIcons();$("#transactionDate").value=dateToday();const authenticated=await window.ANTEMA_AUTH.init();if(authenticated)loadAll();});
})();