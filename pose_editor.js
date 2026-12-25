import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const BONES = [[1,0],[1,2],[2,3],[3,4],[1,5],[5,6],[6,7],[1,8],[8,9],[9,10],[1,11],[11,12],[12,13],[0,14],[14,16],[0,15],[15,17]];
const color = i => `hsl(${i * 20},100%,50%)`;

app.registerExtension({
  name: "belal.pose",
  async nodeCreated(node) {
    if (node.comfyClass !== "BelalPose") return;
    const store = node.widgets.find(w => w.name === "pose_data");
    store.type = "hidden"; store.hidden = true; store.computeSize = () => [0, -4];

    let state = {}, bg = new Image(), drag = -1, last = null, history = [];
    const snap = () => { if (state.joints) history.push(JSON.stringify(state.joints)); };
    const box = document.createElement("div");
    const bar = document.createElement("div");
    const status = document.createElement("div");
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d");
    cv.style.cssText = "max-width:100%;max-height:420px;display:block;margin:auto;touch-action:none;background:#222";
    status.style.cssText = "font-size:12px;color:#ccc;padding:4px";

    const save = () => { store.value = JSON.stringify(state); };
    const draw = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (bg.complete && bg.naturalWidth) { ctx.globalAlpha = .5; ctx.drawImage(bg, 0, 0); ctx.globalAlpha = 1; }
      const j = state.joints; if (!j) return;
      const r = Math.max(4, Math.min(cv.width, cv.height) / 90);
      const p = q => [q.x * cv.width, q.y * cv.height];
      ctx.lineWidth = r;
      BONES.forEach(([a, b], i) => {
        if (!j[a].on || !j[b].on) return;
        ctx.strokeStyle = color(i); ctx.beginPath(); ctx.moveTo(...p(j[a])); ctx.lineTo(...p(j[b])); ctx.stroke();
      });
      j.forEach((q, i) => {
        ctx.beginPath(); ctx.arc(...p(q), r, 0, 7);
        ctx.fillStyle = q.on ? color(i) : "#777"; ctx.fill();
      });
    };
    const showSource = () => {
      if (!state.source) return;
      bg = new Image();
      bg.onload = () => { cv.width = bg.naturalWidth; cv.height = bg.naturalHeight; draw(); };
      bg.src = api.apiURL(`/view?type=input&filename=${encodeURIComponent(state.source)}`);
    };

    const button = (label, fn) => {
      const b = document.createElement("button");
      b.textContent = label; b.onclick = fn; b.style.margin = "2px";
      bar.append(b);
    };
    const picker = key => () => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = "image/*";
      input.onchange = async () => {
        const body = new FormData();
        body.append("image", input.files[0]);
        const res = await api.fetchApi("/upload/image", { method: "POST", body });
        if (!res.ok) { status.textContent = "Upload failed"; return; }
        const f = await res.json();
        state[key] = f.subfolder ? `${f.subfolder}/${f.name}` : f.name;
        delete state.joints; delete state.scanned; history = []; save();
        status.textContent = `${key}: ${f.name}`;
        showSource();
      };
      input.click();
    };
    button("Original", picker("source"));
    button("Reference", picker("reference"));
    button("Scan", async () => {
      if (!state.source || !state.reference) { status.textContent = "Upload both images first"; return; }
      status.textContent = "Scanning… (first run downloads the model)";
      const res = await api.fetchApi("/pose_transfer/scan", { method: "POST", body: JSON.stringify(state) });
      const out = await res.json();
      if (!res.ok) { status.textContent = out.error; return; }
      state.joints = out.joints; state.scanned = out.joints.map(q => ({ ...q })); history = []; save(); draw();
      status.textContent = "Drag a joint. Shift+drag moves all. Right-click hides/shows.";
    });

    button("Undo", () => { if (history.length) { state.joints = JSON.parse(history.pop()); save(); draw(); } });
    button("Reset", () => { if (state.scanned) { snap(); state.joints = state.scanned.map(q => ({ ...q })); save(); draw(); } });

    const pos = e => {
      const r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    const nearest = m => {
      let best = -1, d = 0.03;
      (state.joints || []).forEach((q, i) => {
        const n = Math.hypot(q.x - m.x, q.y - m.y);
        if (n < d) { d = n; best = i; }
      });
      return best;
    };
    cv.onpointerdown = e => {
      if (e.button !== 0) return;
      last = pos(e); drag = nearest(last);
      if (drag >= 0) snap();
      if (drag >= 0) cv.setPointerCapture(e.pointerId);
      e.stopPropagation();
    };
    cv.onpointermove = e => {
      if (drag < 0) return;
      const m = pos(e), dx = m.x - last.x, dy = m.y - last.y;
      (e.shiftKey ? state.joints : [state.joints[drag]]).forEach(q => { q.x += dx; q.y += dy; });
      last = m; draw();
    };
    cv.onpointerup = () => { if (drag >= 0) save(); drag = -1; };
    cv.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const i = nearest(pos(e));
      if (i >= 0) { snap(); state.joints[i].on = !state.joints[i].on; save(); draw(); }
    };

    box.append(bar, cv, status);
    node.addDOMWidget("editor", "pose_editor", box, { serialize: false });
    node.setSize([420, 540]);

    const configure = node.onConfigure;
    node.onConfigure = function (...args) {
      configure?.apply(this, args);
      try { state = JSON.parse(store.value || "{}"); } catch { state = {}; }
      showSource();
    };
  },
});
