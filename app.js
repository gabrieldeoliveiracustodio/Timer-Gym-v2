// ---------- Áudio (Web Audio API) ----------
let audioCtx = null;
function getCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
function beep(freq = 880, duration = 0.15, delay = 0, vol = 0.3) {
  try {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, ctx.currentTime + delay);
    gain.gain.linearRampToValueAtTime(vol, ctx.currentTime + delay + 0.01);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + delay + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + delay);
    osc.stop(ctx.currentTime + delay + duration + 0.02);
  } catch (e) {}
}
// bips finais BEM ALTOS (volume maior, frequência forte) pedidos pelo usuário
const playCountdown = () => beep(660, 0.08, 0, 0.25);
const playRestStart = () => { beep(523, 0.3, 0, 0.55); beep(523, 0.3, 0.32, 0.55); }; // fim da série -> bip alto
const playGoBack = () => { beep(1175, 0.3, 0, 0.6); beep(1175, 0.3, 0.32, 0.6); };   // fim do descanso -> bip alto
const playSessionEnd = () => { beep(880, 0.25, 0, 0.5); beep(1175, 0.25, 0.3, 0.5); beep(1568, 0.4, 0.6, 0.5); };

// ---------- Dados padrão dos treinos ----------
const DEFAULT_DAYS = [
  { id: "d1", short: "PEITO & BÍCEPS", exercises: ["Supino reto", "Supino inclinado", "Crucifixo", "Rosca direta", "Rosca alternada"] },
  { id: "d2", short: "COSTAS & TRÍCEPS", exercises: ["Puxada frente", "Remada baixa", "Remada curvada", "Tríceps corda", "Tríceps testa"] },
  { id: "d3", short: "PERNA & OMBRO", exercises: ["Agachamento", "Leg press", "Cadeira extensora", "Mesa flexora", "Desenvolvimento ombro", "Elevação lateral"] },
];

function loadDays() {
  try {
    const saved = JSON.parse(localStorage.getItem("ritmo-days"));
    if (saved && Array.isArray(saved) && saved.length === 3) return saved;
  } catch (e) {}
  return JSON.parse(JSON.stringify(DEFAULT_DAYS));
}
function saveDays() {
  localStorage.setItem("ritmo-days", JSON.stringify(days));
}

let days = loadDays();

// ---------- Estado ----------
const PHASES = {
  exercise: { label: "SÉRIE", color: "#E8472A", glow: "rgba(232,71,42,0.45)" },
  rest: { label: "DESCANSO", color: "#2BB3A3", glow: "rgba(43,179,163,0.45)" },
};

let state = {
  exerciseTime: 40,
  restTime: 60,
  phase: "exercise",
  secondsLeft: 40,
  running: false,
  round: 1,
  dayIndex: 0,
  exerciseIndex: 0,
  sessionTotal: 3600,   // segundos
  sessionLeft: 3600,
  sessionEnded: false,
};

try {
  const saved = JSON.parse(localStorage.getItem("ritmo-config"));
  if (saved) {
    state.exerciseTime = saved.exerciseTime ?? 40;
    state.restTime = saved.restTime ?? 60;
    state.sessionTotal = saved.sessionTotal ?? 3600;
    state.sessionLeft = state.sessionTotal;
    state.dayIndex = saved.dayIndex ?? 0;
    state.secondsLeft = state.exerciseTime;
  }
} catch (e) {}

function saveConfig() {
  localStorage.setItem("ritmo-config", JSON.stringify({
    exerciseTime: state.exerciseTime,
    restTime: state.restTime,
    sessionTotal: state.sessionTotal,
    dayIndex: state.dayIndex,
  }));
}

function currentDay() { return days[state.dayIndex]; }
function currentExerciseName() {
  const list = currentDay().exercises;
  if (list.length === 0) return "Adicione exercícios";
  return list[state.exerciseIndex % list.length];
}

