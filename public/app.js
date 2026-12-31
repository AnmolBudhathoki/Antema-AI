const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
let records = [];
let selectedId = null;
let activity = [];
let recognition = null;
let toastTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function iconRefresh(){ if(window.lucide?.createIcons) window.lucide.createIcons(); }
function toast(message) {
  const el=$("#toast"); el.textContent=message; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"),2600);
}
function log(message) {
  activity.unshift({message,at:new Date().toISOString()});
  activity=activity.slice(0,100); renderActivity();
}
function fmtDate(value) {
  try { return new Date(value).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}); }
  catch { return value || ""; }
}
async function api(url, options={}) {
  const response=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
async function loadRecords() {
  records=await api("/api/records");
  renderAll();
}
function renderAll() {
  $("#memoryTotal").textContent=records.length;
  $("#recordCountNav").textContent=records.length;
  renderRecent(); renderRecordList(); renderActivity(); iconRefresh();
}
function renderRecent() {
  const target=$("#recentMemories");
  const recent=records.slice(0,3);
  target.innerHTML=recent.length?recent.map(r=>`<article class="memory-card" data-open="${r.id}"><span class="tag">${escapeHtml(r.category.toUpperCase())}</span><h3>${escapeHtml(r.title)}</h3><p>${escapeHtml(r.content.slice(0,110))}${r.content.length>110?"…":""}</p><small>${escapeHtml(fmtDate(r.createdAt))}</small></article>`).join(""):`<div class="empty-state">Your vault is empty. Create your first memory to get started.</div>`;
}
function renderRecordList() {
  const q=($("#recordSearch")?.value||"").toLowerCase();
  const cat=$("#categoryFilter")?.value||"All";
  const list=records.filter(r=>(cat==="All"||r.category===cat)&&`${r.title} ${r.content} ${r.category}`.toLowerCase().includes(q));
  $("#recordList").innerHTML=list.length?list.map(r=>`<article class="record-row ${r.id===selectedId?"selected":""}" data-open="${r.id}"><div class="record-meta"><span class="tag">${escapeHtml(r.category.toUpperCase())}</span><small>${escapeHtml(fmtDate(r.createdAt))}</small></div><h3>${escapeHtml(r.title)}</h3><p>${escapeHtml(r.content.slice(0,145))}${r.content.length>145?"…":""}</p></article>`).join(""):`<div class="empty-state">No matching memories found.</div>`;
}
function openEditor(record) {
  selectedId=record.id; renderRecordList();
  $("#recordEditor").innerHTML=`<div class="panel-top"><div class="eyebrow">MEMORY DETAILS</div><button class="icon-btn" id="editorClose" title="Close"><i data-lucide="x"></i></button></div><label for="editTitle">TITLE</label><input class="editor-title" id="editTitle" maxlength="120" value="${escapeHtml(record.title)}"><label for="editCategory">CATEGORY</label><select class="field" id="editCategory">${["Personal","Ideas","Projects","Work","Reminder","Other"].map(c=>`<option ${record.category===c?"selected":""}>${c}</option>`).join("")}</select><label for="editContent">DETAILS</label><textarea class="editor-content" id="editContent">${escapeHtml(record.content)}</textarea><div class="editor-actions"><button class="btn btn-ghost" id="deleteRecord"><i data-lucide="trash-2"></i> Delete</button><button class="btn btn-primary" id="saveRecord"><i data-lucide="save"></i> Save changes</button></div><div class="field-help">Created ${escapeHtml(fmtDate(record.createdAt))}</div>`;
  $("#editorClose").onclick=()=>{selectedId=null;renderRecordList();renderEditorEmpty()};
  $("#saveRecord").onclick=async()=>{
    try {
      const updated=await api(`/api/records/${record.id}`,{method:"PUT",body:JSON.stringify({title:$("#editTitle").value,category:$("#editCategory").value,content:$("#editContent").value})});
      records=records.map(r=>r.id===updated.id?updated:r); log(`Updated memory: ${updated.title}`); renderAll(); openEditor(updated); toast("Memory updated.");
    } catch(e){toast(e.message)}
  };
  $("#deleteRecord").onclick=async()=>{
    if(!confirm(`Delete "${record.title}" permanently? This cannot be undone.`)) return;
    try { await api(`/api/records/${record.id}`,{method:"DELETE"}); records=records.filter(r=>r.id!==record.id); selectedId=null; log(`Deleted memory: ${record.title}`); renderAll(); renderEditorEmpty(); toast("Memory deleted."); }
    catch(e){toast(e.message)}
  };
  iconRefresh();
}
function renderEditorEmpty() {
  $("#recordEditor").innerHTML=`<div class="editor-empty"><div class="editor-empty-icon"><i data-lucide="notebook-pen"></i></div><h3>Your memory, your way.</h3><p>Select a record to view or edit it, or create a new memory.</p><button class="btn btn-primary" id="editorNewBtn"><i data-lucide="plus"></i> Create memory</button></div>`;
  $("#editorNewBtn").onclick=openModal; iconRefresh();
}
function openModal(record=null) {
  $("#recordForm").reset(); $("#recordId").value=record?.id||"";
  $("#modalTitle").textContent=record?"Edit memory":"New memory";
  $("#recordTitle").value=record?.title||""; $("#recordContent").value=record?.content||""; $("#recordCategory").value=record?.category||"Personal";
  $("#recordModal").hidden=false; $("#recordTitle").focus();
}
function closeModal(){ $("#recordModal").hidden=true; }
async function saveModal(event) {
  event.preventDefault();
  const id=$("#recordId").value;
  const payload={title:$("#recordTitle").value,content:$("#recordContent").value,category:$("#recordCategory").value};
  try {
    const record=id?await api(`/api/records/${id}`,{method:"PUT",body:JSON.stringify(payload)}):await api("/api/records",{method:"POST",body:JSON.stringify(payload)});
    if(id) records=records.map(r=>r.id===id?record:r); else records.unshift(record);
    closeModal(); log(`${id?"Updated":"Saved"} memory: ${record.title}`); renderAll(); openEditor(record); toast(id?"Memory updated.":"Memory saved.");
  } catch(e){toast(e.message)}
}
function renderActivity() {
  const target=$("#activityList"); if(!target) return;
  target.innerHTML=activity.length?activity.map(a=>`<div class="activity-item"><span class="activity-marker"></span><div><b>${escapeHtml(a.message)}</b><small>${escapeHtml(fmtDate(a.at))}</small></div></div>`).join(""):`<div class="empty-state">No activity recorded in this session yet.</div>`;
}
function navigate(page) {
  $$(".page").forEach(p=>p.classList.toggle("active",p.id===`page-${page}`));
  $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
  $("#crumb").textContent=page.toUpperCase();
  if(page==="records") renderRecordList();
  if(page==="activity") renderActivity();
  window.scrollTo({top:0,behavior:"smooth"});
}
function setupVoice() {
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  const start=$("#startVoice"), stop=$("#stopVoice"), btn=$("#voiceBtn");
  if(!SpeechRecognition) {
    $("#voiceHint").textContent="Speech recognition is not supported in this browser. Try Chrome.";
    start.disabled=true; start.title="Use a supported browser such as Chrome"; return;
  }
  recognition=new SpeechRecognition(); recognition.lang="en-US"; recognition.interimResults=true; recognition.continuous=false;
  recognition.onstart=()=>{ $("#voiceState").textContent="Listening to your voice..."; $("#voiceHint").textContent="Speak now. Your words will appear below."; $("#orbWrap").classList.add("is-listening"); start.disabled=true; stop.disabled=false; };
  recognition.onresult=e=>{
    let text=""; for(let i=e.resultIndex;i<e.results.length;i++) text+=e.results[i][0].transcript;
    $("#transcript").textContent=text;
    if(e.results[e.results.length-1].isFinal) {
      const finalText=text.trim();
      if(finalText) { $("#recordTitle").value=finalText.split(/[.!?]/)[0].slice(0,120)||"Voice note"; $("#recordContent").value=finalText; $("#recordCategory").value="Personal"; openModal(); }
    }
  };
  recognition.onerror=e=>{ $("#voiceState").textContent="Voice input unavailable"; $("#voiceHint").textContent=e.error==="not-allowed"?"Microphone permission was denied.":"Please try again."; };
  recognition.onend=()=>{ $("#voiceState").textContent="Listening is one tap away"; $("#voiceHint").textContent="Speak naturally. Your thoughts can become searchable memories."; $("#orbWrap").classList.remove("is-listening"); start.disabled=false; stop.disabled=true; };
  start.onclick=()=>{try{recognition.start()}catch{}};
  btn.onclick=()=>{try{recognition.start()}catch{}};
  stop.onclick=()=>recognition.stop();
}
function addChat(role,text) {
  const wrap=document.createElement("div"); wrap.className=`chat-message ${role}`;
  const avatar=role==="assistant"?`<div class="chat-avatar"><i data-lucide="aperture"></i></div>`:"";
  wrap.innerHTML=`${avatar}<div class="bubble">${role==="assistant"?"<b>ANTEMA</b>":""}<p></p></div>`;
  $("p",wrap).textContent=text; $("#chatMessages").append(wrap); $("#chatMessages").scrollTop=$("#chatMessages").scrollHeight; iconRefresh();
}
async function submitChat(event) {
  event.preventDefault(); const input=$("#chatInput"); const message=input.value.trim(); if(!message)return;
  addChat("user",message); input.value="";
  const pending=document.createElement("div"); pending.className="chat-message assistant"; pending.innerHTML='<div class="chat-avatar"><i data-lucide="aperture"></i></div><div class="bubble"><b>ANTEMA</b><p>Thinking...</p></div>'; $("#chatMessages").append(pending); iconRefresh();
  try { const result=await api("/api/ai",{method:"POST",body:JSON.stringify({message})}); pending.remove(); addChat("assistant",result.answer); }
  catch(e){pending.remove();addChat("assistant",`I couldn't complete that request: ${e.message}`)}
}
async function checkHealth() {
  try {
    const h=await api("/api/health");
    $("#serverStatus").textContent="Server connected";
    $("#aiMode").textContent=h.aiConfigured?"AI READY":"LOCAL";
    $("#aiModeFoot").textContent=h.aiConfigured?"OpenAI configured":"Add API key to enable live AI";
    $("#assistantMode").textContent=h.aiConfigured?"OPENAI MODE":"LOCAL MODE";
    $("#configStatus").textContent=h.aiConfigured?"OpenAI API key detected. Live AI requests are enabled.":"Local mode active. Add OPENAI_API_KEY to .env and restart the server.";
  } catch {
    $("#serverStatus").textContent="Server unavailable";
    $("#configStatus").textContent="Cannot reach ANTEMA server.";
  }
}
function exportRecords() {
  const blob=new Blob([JSON.stringify(records,null,2)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`antema-records-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(a.href);toast("Export created.");
}
async function importRecords(file) {
  try {
    const parsed=JSON.parse(await file.text()); if(!Array.isArray(parsed))throw new Error("The selected file must contain a JSON array.");
    let imported=0;
    for(const r of parsed) {
      if(!r.title||!r.content)continue;
      await api("/api/records",{method:"POST",body:JSON.stringify({title:r.title,content:r.content,category:r.category||"Other"})}); imported++;
    }
    await loadRecords();log(`Imported ${imported} memories`);toast(`${imported} memories imported.`);
  } catch(e){toast(e.message)}
}
function init() {
  iconRefresh();
  $$(".nav-item").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
  $$("[data-go]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.go)));
  $("#newRecordBtn").onclick=()=>openModal(); $("#editorNewBtn").onclick=openModal;
  $("#closeModal").onclick=closeModal; $("#cancelModal").onclick=closeModal;
  $("#recordModal").addEventListener("click",e=>{if(e.target.id==="recordModal")closeModal()});
  $("#recordForm").addEventListener("submit",saveModal);
  $("#recordSearch").addEventListener("input",renderRecordList); $("#categoryFilter").addEventListener("change",renderRecordList);
  $("#recordList").addEventListener("click",e=>{const card=e.target.closest("[data-open]");if(card){const r=records.find(x=>x.id===card.dataset.open);if(r)openEditor(r)}});
  $("#recentMemories").addEventListener("click",e=>{const card=e.target.closest("[data-open]");if(card){navigate("records");const r=records.find(x=>x.id===card.dataset.open);if(r)openEditor(r)}});
  $("#chatForm").addEventListener("submit",submitChat);
  $$(".suggestion").forEach(b=>b.onclick=()=>{$("#chatInput").value=b.dataset.prompt;$("#chatInput").focus()});
  $("#checkConfig").onclick=checkHealth; $("#refreshBtn").onclick=()=>{loadRecords();checkHealth();toast("Workspace refreshed.")};
  $("#exportBtn").onclick=exportRecords;
  $("#importFile").onchange=e=>{if(e.target.files[0])importRecords(e.target.files[0]);e.target.value=""};
  $("#clearActivity").onclick=()=>{activity=[];renderActivity();toast("Session activity cleared.")};
  setupVoice();
  function tick(){const d=new Date();$("#clock").textContent=d.toLocaleTimeString("en-GB",{timeZone:"Asia/Kathmandu"});$("#dateLabel").textContent=d.toLocaleDateString("en-US",{timeZone:"Asia/Kathmandu",weekday:"long",month:"long",day:"numeric",year:"numeric"});}
  tick();setInterval(tick,1000);
  loadRecords().catch(e=>toast(`Could not load records: ${e.message}`));checkHealth();
}
document.addEventListener("DOMContentLoaded",init);
