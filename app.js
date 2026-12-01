const $ = id => document.getElementById(id);
const KEY_STORE = "cutlab_gemini_key_v1";
const STYLE_STORE = "cutlab_saved_styles_v1";
let activeVnGuide = [], pausedSteps = new Set(), lastVnText = "", lastSummaryText = "", lastBlobUrl = null;

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m])); }
function getKey() { return (localStorage.getItem(KEY_STORE) || "").trim(); }
function getStyles() { try { return JSON.parse(localStorage.getItem(STYLE_STORE) || "[]"); } catch { return []; } }
function saveStyleObj(name, styleSummary, plan) {
  const list = getStyles().filter(s => s.name !== name);
  list.unshift({ id: "st_" + Date.now(), name, summary: styleSummary, settings: plan.settings, ts: Date.now() });
  localStorage.setItem(STYLE_STORE, JSON.stringify(list.slice(0, 12)));
}

function toggleDrawer() { $("keyDrawer").classList.toggle("open"); }
function switchPage(p) {
  $("pageCopy").classList.toggle("active", p === "copy");
  $("pageAuto").classList.toggle("active", p === "auto");
  $("tabCopy").classList.toggle("active", p === "copy");
  $("tabAuto").classList.toggle("active", p === "auto");
}
function updateDrop(input, boxId, labelId, fallback) {
  const f = input.files;
  if (!f || !f.length) { $(boxId).classList.remove("has-file"); $(labelId).textContent = fallback; return; }
  $(boxId).classList.add("has-file");
  $(labelId).textContent = f.length === 1 ? `${f[0].name} (${(f[0].size / 1048576).toFixed(1)} MB)` : `${f.length} videos selected`;
}

function refreshHeader() {
  const k = getKey();
  if (k) { $("keyToggleBtn").classList.add("ok"); $("keyBadgeText").textContent = `Gemini · ${k.slice(0, 4)}...${k.slice(-4)}`; }
  else { $("keyToggleBtn").classList.remove("ok"); $("keyBadgeText").textContent = "Set API Key"; }
  const styles = getStyles();
  $("savedStyleSelect").innerHTML = '<option value="">Use uploaded reference video above</option>' +
    styles.map(s => `<option value="${esc(s.id)}">Saved · ${esc(s.name)}</option>`).join("");
}

async function saveKey() {
  const k = $("geminiKey").value.trim();
  if (!k) { $("keyMsg").textContent = "Paste a Gemini API key first."; return; }
  $("keyMsg").textContent = "Testing Gemini API connection...";
  try {
    await window.CutLabEngine.testGeminiKey(k);
    localStorage.setItem(KEY_STORE, k); $("geminiKey").value = "";
    $("keyMsg").textContent = "Connected! Key saved locally in your browser.";
    refreshHeader();
  } catch (e) { $("keyMsg").textContent = "Key test failed: " + e.message; }
}
function clearKey() { localStorage.removeItem(KEY_STORE); $("keyMsg").textContent = "Key removed. Local mode active."; refreshHeader(); }

function copyText(text, label) {
  if (!text) return;
  const ok = () => { $("copyToast").textContent = `${label} copied!`; setTimeout(() => $("copyToast").textContent = "", 2400); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(ok).catch(() => fbCopy(text, ok));
  else fbCopy(text, ok);
}
function fbCopy(text, cb) {
  const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand("copy"); cb(); } catch (_) {} document.body.removeChild(ta);
}
function copyVnGuide() { copyText(lastVnText, "VN Editor Guide"); }
function copyStyleSummary() { copyText(lastSummaryText, "Edit Summary"); }
function setBusy(b) {
  $("genBtn").disabled = b; $("autoGenBtn").disabled = b;
  $("genBtn").textContent = b ? "Processing in Browser..." : "Generate Edited Video";
  $("autoGenBtn").textContent = b ? "Processing in Browser..." : "Run Auto Pro Edit";
}
function setProgress(pct, msg) { $("progBar").style.width = pct + "%"; $("progPct").textContent = pct + "%"; $("progText").textContent = msg; }

async function executeEdit(opts) {
  setBusy(true); $("progressCard").style.display = "block"; $("resultCard").style.display = "none";
  setProgress(5, "Starting browser engine..."); $("progressCard").scrollIntoView({ behavior: "smooth", block: "center" });
  try {
    const out = await window.CutLabEngine.runPipeline(opts, setProgress);
    if (opts.sampleFile) {
      saveStyleObj(opts.sampleFile.name.replace(/\.[^.]+$/, "").slice(0, 28) || "Sample Style", out.plan.story_summary, out.plan);
      refreshHeader();
    }
    showSuccess(out);
  } catch (err) { showError(err.message || String(err), window.CutLabEngine.getLogs()); }
  finally { setBusy(false); }
}

function startStyleCopyEdit() {
  const rawF = $("rawVideo").files[0], smpF = $("sampleVideo").files[0], savedId = $("savedStyleSelect").value;
  if (!rawF) return alert("Select a raw video first.");
  if (!smpF && !savedId) return alert("Upload a sample video or choose a saved style.");
  executeEdit({
    mode: "style_transfer", apiKey: getKey(), sampleFile: smpF || null,
    savedStyle: getStyles().find(s => s.id === savedId) || null, rawFiles: [rawF],
    musicFile: $("musicFile").files[0] || null, aspectRatio: $("aspectRatio").value,
    instruction: $("extraInstr").value.trim() || "Replicate the reference style cleanly onto the raw video.",
  });
}