// ---------- Elementos ----------
const el = {
  bgGlow: document.getElementById("bg-glow"),
  dayTabs: document.getElementById("dayTabs"),
  sessionTime: document.getElementById("sessionTime"),
  sessionEditBtn: document.getElementById("sessionEditBtn"),
  exerciseName: document.getElementById("exerciseName"),
  exerciseProgress: document.getElementById("exerciseProgress"),
  phasePill: document.getElementById("phasePill"),
  phaseDot: document.getElementById("phaseDot"),
  phaseLabel: document.getElementById("phaseLabel"),
  roundNum: document.getElementById("roundNum"),
  ring: document.getElementById("progressRing"),
  timeDisplay: document.getElementById("timeDisplay"),
  ofTime: document.getElementById("ofTime"),
  startPauseBtn: document.getElementById("startPauseBtn"),
  skipBtn: document.getElementById("skipBtn"),
  resetBtn: document.getElementById("resetBtn"),
  configToggle: document.getElementById("configToggle"),
  configGrid: document.getElementById("configGrid"),
  exerciseValue: document.getElementById("exerciseValue"),
  restValue: document.getElementById("restValue"),
  exlistToggle: document.getElementById("exlistToggle"),
  exlist: document.getElementById("exlist"),
  exlistAddWrap: document.getElementById("exlistAddWrap"),
  exlistAdd: document.getElementById("exlistAdd"),
  sessionModal: document.getElementById("sessionModal"),
  sessionInput: document.getElementById("sessionInput"),
  sessionCancel: document.getElementById("sessionCancel"),
  sessionConfirm: document.getElementById("sessionConfirm"),
};

const CIRCUMFERENCE = 2 * Math.PI * 110;
el.ring.setAttribute("stroke-dasharray", CIRCUMFERENCE);

