window.CutLabEngine = (() => {
  let ffmpeg = null;
  let logBuffer = [];

  const LOOKS = {
    teal_orange: "colorbalance=rs=-0.06:bs=0.10:rh=0.10:bh=-0.07,eq=contrast=1.10:saturation=1.16",
    moody_dark: "colorbalance=rs=0.04:gs=-0.03:bs=0.02,eq=brightness=-0.04:contrast=1.16:saturation=1.10",
    warm_film: "colorbalance=rs=0.06:gs=0.02:bs=-0.06:rh=0.08:bh=-0.08,eq=contrast=1.08:saturation=1.06",
    clean_pro: "eq=brightness=0.01:contrast=1.08:saturation=1.08",
  };

  const THEMES = {
    crimson: { bg: "#120406", card: "rgba(34,9,14,0.92)", glow: "#dc2626", accent: "#f87171", text: "#ffffff" },
    amber:   { bg: "#140c03", card: "rgba(40,24,8,0.92)", glow: "#f59e0b", accent: "#fde047", text: "#ffffff" },
    cyan:    { bg: "#040d14", card: "rgba(10,28,40,0.92)", glow: "#06b6d4", accent: "#67e8f9", text: "#ffffff" },
    emerald: { bg: "#04110b", card: "rgba(10,34,24,0.92)", glow: "#10b981", accent: "#6ee7b7", text: "#ffffff" },
  };

  const SUPPORTED_XFADES = new Set([
    "fade", "fadeblack", "fadewhite", "wipeleft", "wiperight",
    "slideleft", "slideright", "smoothleft", "smoothright", "dissolve", "zoomin",
  ]);
  const TR_ALIAS = { flash_white: "fadewhite", film_burn: "fadewhite", flash: "fadewhite", cut: null, none: null };
  const SUPPORTED_SFX = new Set(["pop", "whoosh", "boom", "hit", "click", "riser"]);

  const PRO_PRESETS = {
    auto_best: { title: "Auto Best Pro AI", lut: "teal_orange", avg: 2.8, tr: ["fadewhite", "smoothleft"], vig: true, zoom: true, desc: "Watch full footage and pick the best pro cuts, pacing, look, captions, and VN handoff." },
    viral_dark_neon: { title: "Viral Dark-Neon Reels", lut: "moody_dark", avg: 2.3, tr: ["fadewhite", "zoomin"], vig: true, zoom: true, desc: "Fast hook, punch zooms, moody_dark grade, selective dark-neon cards/charts when spoken words justify them, word captions & SFX." },
    talking_head_pro: { title: "Pro Talking Head", lut: "clean_pro", avg: 3.0, tr: ["fade", "smoothleft"], vig: false, zoom: true, desc: "Cut dead silences & stutters, alternate punch-in zooms, clean_pro grade, crisp voice & accurate captions." },
    cinematic_story: { title: "Cinematic Story", lut: "warm_film", avg: 4.0, tr: ["fade", "dissolve"], vig: true, zoom: false, desc: "warm_film look, vignette, deliberate pacing, clean lower-third & deep boom/riser SFX." },
    high_energy_montage: { title: "High-Energy Montage", lut: "teal_orange", avg: 1.8, tr: ["fadewhite", "wipeleft", "zoomin"], vig: true, zoom: true, desc: "Fast energetic cuts, teal_orange pop, flashes/wipes & boom/whoosh/hit SFX." },
    minimal_clean: { title: "Minimal Clean", lut: "clean_pro", avg: 3.6, tr: ["fade", "dissolve"], vig: false, zoom: false, desc: "Balanced natural grade, smooth cuts, clean typography & zero clutter." },
  };

  const DIRECTOR_PROMPT = `You are a World-Class Pro Video Editor (Premiere Pro / VN Director).
You are DIRECTLY WATCHING AND HEARING the uploaded video(s). Do NOT invent fake filler titles like "WATCH THIS" or "KEY IMPACT".
Allowed transition_in: fade, fadeblack, fadewhite, wipeleft, wiperight, slideleft, slideright, smoothleft, smoothright, dissolve, zoomin, or null.
Allowed effects (objects {"op":"...","params":{}}): lut3d (teal_orange|moody_dark|warm_film|clean_pro), punch_zoom (factor 1.14), vignette (angle 0.40), sharpen, color_eq.
Allowed mograph_overlays: floating_callout, lower_third, glow_title_box, bar_chart_card, icon_cards_grid (themes: crimson|amber|cyan|emerald). Only add graphics when spoken words/stats justify them (max 4).
Allowed sfx_events: pop, whoosh, boom, hit, click, riser (volume_db -7 to -4).
Allowed captions: up to 10 punchy 2-4 word captions synced to FINAL edited timeline. If raw video has bottom captions, set caption_vpos to 0.16.
VN HANDOFF: For effects FFmpeg cannot do (subject cutout, speed curve, 3D tracking), NEVER fake it. Put clear beginner steps inside unsupported_operations with timeline_position_sec, vn_menu_path, and step_by_step_instructions.
Return ONLY valid JSON:
{"chosen_pro_style":"Style","story_summary":"2 sentences","caption_vpos":0.78,"settings":{"aspect_ratio":"9:16","fps":24},"video_track":[{"clip_id":"c1","media_asset_id":"raw_0","source_in_sec":0,"source_out_sec":4,"speed":1,"transition_in":null,"transition_duration_sec":0,"effects":[{"op":"lut3d","params":{"name":"clean_pro"}}]}],"mograph_overlays":[],"sfx_events":[],"captions":[],"unsupported_operations":[]}`;

  async function ensureLoaded(onStatus) {
    if (ffmpeg) return ffmpeg;
    onStatus(8, "Loading browser FFmpeg engine (~31 MB first time, cached afterwards)...");
    const { FFmpeg } = window.FFmpegWASM;
    const { toBlobURL } = window.FFmpegUtil;
    const ff = new FFmpeg();
    ff.on("log", ({ message }) => {
      if (message) {
        logBuffer.push(message);
        if (logBuffer.length > 160) logBuffer.shift();
      }
    });
    const coreUrl = new URL("./vendor/ffmpeg-core.js", window.location.href).href;
    const wasmUrl = new URL("./vendor/ffmpeg-core.wasm", window.location.href).href;
    const workerUrl = new URL("./vendor/814.ffmpeg.js", window.location.href).href;
    try {
      await ff.load({
        classWorkerURL: workerUrl,
        coreURL: coreUrl,
        wasmURL: wasmUrl,
      });
    } catch (_) {
      const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd";
      await ff.load({
        classWorkerURL: workerUrl,
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
      });
    }
    ffmpeg = ff;
    return ff;
  }

  function getLogs() { return logBuffer.slice(-45).join("\n"); }
  async function safeDelete(name) { try { await ffmpeg.deleteFile(name); } catch (_) {} }
  async function writeFileToFS(file, vname) {
    await ffmpeg.writeFile(vname, new Uint8Array(await file.arrayBuffer()));
    return vname;
  }

  async function probeMedia(vname) {
    const startIdx = logBuffer.length;
    try { await ffmpeg.exec(["-hide_banner", "-i", vname]); } catch (_) {}
    const txt = logBuffer.slice(startIdx).join("\n");
    let duration = 5.0, width = 720, height = 1280;
    const dm = txt.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
    if (dm) duration = (+dm[1]) * 3600 + (+dm[2]) * 60 + parseFloat(dm[3]);
    const vm = txt.match(/Video:.*?(\d{2,5})x(\d{2,5})/);
    if (vm) { width = parseInt(vm[1], 10); height = parseInt(vm[2], 10); }
    const hasAudio = /Stream #0:\d+.*Audio:/.test(txt);
    const ratio = width / Math.max(1, height);
    const aspect = ratio < 0.75 ? "9:16" : (ratio < 0.9 ? "4:5" : (ratio < 1.15 ? "1:1" : "16:9"));
    return { duration: +duration.toFixed(2), width, height, hasAudio, aspect };
  }

  async function detectSilences(vname) {
    const startIdx = logBuffer.length;
    try { await ffmpeg.exec(["-hide_banner", "-i", vname, "-af", "silencedetect=noise=-34dB:d=0.55", "-vn", "-f", "null", "-"]); } catch (_) {}
    const txt = logBuffer.slice(startIdx).join("\n");
    const starts = [...txt.matchAll(/silence_start:\s*([0-9.]+)/g)].map(m => parseFloat(m[1]));
    const ends = [...txt.matchAll(/silence_end:\s*([0-9.]+)/g)].map(m => parseFloat(m[1]));
    return starts.slice(0, 15).map((s, i) => ({ start: +s.toFixed(2), end: ends[i] ? +ends[i].toFixed(2) : null }));
  }

  async function bytesToBase64(uint8) {
    const blob = new Blob([uint8], { type: "video/mp4" });
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  async function makeAiProxyBase64(vname, outName) {
    await ffmpeg.exec([
      "-y", "-hide_banner", "-i", vname,
      "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", "scale='min(320,iw)':-2,fps=2",
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "36", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-ac", "1", "-ar", "16000", "-b:a", "32k",
      "-t", "90", outName,
    ]);
    const data = await ffmpeg.readFile(outName);
    await safeDelete(outName);
    return await bytesToBase64(data);
  }

  function parseAiJson(raw) {
    let c = String(raw || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    let obj;
    try { obj = JSON.parse(c); } catch (_) {
      const m = c.match(/(\{[\s\S]*\})/);
      if (!m) throw new Error("Gemini returned non-JSON output.");
      obj = JSON.parse(m[1]);
    }
    if (typeof obj === "string") obj = JSON.parse(obj);
    if (!obj || typeof obj !== "object") throw new Error("Invalid AI plan object.");
    return obj;
  }

  async function callGeminiWithVideos(apiKey, systemPrompt, userPrompt, videoParts) {
    const parts = [];
    for (const vp of videoParts) {
      parts.push({ text: `[${vp.label}]` });
      parts.push({ inline_data: { mime_type: "video/mp4", data: vp.b64 } });
    }
    parts.push({ text: userPrompt });
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
      }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d?.error?.message || `Gemini API error (${r.status})`);
    const txt = (d?.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
    return parseAiJson(txt);
  }

  async function testGeminiKey(apiKey) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: 'Return {"status":"ok"}' }] }], generationConfig: { responseMimeType: "application/json" } }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d?.error?.message || `HTTP ${r.status}`);
    return true;
  }

  function synthSfxWav(kind) {
    const sr = 48000;
    const durMap = { pop: 0.11, click: 0.045, whoosh: 0.40, hit: 0.34, boom: 0.60, riser: 1.0 };
    const dur = durMap[kind] || 0.15;
    const n = Math.floor(sr * dur);
    const mono = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let v = 0;
      if (kind === "boom") {
        phase += (2 * Math.PI * (38 + 95 * Math.exp(-t * 14))) / sr;
        v = Math.sin(phase) * Math.exp(-t * 4.5) * 0.9;
      } else if (kind === "pop") {
        phase += (2 * Math.PI * (280 + 520 * (t / dur))) / sr;
        v = Math.sin(phase) * Math.pow(Math.sin(Math.PI * t / dur), 1.3) * 0.85;
      } else if (kind === "click") {
        v = (Math.sin(2 * Math.PI * 1650 * t) + 0.5 * Math.sin(2 * Math.PI * 3300 * t)) * Math.exp(-t * 95) * 0.8;
      } else if (kind === "hit") {
        v = (Math.sin(2 * Math.PI * 75 * t) * Math.exp(-t * 10) + (Math.random() * 2 - 1) * 0.5 * Math.exp(-t * 32)) * 0.85;
      } else if (kind === "whoosh") {
        v = (Math.random() * 2 - 1) * Math.pow(Math.sin(Math.PI * t / dur), 1.8) * 0.55;
      } else if (kind === "riser") {
        phase += (2 * Math.PI * (180 + 680 * Math.pow(t / dur, 2))) / sr;
        v = (0.5 * Math.sin(phase) + 0.35 * (Math.random() * 2 - 1)) * Math.pow(t / dur, 2) * 0.65;
      }
      mono[i] = Math.max(-0.95, Math.min(0.95, v));
    }
    const buf = new ArrayBuffer(44 + n * 4);
    const dv = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, "RIFF"); dv.setUint32(4, 36 + n * 4, true); ws(8, "WAVE"); ws(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
    ws(36, "data"); dv.setUint32(40, n * 4, true);
    for (let i = 0, off = 44; i < n; i++, off += 4) {
      const s = (mono[i] * 32767) | 0;
      dv.setInt16(off, s, true); dv.setInt16(off + 2, s, true);
    }
    return new Uint8Array(buf);
  }

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function wrapLines(ctx, text, maxW) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = []; let cur = "";
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(cand).width <= maxW || !cur) cur = cand;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }

  async function canvasToPngBytes(canvas) {
    const blob = await new Promise(res => canvas.toBlob(res, "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function renderGraphicPng(spec, w, h) {
    if (document.fonts) await document.fonts.ready;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const tpl = spec.template || "floating_callout";
    const th = THEMES[spec.theme] || THEMES.crimson;
    const title = String(spec.title || "").toUpperCase();
    const sub = String(spec.subtitle || "");

    if (["glow_title_box", "bar_chart_card", "icon_cards_grid"].includes(tpl)) {
      ctx.fillStyle = th.bg; ctx.fillRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.05, w / 2, h / 2, w * 0.65);
      grad.addColorStop(0, th.glow + "55"); grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = th.accent + "18"; ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y < h; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    }

    const drawCard = (x, y, cw, ch, rad = 20) => {
      ctx.save(); ctx.shadowColor = th.glow; ctx.shadowBlur = 24;
      rrect(ctx, x, y, cw, ch, rad); ctx.fillStyle = th.card; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = th.accent; ctx.stroke(); ctx.restore();
    };

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if (tpl === "floating_callout") {
      const bw = Math.floor(w * 0.84), bh = Math.floor(h * 0.11);
      const x = Math.floor((w - bw) / 2), y = Math.floor(h * 0.08);
      drawCard(x, y, bw, bh, 16);
      ctx.font = `800 ${Math.max(22, Math.floor(w * 0.045))}px Montserrat, sans-serif`;
      ctx.fillStyle = th.text;
      const lines = wrapLines(ctx, title || sub, bw - 32).slice(0, 2);
      lines.forEach((ln, i) => ctx.fillText(ln, w / 2, y + bh / 2 + (i - (lines.length - 1) / 2) * (w * 0.052)));
    } else if (tpl === "lower_third") {
      const bw = Math.floor(w * 0.80), bh = Math.floor(h * 0.10);
      const x = Math.floor(w * 0.07), y = Math.floor(h * 0.77);
      drawCard(x, y, bw, bh, 14);
      ctx.fillStyle = th.accent; rrect(ctx, x + 10, y + 12, 6, bh - 24, 3); ctx.fill();
      ctx.textAlign = "left";
      ctx.font = `800 ${Math.max(22, Math.floor(w * 0.044))}px Montserrat, sans-serif`;
      ctx.fillStyle = th.text; ctx.fillText(title.slice(0, 28), x + 28, y + bh * 0.38);
      if (sub) {
        ctx.font = `600 ${Math.max(16, Math.floor(w * 0.032))}px Montserrat, sans-serif`;
        ctx.fillStyle = th.accent; ctx.fillText(sub.slice(0, 38), x + 28, y + bh * 0.72);
      }
    } else if (tpl === "glow_title_box") {
      const bw = Math.floor(w * 0.86), bh = Math.floor(h * 0.19);
      const x = Math.floor((w - bw) / 2), y = Math.floor((h - bh) / 2) - 20;
      drawCard(x, y, bw, bh, 22);
      ctx.font = `800 ${Math.max(28, Math.floor(w * 0.068))}px Montserrat, sans-serif`;
      ctx.fillStyle = th.text;
      const lines = wrapLines(ctx, title, bw - 36).slice(0, 2);
      lines.forEach((ln, i) => ctx.fillText(ln, w / 2, y + bh / 2 + (i - (lines.length - 1) / 2) * (w * 0.076)));
      if (sub) {
        ctx.font = `700 ${Math.max(20, Math.floor(w * 0.042))}px Montserrat, sans-serif`;
        ctx.fillStyle = th.accent; ctx.fillText(sub.toUpperCase().slice(0, 36), w / 2, y + bh + 44);
      }
    } else if (tpl === "bar_chart_card") {
      const pad = Math.floor(w * 0.08), bx = pad, by = Math.floor(h * 0.22), bw = w - pad * 2, bh = Math.floor(h * 0.52);
      drawCard(bx, by, bw, bh, 24);
      const vals = (Array.isArray(spec.values) && spec.values.length ? spec.values : [0.35, 0.58, 0.90, 0.62]).slice(0, 6);
      const barW = Math.floor((bw - 80) / (vals.length * 1.55));
      const gap = vals.length > 1 ? Math.floor((bw - 80 - barW * vals.length) / (vals.length - 1)) : 0;
      const baseY = by + bh - 105, maxH = Math.floor(bh * 0.52);
      vals.forEach((v, i) => {
        const vv = Math.max(0.1, Math.min(1, Number(v) || 0.5)), hh = Math.floor(maxH * vv);
        const x = bx + 40 + i * (barW + gap);
        ctx.fillStyle = i === vals.length - 1 ? th.accent : th.glow;
        rrect(ctx, x, baseY - hh, barW, hh, 8); ctx.fill();
        ctx.font = `700 ${Math.max(16, Math.floor(w * 0.032))}px Montserrat, sans-serif`;
        ctx.fillStyle = th.text; ctx.fillText(`${Math.round(vv * 100)}%`, x + barW / 2, baseY - hh - 18);
      });
      ctx.font = `800 ${Math.max(22, Math.floor(w * 0.044))}px Montserrat, sans-serif`;
      ctx.fillStyle = th.text;
      wrapLines(ctx, title || sub, bw - 36).slice(0, 2).forEach((ln, i) => ctx.fillText(ln, w / 2, by + bh - 62 + i * 32));
    } else if (tpl === "icon_cards_grid") {
      const bw = Math.floor(w * 0.86), bh = Math.floor(h * 0.11);
      drawCard(Math.floor((w - bw) / 2), Math.floor(h * 0.13), bw, bh, 18);
      ctx.font = `800 ${Math.max(26, Math.floor(w * 0.06))}px Montserrat, sans-serif`;
      ctx.fillStyle = th.text; ctx.fillText(title.slice(0, 24), w / 2, Math.floor(h * 0.13) + bh / 2);
      const cards = (Array.isArray(spec.cards) && spec.cards.length ? spec.cards : [{ label: "POINT 1" }, { label: "POINT 2" }, { label: "POINT 3" }]).slice(0, 3);
      cards.forEach((cd, i) => {
        const ch = Math.floor(h * 0.155), cy = Math.floor(h * 0.30) + i * (ch + 24), cx = Math.floor(w * 0.09), cw = Math.floor(w * 0.82);
        drawCard(cx, cy, cw, ch, 18);
        ctx.fillStyle = th.accent; ctx.beginPath(); ctx.arc(cx + 52, cy + ch / 2, 22, 0, Math.PI * 2); ctx.fill();
        ctx.font = `800 22px Montserrat, sans-serif`; ctx.fillStyle = th.bg; ctx.fillText(String(i + 1), cx + 52, cy + ch / 2 + 1);
        ctx.textAlign = "left"; ctx.font = `800 ${Math.max(22, Math.floor(w * 0.044))}px Montserrat, sans-serif`;
        ctx.fillStyle = th.text; ctx.fillText(String(typeof cd === "string" ? cd : cd.label || "").toUpperCase().slice(0, 24), cx + 94, cy + ch / 2);
        ctx.textAlign = "center";
      });
    }
    return await canvasToPngBytes(c);
  }

  async function renderCaptionPng(cap, w, h, vPosPct) {
    if (document.fonts) await document.fonts.ready;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const fs = Math.max(30, Math.floor(w * 0.062));
    ctx.font = `800 ${fs}px Montserrat, sans-serif`;
    ctx.textBaseline = "middle";
    const words = Array.isArray(cap.words) && cap.words.length
      ? cap.words.map(x => typeof x === "string" ? { word: x, is_keyword: false } : { word: String(x.word || ""), is_keyword: !!x.is_keyword })
      : String(cap.text || "").split(/\s+/).filter(Boolean).map(x => ({ word: x, is_keyword: false }));
    if (!words.length) return null;
    const sp = Math.floor(fs * 0.32), ws = words.map(x => ctx.measureText(x.word.toUpperCase()).width);
    const totalW = ws.reduce((a, b) => a + b, 0) + sp * (words.length - 1);
    let x = Math.max(24, (w - totalW) / 2);
    const y = Math.floor(h * Math.max(0.12, Math.min(0.88, Number(vPosPct) || 0.78)));
    ctx.fillStyle = "rgba(0,0,0,0.52)";
    rrect(ctx, Math.max(12, x - 18), y - fs * 0.72, Math.min(w - 24, totalW + 36), fs * 1.44, 14); ctx.fill();
    ctx.lineJoin = "round"; ctx.lineWidth = 7; ctx.strokeStyle = "#000000";
    words.forEach((wd, i) => {
      const t = wd.word.toUpperCase();
      ctx.strokeText(t, x, y); ctx.fillStyle = wd.is_keyword ? "#facc15" : "#ffffff"; ctx.fillText(t, x, y);
      x += ws[i] + sp;
    });
    return await canvasToPngBytes(c);
  }

  function sanitizePlan(raw, mediaList, aspectOverride) {
    const mediaMap = Object.fromEntries(mediaList.map(m => [m.id, m]));
    const rawIds = mediaList.filter(m => m.role === "raw_video").map(m => m.id);
    if (!rawIds.length) throw new Error("No raw video found.");
    const aspectRaw = (aspectOverride && aspectOverride !== "auto") ? aspectOverride : (raw?.settings?.aspect_ratio || mediaMap[rawIds[0]].aspect || "9:16");
    const dims = { "9:16": [720, 1280], "16:9": [1280, 720], "1:1": [720, 720], "4:5": [720, 900] };
    const [w, h] = dims[aspectRaw] || dims["9:16"];
    const vtrack = [];
    const unsupported = (Array.isArray(raw?.unsupported_operations) ? raw.unsupported_operations : []).map(u => {
      if (typeof u === "string") return { task_name: "VN Polish", timeline_position_sec: 0, vn_menu_path: "VN -> FX", step_by_step_instructions: [u], fallback_applied_in_render: "Base edit rendered." };
      return {
        task_name: String(u?.task_name || "VN Final Touch"), reason: String(u?.reason || "Better in VN Editor."),
        timeline_position_sec: Math.max(0, Number(u?.timeline_position_sec) || 0),
        vn_menu_path: String(u?.vn_menu_path || "VN -> FX / Speed / Overlay"),
        step_by_step_instructions: Array.isArray(u?.step_by_step_instructions) ? u.step_by_step_instructions.map(String) : [String(u?.step_by_step_instructions || "Finish in VN")],
        fallback_applied_in_render: String(u?.fallback_applied_in_render || "Core edit rendered cleanly."),
      };
    });

    let cursor = 0;
    for (let i = 0; i < (Array.isArray(raw?.video_track) ? raw.video_track.length : 0); i++) {
      const c = raw.video_track[i];
      if (!c || typeof c !== "object") continue;
      let aid = String(c.media_asset_id || "");
      if (!mediaMap[aid] || mediaMap[aid].role !== "raw_video") aid = rawIds[i % rawIds.length];
      const dur = Math.max(0.4, mediaMap[aid].duration);
      let s0 = Math.max(0, Number(c.source_in_sec) || 0), s1 = Math.min(dur, Number(c.source_out_sec) || dur);
      if (s1 <= s0 + 0.2) { s0 = 0; s1 = dur; }
      const speed = Math.max(0.5, Math.min(2.5, Number(c.speed) || 1.0));
      let tr = c.transition_in ? String(c.transition_in).toLowerCase().trim() : null;
      if (tr in TR_ALIAS) tr = TR_ALIAS[tr];
      if (vtrack.length === 0 || !tr) tr = null; else if (!SUPPORTED_XFADES.has(tr)) tr = "fade";
      const td = tr ? Math.max(0.12, Math.min(0.6, Number(c.transition_duration_sec) || 0.22)) : 0;
      const fx = [];
      for (const e of (Array.isArray(c.effects) ? c.effects : [])) {
        const obj = typeof e === "string" ? { op: e, params: {} } : (e && typeof e === "object" ? e : null);
        if (obj && ["lut3d", "punch_zoom", "vignette", "sharpen", "color_eq", "mirror_h"].includes(String(obj.op || "").toLowerCase())) {
          fx.push({ op: String(obj.op).toLowerCase(), params: (obj.params && typeof obj.params === "object") ? obj.params : {} });
        }
      }
      vtrack.push({ clip_id: `c${vtrack.length + 1}`, media_asset_id: aid, source_in_sec: +s0.toFixed(3), source_out_sec: +s1.toFixed(3), speed, transition_in: tr, transition_duration_sec: td, effects: fx });
      cursor += Math.max(0, (s1 - s0) / speed - td);
    }
    if (!vtrack.length) throw new Error("AI plan contained no valid video segments.");

    const mgs = (Array.isArray(raw?.mograph_overlays) ? raw.mograph_overlays : []).slice(0, 5).filter(x => x && typeof x === "object").map(m => ({
      template: String(m.template || "floating_callout"), theme: THEMES[m.theme] ? m.theme : "crimson",
      start_sec: Math.max(0, Math.min(Math.max(0, cursor - 0.8), Number(m.start_sec) || 0)),
      end_sec: Math.min(cursor, Math.max((Number(m.start_sec) || 0) + 1.0, Number(m.end_sec) || 2.5)),
      title: String(m.title || ""), subtitle: String(m.subtitle || ""), values: m.values, cards: m.cards,
    })).filter(m => m.end_sec - m.start_sec >= 0.7);
    const caps = (Array.isArray(raw?.captions) ? raw.captions : []).slice(0, 10).filter(x => x && typeof x === "object").map(c => ({
      start_sec: Math.max(0, Math.min(cursor - 0.4, Number(c.start_sec) || 0)),
      end_sec: Math.min(cursor, Math.max((Number(c.start_sec) || 0) + 0.5, Number(c.end_sec) || 1.5)),
      text: String(c.text || ""), words: Array.isArray(c.words) ? c.words : [],
    })).filter(c => c.end_sec > c.start_sec + 0.25 && (c.text || c.words.length));
    const sfx = (Array.isArray(raw?.sfx_events) ? raw.sfx_events : []).slice(0, 12).map(e => typeof e === "string" ? { sfx: e, time_sec: 0.3, volume_db: -5 } : e)
      .filter(e => e && SUPPORTED_SFX.has(String(e.sfx || "").toLowerCase()))
      .map(e => ({ sfx: String(e.sfx).toLowerCase(), time_sec: Math.max(0, Math.min(cursor - 0.1, Number(e.time_sec) || 0)), volume_db: Math.max(-20, Math.min(0, Number(e.volume_db) || -5)) }));

    return {
      chosen_pro_style: String(raw?.chosen_pro_style || "Pro Edit"), story_summary: String(raw?.story_summary || "Edited in browser."),
      caption_vpos: Number(raw?.caption_vpos) || 0.78, settings: { width: w, height: h, fps: 24, aspect_ratio: aspectRaw },
      estimated_duration_sec: +cursor.toFixed(2), video_track: vtrack, mograph_overlays: mgs, captions: caps, sfx_events: sfx, unsupported_operations: unsupported,
    };
  }

  function buildCleanLocalPlan(mediaList, presetKey, aspectOverride) {
    const cfg = PRO_PRESETS[presetKey] || PRO_PRESETS.auto_best;
    const vtrack = [];
    for (const m of mediaList.filter(x => x.role === "raw_video")) {
      let t = 0, idx = 0;
      while (t < m.duration - 0.4 && idx < 6) {
        let nxt = Math.min(m.duration, t + cfg.avg);
        if (m.duration - nxt < 0.9) nxt = m.duration;
        const fx = [{ op: "lut3d", params: { name: cfg.lut } }, { op: "sharpen", params: {} }];
        if (cfg.zoom && idx % 2 === 1) fx.push({ op: "punch_zoom", params: { factor: 1.13 } });
        if (cfg.vig) fx.push({ op: "vignette", params: { angle: 0.38 } });
        vtrack.push({ media_asset_id: m.id, source_in_sec: +t.toFixed(2), source_out_sec: +nxt.toFixed(2), speed: 1.0,
          transition_in: vtrack.length === 0 ? null : cfg.tr[vtrack.length % cfg.tr.length],
          transition_duration_sec: vtrack.length === 0 ? 0 : 0.22, effects: fx });
        t = nxt; idx++;
      }
    }
    return sanitizePlan({
      chosen_pro_style: `${cfg.title} (Local Mode)`,
      story_summary: "No Gemini key: rendered clean cuts, color grade, punch-zooms & voice EQ locally.",
      video_track: vtrack, mograph_overlays: [], captions: [], sfx_events: [],
      unsupported_operations: [{ task_name: "Add Gemini Key or VN Captions", reason: "No API key set.", timeline_position_sec: 0,
        vn_menu_path: "VN -> Text -> Auto Captions", step_by_step_instructions: ["Set Gemini API Key (top right) for full AI editing, or add Auto Captions in VN."],
        fallback_applied_in_render: "Clean cuts, color grade, zooms & audio mastering applied." }],
    }, mediaList, aspectOverride);
  }

  async function renderPlan(plan, mediaList, musicMeta, onStatus) {
    const { width: w, height: h, fps } = plan.settings;
    const mediaMap = Object.fromEntries(mediaList.map(m => [m.id, m]));
    const cmd = ["-y", "-hide_banner"], fp = [], tempFiles = [];
    const usedIds = [...new Set(plan.video_track.map(c => c.media_asset_id))];
    const idToIdx = {};
    usedIds.forEach((id, idx) => { idToIdx[id] = idx; cmd.push("-i", mediaMap[id].vname); });
    let nextIdx = usedIds.length;

    let musicIdx = null;
    if (musicMeta) { musicIdx = nextIdx++; cmd.push("-i", musicMeta.vname); }

    const ovInputs = [];
    onStatus(58, "Generating GPU Canvas graphics & captions...");
    for (let i = 0; i < plan.mograph_overlays.length; i++) {
      const mg = plan.mograph_overlays[i], fname = `mg_${i}.png`;
      await ffmpeg.writeFile(fname, await renderGraphicPng(mg, w, h)); tempFiles.push(fname);
      cmd.push("-i", fname); ovInputs.push({ idx: nextIdx++, s: mg.start_sec, e: mg.end_sec });
    }
    for (let i = 0; i < plan.captions.length; i++) {
      const cap = plan.captions[i], png = await renderCaptionPng(cap, w, h, plan.caption_vpos);
      if (!png) continue;
      const fname = `cap_${i}.png`;
      await ffmpeg.writeFile(fname, png); tempFiles.push(fname);
      cmd.push("-i", fname); ovInputs.push({ idx: nextIdx++, s: cap.start_sec, e: cap.end_sec });
    }

    const sfxInputs = [], writtenSfx = new Set();
    for (const ev of plan.sfx_events) {
      const fname = `sfx_${ev.sfx}.wav`;
      if (!writtenSfx.has(fname)) { await ffmpeg.writeFile(fname, synthSfxWav(ev.sfx)); writtenSfx.add(fname); tempFiles.push(fname); }
      cmd.push("-i", fname); sfxInputs.push({ idx: nextIdx++, ev });
    }

    const useCounts = {}, useCursor = {};
    plan.video_track.forEach(c => { useCounts[c.media_asset_id] = (useCounts[c.media_asset_id] || 0) + 1; });
    for (const id of usedIds) {
      const cnt = useCounts[id], inI = idToIdx[id];
      if (cnt > 1) {
        fp.push(`[${inI}:v]split=${cnt}${Array.from({ length: cnt }, (_, k) => `[vs_${id}_${k}]`).join("")}`);
        if (mediaMap[id].hasAudio) fp.push(`[${inI}:a]asplit=${cnt}${Array.from({ length: cnt }, (_, k) => `[as_${id}_${k}]`).join("")}`);
      }
      useCursor[id] = 0;
    }

    const durs = [];
    plan.video_track.forEach((c, i) => {
      const id = c.media_asset_id, k = useCursor[id]++;
      const vSrc = useCounts[id] > 1 ? `[vs_${id}_${k}]` : `[${idToIdx[id]}:v]`;
      const aSrc = useCounts[id] > 1 ? `[as_${id}_${k}]` : `[${idToIdx[id]}:a]`;
      const ed = (c.source_out_sec - c.source_in_sec) / c.speed;
      durs.push(ed);
      const vf = [`trim=start=${c.source_in_sec}:end=${c.source_out_sec}`, "setpts=PTS-STARTPTS"];
      if (Math.abs(c.speed - 1) > 0.01) vf.push(`setpts=PTS/${c.speed.toFixed(3)}`);
      vf.push(`scale=${w}:${h}:force_original_aspect_ratio=increase`, `crop=${w}:${h}:(iw-${w})/2:(ih-${h})/2`);
      for (const eff of c.effects) {
        const p = eff.params || {};
        if (eff.op === "punch_zoom") {
          const z = Math.max(1.04, Math.min(1.5, Number(p.factor) || 1.14));
          vf.push(`scale=${Math.round(w * z)}:${Math.round(h * z)}`, `crop=${w}:${h}:(iw-${w})/2:(ih-${h})/2`);
        } else if (eff.op === "lut3d") vf.push(LOOKS[p.name] || LOOKS.clean_pro);
        else if (eff.op === "color_eq") vf.push(`eq=brightness=${Number(p.brightness) || 0}:contrast=${Number(p.contrast) || 1}:saturation=${Number(p.saturation) || 1}`);
        else if (eff.op === "vignette") vf.push(`vignette=angle=${Number(p.angle) || 0.40}`);
        else if (eff.op === "sharpen") vf.push("unsharp=5:5:0.7:3:3:0.3");
        else if (eff.op === "mirror_h") vf.push("hflip");
      }
      vf.push(`fps=${fps}`, "format=yuv420p", "setsar=1", "settb=AVTB");
      fp.push(`${vSrc}${vf.join(",")}[v${i}]`);
      if (mediaMap[id].hasAudio) {
        const af = [`atrim=start=${c.source_in_sec}:end=${c.source_out_sec}`, "asetpts=PTS-STARTPTS", "highpass=f=85", "equalizer=f=3200:t=q:w=1.6:g=2.5", "aformat=sample_rates=48000:channel_layouts=stereo"];
        if (Math.abs(c.speed - 1) > 0.01) af.push(`atempo=${Math.max(0.5, Math.min(2.0, c.speed)).toFixed(3)}`);
        fp.push(`${aSrc}${af.join(",")}[a${i}]`);
      } else {
        fp.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${ed.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
      }
    });

    let cv = "v0", ca = "a0", total = durs[0];
    for (let i = 1; i < plan.video_track.length; i++) {
      const c = plan.video_track[i], nv = `vx${i}`, na = `ax${i}`;
      if (c.transition_in && c.transition_duration_sec > 0) {
        const td = Math.min(c.transition_duration_sec, durs[i] * 0.4, total * 0.4);
        fp.push(`[${cv}][v${i}]xfade=transition=${c.transition_in}:duration=${td.toFixed(3)}:offset=${Math.max(0, total - td).toFixed(3)}[${nv}]`);
        fp.push(`[${ca}][a${i}]acrossfade=d=${td.toFixed(3)}[${na}]`);
        total += durs[i] - td;
      } else {
        fp.push(`[${cv}][v${i}]concat=n=2:v=1:a=0[${nv}]`);
        fp.push(`[${ca}][a${i}]concat=n=2:v=0:a=1[${na}]`);
        total += durs[i];
      }
      cv = nv; ca = na;
    }

    ovInputs.forEach((ov, k) => {
      fp.push(`[${cv}][${ov.idx}:v]overlay=0:0:enable='between(t,${ov.s.toFixed(2)},${ov.e.toFixed(2)})'[vov${k}]`);
      cv = `vov${k}`;
    });

    if (musicIdx !== null) {
      fp.push(`[${musicIdx}:a]atrim=duration=${total.toFixed(3)},asetpts=PTS-STARTPTS,volume=-16dB,aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[bg_raw]`);
      fp.push(`[${ca}]asplit=2[dlg_m][dlg_s]`);
      fp.push(`[bg_raw][dlg_s]sidechaincompress=threshold=0.03:ratio=5:attack=35:release=250[bg_d]`);
      fp.push(`[dlg_m][bg_d]amix=inputs=2:duration=first:normalize=0[a_mix]`);
      ca = "a_mix";
    }

    if (sfxInputs.length) {
      const labels = [`[${ca}]`];
      sfxInputs.forEach((s, k) => {
        const ms = Math.round(s.ev.time_sec * 1000);
        fp.push(`[${s.idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${s.ev.volume_db}dB,adelay=${ms}|${ms}[sfx${k}]`);
        labels.push(`[sfx${k}]`);
      });
      fp.push(`${labels.join("")}amix=inputs=${labels.length}:duration=first:normalize=0[a_sfx]`);
      ca = "a_sfx";
    }

    fp.push(`[${ca}]loudnorm=I=-14:TP=-1.5:LRA=11[a_fin]`);
    const outName = "output_final.mp4";
    cmd.push("-filter_complex", fp.join(";"), "-map", `[${cv}]`, "-map", "[a_fin]",
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "22", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", outName);

    onStatus(72, "Rendering final MP4 in browser (using your device CPU/RAM)...");
    const code = await ffmpeg.exec(cmd);
    for (const f of tempFiles) await safeDelete(f);
    if (code !== 0) throw new Error("FFmpeg render failed. Expand Diagnostics below.");
    const bytes = await ffmpeg.readFile(outName);
    await safeDelete(outName);
    const blob = new Blob([bytes.buffer], { type: "video/mp4" });
    return { url: URL.createObjectURL(blob), sizeMb: +(blob.size / 1048576).toFixed(2), duration: +total.toFixed(1), resolution: `${w}x${h}` };
  }

  async function runPipeline(opts, onStatus) {
    logBuffer = [];
    await ensureLoaded(onStatus);
    const createdFS = [];
    try {
      onStatus(18, "Loading videos into browser workspace...");
      const mediaList = [];
      for (let i = 0; i < opts.rawFiles.length; i++) {
        const vname = `raw_${i}.mp4`;
        await writeFileToFS(opts.rawFiles[i], vname); createdFS.push(vname);
        const meta = await probeMedia(vname);
        meta.silences = meta.hasAudio ? await detectSilences(vname) : [];
        mediaList.push({ id: `raw_${i}`, role: "raw_video", filename: opts.rawFiles[i].name, vname, ...meta });
      }
      if (opts.sampleFile) { await writeFileToFS(opts.sampleFile, "sample.mp4"); createdFS.push("sample.mp4"); }
      let musicMeta = null;
      if (opts.musicFile) { await writeFileToFS(opts.musicFile, "music.mp3"); createdFS.push("music.mp3"); musicMeta = { vname: "music.mp3" }; }

      let plan;
      if (opts.apiKey) {
        onStatus(32, "Compressing lightweight preview for Gemini Vision...");
        const videoParts = [];
        if (opts.sampleFile) videoParts.push({ label: "SAMPLE_STYLE_VIDEO", b64: await makeAiProxyBase64("sample.mp4", "p_smp.mp4") });
        for (let i = 0; i < Math.min(2, mediaList.length); i++) {
          videoParts.push({ label: `RAW_VIDEO (${mediaList[i].id})`, b64: await makeAiProxyBase64(mediaList[i].vname, `p_raw_${i}.mp4`) });
        }
        onStatus(46, "Gemini AI is watching your video(s) & directing the pro edit...");
        const presetCfg = PRO_PRESETS[opts.preset] || PRO_PRESETS.auto_best;
        const payload = {
          mode: opts.mode, preset: opts.preset,
          preset_direction: opts.mode === "auto" ? presetCfg.desc : "Replicate SAMPLE_STYLE_VIDEO rhythm, look, and energy onto RAW_VIDEO.",
          saved_style: opts.savedStyle || null, target_aspect_ratio: opts.aspectRatio, user_instruction: opts.instruction,
          raw_media_specs: mediaList.map(m => ({ media_asset_id: m.id, duration: m.duration, aspect: m.aspect, has_audio: m.hasAudio, silences: m.silences })),
          has_background_music: !!musicMeta,
        };
        const rawAi = await callGeminiWithVideos(opts.apiKey, DIRECTOR_PROMPT, JSON.stringify(payload), videoParts);
        plan = sanitizePlan(rawAi, mediaList, opts.aspectRatio);
      } else {
        onStatus(42, "No API key — building clean local edit...");
        plan = buildCleanLocalPlan(mediaList, opts.preset || "auto_best", opts.aspectRatio);
      }
      const rendered = await renderPlan(plan, mediaList, musicMeta, onStatus);
      onStatus(100, "Export complete.");
      return { plan, rendered, logs: getLogs() };
    } finally {
      for (const f of createdFS) await safeDelete(f);
    }
  }

  return { runPipeline, testGeminiKey, getLogs };
})();
