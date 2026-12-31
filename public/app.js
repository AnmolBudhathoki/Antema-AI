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
function setVoiceStatus(state, hint) {
  const stateEl=$("#voiceState"), hintEl=$("#voiceHint");
  if(stateEl) stateEl.textContent=state;
  if(hintEl) hintEl.textContent=hint;
}
function speakAnswer(text) {
  if(!("speechSynthesis" in window)) {
    setVoiceStatus("Response ready", "Your browser does not support spoken responses. Read the answer in the AI workspace.");
    return;
  }
  window.speechSynthesis.cancel();
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang="en-US";
  utterance.rate=1;
  utterance.pitch=1;
  utterance.onstart=()=>setVoiceStatus("ANTEMA is speaking...", "You can stop the spoken response using the Stop button.");
  utterance.onend=()=>setVoiceStatus("Ready for your next question", "Tap Start speaking and talk naturally.");
  utterance.onerror=()=>setVoiceStatus("Response ready", "The answer is available in the AI workspace, but speech playback failed.");
  window.speechSynthesis.speak(utterance);
}
async function sendAssistantMessage(message, options={}) {
  const clean=String(message||"").trim();
  if(!clean) return;
  addChat("user",clean);
  const pending=document.createElement("div");
  pending.className="chat-message assistant";
  pending.innerHTML='<div class="chat-avatar"><i data-lucide="aperture"></i></div><div class="bubble"><b>ANTEMA</b><p>Thinking...</p></div>';
  $("#chatMessages").append(pending);
  $("#chatMessages").scrollTop=$("#chatMessages").scrollHeight;
  iconRefresh();
  try {
    const result=await api("/api/ai",{method:"POST",body:JSON.stringify({message:clean})});
    pending.remove();
    addChat("assistant",result.answer||"I couldn't produce a response. Please try again.");
    if(options.speak) speakAnswer(result.answer||"I couldn't produce a response. Please try again.");
    else setVoiceStatus("Ready for your next question","Your answer is available in the Intelligence workspace.");
  } catch(e) {
    pending.remove();
    const errorText=`I couldn't complete that request: ${e.message}`;
    addChat("assistant",errorText);
    setVoiceStatus("AI response unavailable",e.message);
    toast(e.message);
  }
}
function setupVoice() {
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  const start=$("#startVoice"), stop=$("#stopVoice"), btn=$("#voiceBtn");
  const secure=window.isSecureContext || location.hostname==="localhost";
  let listening=false;
  if(!secure) {
    setVoiceStatus("Secure connection required","Microphone access requires HTTPS. Open the Vercel HTTPS address.");
    start.disabled=true; btn.disabled=true; return;
  }
  if(!SpeechRecognition) {
    setVoiceStatus("Speech recognition unavailable","This browser does not expose SpeechRecognition. In Brave, enable On-device speech recognition in Settings, update Brave, then reload.");
    $("#transcript").textContent="Try Chrome, or enable Brave's On-device speech recognition feature.";
    start.disabled=true; btn.disabled=true;
    return;
  }
  recognition=new SpeechRecognition();
  recognition.lang="en-US";
  recognition.interimResults=true;
  recognition.continuous=false;
  recognition.maxAlternatives=1;
  recognition.onstart=()=>{
    listening=true;
    setVoiceStatus("Listening to your voice...","Speak now. ANTEMA will process your request and reply aloud.");
    $("#orbWrap").classList.add("is-listening");
    $("#transcript").textContent="Listening...";
    start.disabled=true; stop.disabled=false; btn.disabled=true;
  };
  recognition.onresult=async e=>{
    let interim="", finalText="";
    for(let i=e.resultIndex;i<e.results.length;i++) {
      const transcript=e.results[i][0]?.transcript||"";
      if(e.results[i].isFinal) finalText+=transcript;
      else interim+=transcript;
    }
    $("#transcript").textContent=(finalText||interim||"Listening...").trim();
    if(finalText.trim()) {
      const command=finalText.trim();
      setVoiceStatus("Processing your request...","ANTEMA is thinking about your question.");
      await sendAssistantMessage(command,{speak:true});
    }
  };
  recognition.onerror=e=>{
    const messages={
      "not-allowed":"Microphone permission was blocked. Allow microphone access in your browser's site settings.",
      "service-not-allowed":"Speech recognition service is blocked. Check Brave privacy settings or try Chrome.",
      "no-speech":"No speech was detected. Check your microphone and try again.",
      "audio-capture":"No microphone was found. Check your device input settings.",
      "network":"Speech recognition network request failed. Check your connection or Brave's on-device speech settings.",
      "aborted":"Voice recognition was stopped."
    };
    setVoiceStatus("Voice input unavailable",messages[e.error]||`Speech recognition error: ${e.error||"unknown"}. Try again.`);
    $("#transcript").textContent=messages[e.error]||`Voice error: ${e.error||"unknown"}`;
  };
  recognition.onend=()=>{
    listening=false;
    $("#orbWrap").classList.remove("is-listening");
    start.disabled=false; stop.disabled=true; btn.disabled=false;
    if(!window.speechSynthesis?.speaking) {
      const current=$("#voiceState").textContent;
      if(current==="Listening to your voice...") setVoiceStatus("Listening is one tap away","Tap Start speaking and ask ANTEMA a question.");
    }
  };
  const begin=()=>{
    if(listening) return;
    try {
      window.speechSynthesis?.cancel();
      recognition.start();
    } catch(error) {
      setVoiceStatus("Could not start microphone",error.message||"The microphone may already be active. Wait a moment and try again.");
      toast(error.message||"Could not start voice recognition.");
    }
  };
  start.onclick=begin;
  btn.onclick=begin;
  stop.onclick=()=>{
    try { if(listening) recognition.stop(); } catch(error) { setVoiceStatus("Could not stop microphone",error.message||"Please try again."); }
    if("speechSynthesis" in window) window.speechSynthesis.cancel();
  };
}
function addChat(role,text) {
  const wrap=document.createElement("div"); wrap.className=`chat-message ${role}`;
  const avatar=role==="assistant"?`<div class="chat-avatar"><i data-lucide="aperture"></i></div>`:"";
  wrap.innerHTML=`${avatar}<div class="bubble">${role==="assistant"?"<b>ANTEMA</b>":""}<p></p></div>`;
  $("p",wrap).textContent=text; $("#chatMessages").append(wrap); $("#chatMessages").scrollTop=$("#chatMessages").scrollHeight; iconRefresh();
}
async function submitChat(event) {
  event.preventDefault();
  const input=$("#chatInput");
  const message=input.value.trim();
  if(!message) return;
  input.value="";
  await sendAssistantMessage(message);
}
async function checkHealth() {
  try {
    const h=await api("/api/health");
    $("#serverStatus").textContent="Server connected";
    $("#aiMode").textContent=h.aiConfigured?"AI READY":"AI SETUP";
    $("#aiModeFoot").textContent=h.aiConfigured?"OpenAI connected":"Add OPENAI_API_KEY in Vercel settings";
    $("#assistantMode").textContent=h.aiConfigured?"OPENAI MODE":"AI NOT CONFIGURED";
    $("#configStatus").textContent=h.aiConfigured?"OpenAI API key detected. Live AI responses are enabled.":"Add OPENAI_API_KEY under Vercel → Project Settings → Environment Variables, then redeploy.";
  } catch {
    $("#serverStatus").textContent="API unavailable";
    $("#aiMode").textContent="OFFLINE";
    $("#aiModeFoot").textContent="Vercel API endpoint not found";
    $("#assistantMode").textContent="API UNAVAILABLE";
    $("#configStatus").textContent="The Vercel API endpoints are not deployed. Check that the project Root Directory is blank and Output Directory is public.";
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