function startAutoProEdit() {
  const files = Array.from($("autoRawVideos").files || []);
  if (!files.length) return alert("Select at least one raw video.");
  executeEdit({
    mode: "auto", apiKey: getKey(), preset: $("proPreset").value, rawFiles: files,
    musicFile: $("autoMusicFile").files[0] || null, aspectRatio: $("autoAspectRatio").value,
    instruction: $("autoInstr").value.trim() || "Create the strongest professional edit for this footage.",
  });
}

function showError(msg, logs) {
  $("resultCard").style.display = "block"; $("resHeading").textContent = "Render Failed";
  $("resStatusChip").textContent = "FAILED"; $("resStatusChip").className = "chip"; $("resStatusChip").style.color = "#fca5a5";
  $("errBanner").style.display = "block"; $("errBanner").textContent = msg;
  $("videoSection").style.display = "none"; $("vnSection").style.display = "none"; $("summarySection").style.display = "none";
  $("logBox").textContent = logs || msg; $("logDetails").open = true;
}

function showSuccess({ plan, rendered, logs }) {
  if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
  lastBlobUrl = rendered.url;
  $("resultCard").style.display = "block"; $("resHeading").textContent = "Rendered Output";
  $("resStatusChip").textContent = "COMPLETED"; $("resStatusChip").className = "chip ok"; $("resStatusChip").style.color = "";
  $("errBanner").style.display = "none"; $("logDetails").open = false; $("logBox").textContent = logs || "No logs.";
  $("videoSection").style.display = "block"; $("resVideo").src = rendered.url;
  $("downloadBtn").href = rendered.url; $("downloadBtn").download = `cutlab_edit_${Date.now()}.mp4`;
  $("qaPills").innerHTML = `<span class="chip ok">${esc(rendered.resolution)}</span><span class="chip">${esc(rendered.duration)}s</span><span class="chip">${esc(rendered.sizeMb)} MB</span><span class="chip">Graphics ${plan.mograph_overlays.length}</span><span class="chip">Captions ${plan.captions.length}</span><span class="chip">SFX ${plan.sfx_events.length}</span>`;

  activeVnGuide = plan.unsupported_operations || [];
  pausedSteps.clear(); bindLiveVnHud();
  $("vnSection").style.display = "block";
  if (activeVnGuide.length) {
    $("vnGuideList").innerHTML = activeVnGuide.map((g, i) => `
      <div class="vn-card">
        <div class="vn-top"><span class="vn-title">${i + 1}. ${esc(g.task_name)}</span><button class="ts-chip" onclick="seekTo(${Number(g.timeline_position_sec || 0)})">${Number(g.timeline_position_sec || 0).toFixed(1)}s</button></div>
        <div class="vn-menu">${esc(g.vn_menu_path || "VN Video Editor")}</div>
        <ol class="vn-steps">${(g.step_by_step_instructions || []).map(s => `<li>${esc(s)}</li>`).join("")}</ol>
        <div class="vn-fb">Rendered fallback: ${esc(g.fallback_applied_in_render || "Base edit complete")}</div>
      </div>`).join("");
    lastVnText = "VN VIDEO EDITOR HANDOFF:\n\n" + activeVnGuide.map((g, i) =>
      `${i + 1}. [${Number(g.timeline_position_sec || 0).toFixed(1)}s] ${g.task_name}\nMenu: ${g.vn_menu_path || "VN"}\n` +
      (g.step_by_step_instructions || []).map(s => `  - ${s}`).join("\n")
    ).join("\n\n");
  } else {
    $("vnGuideList").innerHTML = '<div class="chip ok">All edits completed in browser. No manual VN steps required.</div>';
    lastVnText = "No manual VN steps required.";
  }
  $("summarySection").style.display = "block";
  $("styleSummaryTitle").textContent = plan.chosen_pro_style || "Edit Breakdown";
  $("styleSummaryText").textContent = plan.story_summary || "";
  lastSummaryText = `${plan.chosen_pro_style}\n${plan.story_summary}`;
  $("resultCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

function seekTo(sec) { const v = $("resVideo"); v.currentTime = sec; v.play().catch(() => {}); v.scrollIntoView({ behavior: "smooth", block: "center" }); }
function continueAfterHud() { $("vnHud").classList.remove("show"); $("resVideo").play().catch(() => {}); }

function bindLiveVnHud() {
  const v = $("resVideo");
  if (v._hudBound) return;
  v._hudBound = true;
  v.addEventListener("seeking", () => pausedSteps.clear());
  v.addEventListener("timeupdate", () => {
    if (!$("liveHudOn").checked || !activeVnGuide.length) { $("vnHud").classList.remove("show"); return; }
    const t = v.currentTime;
    const idx = activeVnGuide.findIndex(g => { const ts = Number(g.timeline_position_sec || 0); return t >= Math.max(0, ts - 0.15) && t <= ts + 3.2; });
    if (idx === -1) { $("vnHud").classList.remove("show"); return; }
    const g = activeVnGuide[idx];
    $("hudTag").textContent = `VN STEP ${idx + 1} / ${activeVnGuide.length}`;
    $("hudTime").textContent = `${Number(g.timeline_position_sec || 0).toFixed(1)}s`;
    $("hudTitle").textContent = g.task_name || "VN Polish";
    $("hudMenu").textContent = g.vn_menu_path || "VN Video Editor";
    $("hudStep").textContent = (g.step_by_step_instructions || []).join(" → ");
    $("vnHud").classList.add("show");
    if ($("autoPauseHud").checked && !pausedSteps.has(idx) && !v.paused) { pausedSteps.add(idx); v.pause(); }
  });
}

refreshHeader();