function formatTime(s) {
  const sign = s < 0 ? "-" : "";
  s = Math.abs(s);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${sign}${m}:${sec.toString().padStart(2, "0")}`;
}

let beepedKeys = new Set();
let lastTick = null;
let rafId = null;
let wakeLock = null;

// ---------- Renderização ----------
function renderDayTabs() {
  el.dayTabs.innerHTML = "";
  days.forEach((day, i) => {
    const tab = document.createElement("div");
    tab.className = "day-tab" + (i === state.dayIndex ? " active" : "");
    tab.textContent = day.short;
    tab.addEventListener("click", () => {
      if (state.running) pause();
      state.dayIndex = i;
      state.exerciseIndex = 0;
      saveConfig();
      renderDayTabs();
      renderExerciseList();
      render();
    });
    el.dayTabs.appendChild(tab);
  });
}

function render() {
  const ph = PHASES[state.phase];
  el.bgGlow.style.background = `radial-gradient(circle at 50% 18%, ${ph.glow} 0%, rgba(0,0,0,0) 55%)`;
  el.phasePill.style.borderColor = ph.color;
  el.phasePill.style.color = ph.color;
  el.phaseDot.classList.toggle("running", state.running);
  el.phaseLabel.textContent = state.sessionEnded ? "CONCLUÍDO" : ph.label;
  el.roundNum.textContent = state.round;

  const total = state.phase === "exercise" ? state.exerciseTime : state.restTime;
  const progress = Math.max(0, Math.min(1, state.secondsLeft / total));
  el.ring.style.stroke = ph.color;
  el.ring.style.strokeDashoffset = CIRCUMFERENCE * (1 - progress);

  el.timeDisplay.textContent = formatTime(Math.max(0, state.secondsLeft));
  el.timeDisplay.style.color = (state.secondsLeft <= 3 && state.running) ? ph.color : "#F2F0EA";
  el.ofTime.textContent = `DE ${formatTime(total)}`;

  el.startPauseBtn.textContent = state.running ? "⏸ PAUSAR" : "▶ COMEÇAR";
  el.startPauseBtn.style.background = ph.color;

  el.exerciseValue.textContent = formatTime(state.exerciseTime);
  el.restValue.textContent = formatTime(state.restTime);

  const list = currentDay().exercises;
  el.exerciseName.textContent = currentExerciseName();
  el.exerciseProgress.textContent = list.length
    ? `EXERCÍCIO ${ (state.exerciseIndex % list.length) + 1 } DE ${list.length}`
    : "NENHUM EXERCÍCIO CADASTRADO";

  el.sessionTime.textContent = formatTime(state.sessionLeft);
  el.sessionTime.style.color = state.sessionLeft < 0 ? "#E8472A" : "#F2F0EA";
}

function renderExerciseList() {
  el.exlist.innerHTML = "";
  currentDay().exercises.forEach((name, idx) => {
    const item = document.createElement("div");
    item.className = "exlist-item";
    item.draggable = true;
    item.dataset.idx = idx;

    const handle = document.createElement("span");
    handle.className = "exlist-handle";
    handle.textContent = "⠿";

    const input = document.createElement("input");
    input.className = "exlist-input";
    input.value = name;
    input.addEventListener("input", () => {
      currentDay().exercises[idx] = input.value;
      saveDays();
      if (idx === state.exerciseIndex % currentDay().exercises.length) {
        el.exerciseName.textContent = currentExerciseName();
      }
    });

    const remove = document.createElement("button");
    remove.className = "exlist-remove";
    remove.textContent = "✕";
    remove.addEventListener("click", () => {
      currentDay().exercises.splice(idx, 1);
      saveDays();
      renderExerciseList();
      render();
    });

    item.appendChild(handle);
    item.appendChild(input);
    item.appendChild(remove);
    el.exlist.appendChild(item);

    item.addEventListener("dragstart", () => item.classList.add("dragging"));
    item.addEventListener("dragend", () => {
      item.classList.remove("dragging");
      const newOrder = [...el.exlist.querySelectorAll(".exlist-item")].map(
        (n) => currentDay().exercises[parseInt(n.dataset.idx, 10)]
      );
    });
  });

  // drag reorder simples
  el.exlist.addEventListener("dragover", (e) => {
    e.preventDefault();
    const dragging = el.exlist.querySelector(".dragging");
    if (!dragging) return;
    const siblings = [...el.exlist.querySelectorAll(".exlist-item:not(.dragging)")];
    const next = siblings.find((sib) => e.clientY <= sib.getBoundingClientRect().top + sib.offsetHeight / 2);
    if (next) el.exlist.insertBefore(dragging, next); else el.exlist.appendChild(dragging);
  });
  el.exlist.addEventListener("drop", () => {
    const order = [...el.exlist.querySelectorAll(".exlist-item")].map((n) => n.querySelector(".exlist-input").value);
    currentDay().exercises = order;
    saveDays();
    el.exlist.querySelectorAll(".exlist-item").forEach((n, i) => (n.dataset.idx = i));
    render();
  });
}

// ---------- Loop principal ----------
function tick() {
  const now = Date.now();
  if (lastTick == null) lastTick = now;
  const elapsed = now - lastTick;
  if (elapsed >= 1000) {
    lastTick = now;
    state.secondsLeft -= 1;
    if (!state.sessionEnded) state.sessionLeft -= 1;
    handlePhaseLogic();
    handleSessionLogic();
    render();
  }
  if (state.running) rafId = requestAnimationFrame(tick);
}

function handlePhaseLogic() {
  if (state.secondsLeft <= 3 && state.secondsLeft > 0) {
    const key = `${state.phase}-${state.round}-${state.secondsLeft}`;
    if (!beepedKeys.has(key)) {
      beepedKeys.add(key);
      playCountdown();
    }
  }
  if (state.secondsLeft <= 0) {
    if (state.phase === "exercise") {
      state.phase = "rest";
      state.secondsLeft = state.restTime;
      playRestStart();
    } else {
      state.phase = "exercise";
      state.secondsLeft = state.exerciseTime;
      state.round += 1;
      const list = currentDay().exercises;
      if (list.length) state.exerciseIndex = (state.exerciseIndex + 1) % list.length;
      playGoBack();
    }
    lastTick = Date.now();
  }
}

function handleSessionLogic() {
  if (!state.sessionEnded && state.sessionLeft <= 0) {
    state.sessionEnded = true;
    playSessionEnd();
  }
}

async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
  } catch (e) {}
}
function releaseWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

function start() {
  getCtx().resume?.();
  requestWakeLock();
  lastTick = Date.now();
  state.running = true;
  render();
  rafId = requestAnimationFrame(tick);
}
function pause() {
  state.running = false;
  releaseWakeLock();
  if (rafId) cancelAnimationFrame(rafId);
  render();
}
function reset() {
  pause();
  state.phase = "exercise";
  state.secondsLeft = state.exerciseTime;
  state.round = 1;
  state.exerciseIndex = 0;
  state.sessionLeft = state.sessionTotal;
  state.sessionEnded = false;
  beepedKeys = new Set();
  render();
}
function skipExercise() {
  const list = currentDay().exercises;
  if (list.length) state.exerciseIndex = (state.exerciseIndex + 1) % list.length;
  state.phase = "exercise";
  state.secondsLeft = state.exerciseTime;
  state.round += 1;
  lastTick = Date.now();
  render();
}

// ---------- Eventos ----------
el.startPauseBtn.addEventListener("click", () => { state.running ? pause() : start(); });
el.resetBtn.addEventListener("click", reset);
el.skipBtn.addEventListener("click", skipExercise);

el.configToggle.addEventListener("click", () => {
  el.configGrid.classList.toggle("open");
  el.configToggle.textContent = el.configGrid.classList.contains("open") ? "⏱ OCULTAR TEMPOS" : "⏱ AJUSTAR TEMPOS";
});

document.querySelectorAll(".icon-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.target;
    const delta = parseInt(btn.dataset.delta, 10);
    if (target === "exercise") {
      state.exerciseTime = Math.max(5, state.exerciseTime + delta);
      if (!state.running && state.phase === "exercise") state.secondsLeft = state.exerciseTime;
    } else {
      state.restTime = Math.max(5, state.restTime + delta);
      if (!state.running && state.phase === "rest") state.secondsLeft = state.restTime;
    }
    saveConfig();
    render();
  });
});

el.exlistToggle.addEventListener("click", () => {
  const open = el.exlist.classList.toggle("open");
  el.exlistAddWrap.classList.toggle("open", open);
  el.exlistToggle.textContent = open ? "✎ OCULTAR EXERCÍCIOS" : "✎ EDITAR EXERCÍCIOS";
  if (open) renderExerciseList();
});

el.exlistAdd.addEventListener("click", () => {
  currentDay().exercises.push("Novo exercício");
  saveDays();
  renderExerciseList();
  render();
});

el.sessionEditBtn.addEventListener("click", () => {
  el.sessionInput.value = Math.round(state.sessionTotal / 60);
  el.sessionModal.classList.add("open");
});
el.sessionCancel.addEventListener("click", () => el.sessionModal.classList.remove("open"));
el.sessionConfirm.addEventListener("click", () => {
  const mins = Math.max(5, Math.min(180, parseInt(el.sessionInput.value, 10) || 60));
  state.sessionTotal = mins * 60;
  state.sessionLeft = state.sessionTotal;
  state.sessionEnded = false;
  saveConfig();
  el.sessionModal.classList.remove("open");
  render();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.running) requestWakeLock();
});

// ---------- PWA install ----------
let deferredPrompt;
const banner = document.getElementById("installBanner");
const installBtn = document.getElementById("installBtn");
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  banner.style.display = "flex";
});
installBtn.addEventListener("click", async () => {
  banner.style.display = "none";
  if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; }
});

// ---------- Service worker ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

// ---------- Init ----------
renderDayTabs();
render();
