const SUPABASE_URL = "https://ddywvrihumxgoduxgblg.supabase.co/rest/v1/";
const SUPABASE_ANON_KEY = "sb_publishable_bT5pMkNctrn6PruZese1Fw_WNUxqjZj";

type Difficulty = "quick" | "deep";
type ProofMode = "writing" | "dictation" | "audio";

interface Task {
  id: string;
  user_id: string;
  title: string;
  topic: string;
  difficulty: Difficulty;
  completed: boolean;
  reminder_at: string | null;
  reminder_dismissed: boolean;
  proof_mode: ProofMode | null;
  proof_text: string | null;
  proof_updated_at: string | null;
}

interface AuthUser {
  id: string;
  email?: string;
  user_metadata?: { display_name?: string };
}

interface SpeechEventLike {
  results: {
    length: number;
    [index: number]: { length: number; [index: number]: { transcript: string } };
  };
}

interface SpeechRecognizerLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognizerLike;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabaseClient = (window as any).supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Auth elements
const authScreen = document.getElementById("auth-screen") as HTMLElement;
const appWorkspace = document.getElementById("app-workspace") as HTMLElement;
const tabSignIn = document.getElementById("tab-signin") as HTMLButtonElement;
const tabSignUp = document.getElementById("tab-signup") as HTMLButtonElement;
const authForm = document.getElementById("auth-form") as HTMLFormElement;
const authName = document.getElementById("auth-name") as HTMLInputElement;
const authEmail = document.getElementById("auth-email") as HTMLInputElement;
const authPassword = document.getElementById("auth-password") as HTMLInputElement;
const authStatus = document.getElementById("auth-status") as HTMLParagraphElement;
const authSubmitBtn = document.getElementById("auth-submit-btn") as HTMLButtonElement;
const signOutBtn = document.getElementById("signout-btn") as HTMLButtonElement;

const profileAvatar = document.getElementById("profile-avatar") as HTMLDivElement;
const profileName = document.getElementById("profile-name") as HTMLSpanElement;
const profileEmail = document.getElementById("profile-email") as HTMLSpanElement;

// Workspace elements
const form = document.getElementById("task-form") as HTMLFormElement;
const taskInput = document.getElementById("task-input") as HTMLInputElement;
const toggleDetailsBtn = document.getElementById("toggle-details-btn") as HTMLButtonElement;
const detailsPanel = document.getElementById("details-panel") as HTMLDivElement;
const topicInput = document.getElementById("topic-input") as HTMLInputElement;
const difficultySelect = document.getElementById("difficulty-select") as HTMLSelectElement;
const reminderEnabled = document.getElementById("reminder-enabled") as HTMLInputElement;
const reminderInput = document.getElementById("reminder-input") as HTMLInputElement;

const reminderBanner = document.getElementById("reminder-banner") as HTMLElement;
const statRatio = document.getElementById("stat-ratio") as HTMLSpanElement;
const progressLabel = document.getElementById("progress-label") as HTMLSpanElement;
const progressFill = document.getElementById("progress-fill") as HTMLDivElement;
const topicFiltersEl = document.getElementById("topic-filters") as HTMLDivElement;
const spotlightEl = document.getElementById("spotlight") as HTMLElement;
const activeListEl = document.getElementById("active-list") as HTMLDivElement;
const doneListEl = document.getElementById("done-list") as HTMLDivElement;
const activeCountEl = document.getElementById("active-count") as HTMLSpanElement;
const doneCountEl = document.getElementById("done-count") as HTMLSpanElement;

// Modal elements
const proofModal = document.getElementById("proof-modal") as HTMLDivElement;
const proofTaskTitle = document.getElementById("proof-task-title") as HTMLHeadingElement;
const closeProofBtn = document.getElementById("close-proof-btn") as HTMLButtonElement;
const modeTabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".mode-tab"));
const writingPanel = document.getElementById("writing-panel") as HTMLDivElement;
const writingInput = document.getElementById("writing-input") as HTMLTextAreaElement;
const dictationPanel = document.getElementById("dictation-panel") as HTMLDivElement;
const toggleDictationBtn = document.getElementById("toggle-dictation-btn") as HTMLButtonElement;
const dictationStatus = document.getElementById("dictation-status") as HTMLSpanElement;
const dictationInput = document.getElementById("dictation-input") as HTMLTextAreaElement;
const audioPanel = document.getElementById("audio-panel") as HTMLDivElement;
const recordAudioBtn = document.getElementById("record-audio-btn") as HTMLButtonElement;
const stopAudioBtn = document.getElementById("stop-audio-btn") as HTMLButtonElement;
const audioStatus = document.getElementById("audio-status") as HTMLSpanElement;
const audioPlayback = document.getElementById("audio-playback") as HTMLAudioElement;
const saveProofBtn = document.getElementById("save-proof-btn") as HTMLButtonElement;

let isSignUpMode = false;
let currentUser: AuthUser | null = null;
let tasks: Task[] = [];
let selectedTopic = "All";
let focusedTaskId: string | null = null;
let modalTaskId: string | null = null;
let currentMode: ProofMode = "writing";

let recognizer: SpeechRecognizerLike | null = null;
let isRecognizing = false;
let audioRecorder: MediaRecorder | null = null;
let audioStream: MediaStream | null = null;
let audioChunks: BlobPart[] = [];
const sessionAudioUrls = new Map<string, string>();

// Auth UI toggle
function setAuthMode(signUp: boolean): void {
  isSignUpMode = signUp;
  tabSignIn.classList.toggle("active", !signUp);
  tabSignUp.classList.toggle("active", signUp);
  authName.hidden = !signUp;
  authName.required = signUp;
  authSubmitBtn.textContent = signUp ? "Create profile" : "Sign in";
  authStatus.textContent = "";
}

tabSignIn.addEventListener("click", () => setAuthMode(false));
tabSignUp.addEventListener("click", () => setAuthMode(true));

authForm.addEventListener("submit", async (e: Event) => {
  e.preventDefault();
  authStatus.textContent = isSignUpMode ? "Creating profile..." : "Signing in...";

  const email = authEmail.value.trim();
  const password = authPassword.value;

  if (isSignUpMode) {
    const displayName = authName.value.trim() || email.split("@")[0];
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName } },
    });
    if (error) {
      authStatus.textContent = error.message;
      return;
    }
    if (data.session?.user) {
      await enterWorkspace(data.session.user);
    } else {
      authStatus.textContent = "Check your email to confirm your account, then sign in.";
    }
  } else {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) {
      authStatus.textContent = error.message;
      return;
    }
    await enterWorkspace(data.user);
  }
});

signOutBtn.addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  currentUser = null;
  tasks = [];
  authScreen.hidden = false;
  appWorkspace.hidden = true;
});

async function enterWorkspace(user: AuthUser): Promise<void> {
  currentUser = user;
  const name = user.user_metadata?.display_name || user.email?.split("@")[0] || "Learner";
  profileName.textContent = name;
  profileEmail.textContent = user.email || "";
  profileAvatar.textContent = name.charAt(0).toUpperCase();

  authScreen.hidden = true;
  appWorkspace.hidden = false;
  await fetchTasks();
}

async function fetchTasks(): Promise<void> {
  if (!currentUser) return;
  const { data, error } = await supabaseClient
    .from("study_tasks")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error loading tasks:", error);
    return;
  }
  tasks = (data || []) as Task[];
  render();
}

// CRUD via Supabase
async function addTask(
  title: string,
  topic: string,
  difficulty: Difficulty,
  reminderAt: string | null
): Promise<void> {
  if (!currentUser) return;
  const { data, error } = await supabaseClient
    .from("study_tasks")
    .insert({
      user_id: currentUser.id,
      title,
      topic: topic || "General",
      difficulty,
      completed: false,
      reminder_at: reminderAt,
      reminder_dismissed: false,
    })
    .select()
    .single();

  if (error) {
    console.error("Error adding task:", error);
    return;
  }
  const newTask = data as Task;
  tasks.unshift(newTask);
  if (!focusedTaskId) focusedTaskId = newTask.id;
  render();
}

async function toggleComplete(id: string): Promise<void> {
  const target = tasks.find((t) => t.id === id);
  if (!target) return;
  const next = !target.completed;

  const { error } = await supabaseClient
    .from("study_tasks")
    .update({ completed: next })
    .eq("id", id);

  if (error) return;
  target.completed = next;
  if (focusedTaskId === id) focusedTaskId = null;
  render();
}

async function deleteTask(id: string): Promise<void> {
  const { error } = await supabaseClient.from("study_tasks").delete().eq("id", id);
  if (error) return;
  tasks = tasks.filter((t) => t.id !== id);
  if (focusedTaskId === id) focusedTaskId = null;
  render();
}

// Speech & Audio helpers
function getSpeechCtor(): SpeechCtor | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition;
}

function stopDictation(): void {
  if (recognizer && isRecognizing) {
    try { recognizer.stop(); } catch { /* ignore */ }
  }
  isRecognizing = false;
  recognizer = null;
  toggleDictationBtn.textContent = "Start speaking";
}

function stopAudioRecording(): void {
  if (audioRecorder && audioRecorder.state !== "inactive") {
    try { audioRecorder.stop(); } catch { /* ignore */ }
  }
  if (audioStream) {
    audioStream.getTracks().forEach((t) => t.stop());
    audioStream = null;
  }
  recordAudioBtn.disabled = false;
  stopAudioBtn.disabled = true;
}

function cleanupModal(): void {
  stopDictation();
  stopAudioRecording();
}

function isReminderDue(task: Task): boolean {
  if (task.completed || task.reminder_dismissed || !task.reminder_at) return false;
  const ts = new Date(task.reminder_at).getTime();
  return !Number.isNaN(ts) && Date.now() >= ts;
}

function renderReminderBanner(): void {
  const due = tasks.find(isReminderDue);
  reminderBanner.innerHTML = "";
  if (!due) {
    reminderBanner.hidden = true;
    return;
  }

  reminderBanner.hidden = false;
  const copy = document.createElement("p");
  copy.className = "reminder-copy";
  copy.textContent = `Reminder: Have you started or finished "${due.title}"?`;

  const actions = document.createElement("div");
  actions.className = "reminder-actions";

  const doneBtn = document.createElement("button");
  doneBtn.type = "button";
  doneBtn.className = "btn-finish";
  doneBtn.textContent = "Mark done";
  doneBtn.addEventListener("click", () => toggleComplete(due.id));

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.className = "card-btn";
  dismissBtn.textContent = "Dismiss";
  dismissBtn.addEventListener("click", async () => {
    await supabaseClient.from("study_tasks").update({ reminder_dismissed: true }).eq("id", due.id);
    due.reminder_dismissed = true;
    render();
  });

  actions.append(doneBtn, dismissBtn);
  reminderBanner.append(copy, actions);
}

function render(): void {
  renderReminderBanner();

  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  statRatio.textContent = `${done} / ${total}`;
  progressLabel.textContent = `${pct}% mastered`;
  progressFill.style.width = `${pct}%`;

  const topics = Array.from(new Set(tasks.map((t) => t.topic))).sort();
  if (selectedTopic !== "All" && !topics.includes(selectedTopic)) selectedTopic = "All";
  topicFiltersEl.innerHTML = "";
  ["All", ...topics].forEach((topic) => {
    const count = topic === "All" ? tasks.length : tasks.filter((t) => t.topic === topic).length;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `topic-chip${selectedTopic === topic ? " active" : ""}`;
    btn.textContent = `${topic} (${count})`;
    btn.addEventListener("click", () => {
      selectedTopic = topic;
      render();
    });
    topicFiltersEl.appendChild(btn);
  });

  const activeAll = tasks.filter((t) => !t.completed);
  const focus = activeAll.find((t) => t.id === focusedTaskId) ?? activeAll[0] ?? null;

  spotlightEl.innerHTML = "";
  if (!focus) {
    spotlightEl.className = "spotlight spotlight-empty";
    spotlightEl.innerHTML = '<p class="spotlight-title">Nothing pinned yet — add a card on the left.</p>';
  } else {
    spotlightEl.className = "spotlight";
    const info = document.createElement("div");
    info.innerHTML = `<p class="spotlight-eyebrow">Currently Studying</p>`;
    const t = document.createElement("p");
    t.className = "spotlight-title";
    t.textContent = focus.title;
    info.appendChild(t);

    const actions = document.createElement("div");
    actions.className = "spotlight-actions";
    const pb = document.createElement("button");
    pb.type = "button";
    pb.className = "card-btn";
    pb.textContent = "Proof";
    pb.addEventListener("click", () => openProofModal(focus.id));
    const db = document.createElement("button");
    db.type = "button";
    db.className = "btn-finish";
    db.textContent = "Mark done";
    db.addEventListener("click", () => toggleComplete(focus.id));
    actions.append(pb, db);
    spotlightEl.append(info, actions);
  }

  const filtered = selectedTopic === "All" ? tasks : tasks.filter((t) => t.topic === selectedTopic);
  const active = filtered.filter((t) => !t.completed);
  const mastered = filtered.filter((t) => t.completed);
  activeCountEl.textContent = String(active.length);
  doneCountEl.textContent = String(mastered.length);

  activeListEl.innerHTML = "";
  if (active.length === 0) {
    activeListEl.innerHTML = '<p class="col-empty">No cards here.</p>';
  } else {
    active.forEach((t) => activeListEl.appendChild(createCard(t, focus?.id === t.id)));
  }

  doneListEl.innerHTML = "";
  if (mastered.length === 0) {
    doneListEl.innerHTML = '<p class="col-empty">Mastered cards land here.</p>';
  } else {
    mastered.forEach((t) => doneListEl.appendChild(createCard(t, false)));
  }
}

function createCard(task: Task, isFocused: boolean): HTMLElement {
  const card = document.createElement("article");
  card.className = `study-card${task.completed ? " is-done" : ""}${isFocused ? " is-focused" : ""}`;

  const top = document.createElement("div");
  top.className = "card-top";
  const tb = document.createElement("span");
  tb.className = "badge badge-topic";
  tb.textContent = task.topic;
  const db = document.createElement("span");
  db.className = `badge ${task.difficulty === "deep" ? "badge-deep" : "badge-quick"}`;
  db.textContent = task.difficulty === "deep" ? "Deep" : "Quick";
  top.append(tb, db);

  if (task.reminder_at && !task.completed) {
    const rb = document.createElement("span");
    rb.className = "badge badge-reminder";
    rb.textContent = new Date(task.reminder_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    top.appendChild(rb);
  }
  if (task.proof_mode) {
    const pb = document.createElement("span");
    pb.className = "badge badge-proof";
    pb.textContent = task.proof_mode;
    top.appendChild(pb);
  }

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = task.title;
  card.append(top, title);

  if (task.proof_text) {
    const prev = document.createElement("p");
    prev.className = "card-proof-preview";
    prev.textContent = task.proof_text;
    card.appendChild(prev);
  }

  const audioUrl = sessionAudioUrls.get(task.id);
  if (audioUrl) {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = audioUrl;
    audio.className = "card-audio";
    card.appendChild(audio);
  }

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const group = document.createElement("div");
  group.className = "action-group";

  if (!task.completed) {
    const fb = document.createElement("button");
    fb.type = "button";
    fb.className = "card-btn";
    fb.textContent = isFocused ? "Pinned" : "Focus";
    fb.addEventListener("click", () => { focusedTaskId = task.id; render(); });
    group.appendChild(fb);
  }

  const prb = document.createElement("button");
  prb.type = "button";
  prb.className = "card-btn";
  prb.textContent = "Proof";
  prb.addEventListener("click", () => openProofModal(task.id));

  const dnb = document.createElement("button");
  dnb.type = "button";
  dnb.className = "card-btn";
  dnb.textContent = task.completed ? "Move back" : "Done";
  dnb.addEventListener("click", () => toggleComplete(task.id));
  group.append(prb, dnb);

  const del = document.createElement("button");
  del.type = "button";
  del.className = "card-btn delete-btn";
  del.textContent = "Delete";
  del.addEventListener("click", () => deleteTask(task.id));

  actions.append(group, del);
  card.appendChild(actions);
  return card;
}

function setMode(mode: ProofMode): void {
  cleanupModal();
  currentMode = mode;
  modeTabs.forEach((t) => t.classList.toggle("active", t.dataset.mode === mode));
  writingPanel.hidden = mode !== "writing";
  dictationPanel.hidden = mode !== "dictation";
  audioPanel.hidden = mode !== "audio";

  if (mode === "audio" && modalTaskId) {
    const existing = sessionAudioUrls.get(modalTaskId);
    audioPlayback.hidden = !existing;
    if (existing) audioPlayback.src = existing;
  }
}

function openProofModal(taskId: string): void {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;
  modalTaskId = taskId;
  proofTaskTitle.textContent = task.title;
  const mode: ProofMode = task.proof_mode ?? "writing";
  writingInput.value = mode === "writing" ? (task.proof_text ?? "") : "";
  dictationInput.value = mode === "dictation" ? (task.proof_text ?? "") : "";
  proofModal.hidden = false;
  setMode(mode);
}

function closeProofModal(): void {
  cleanupModal();
  proofModal.hidden = true;
  modalTaskId = null;
}

toggleDetailsBtn.addEventListener("click", () => {
  const expanded = toggleDetailsBtn.getAttribute("aria-expanded") === "true";
  toggleDetailsBtn.setAttribute("aria-expanded", String(!expanded));
  detailsPanel.hidden = expanded;
});

reminderEnabled.addEventListener("change", () => {
  reminderInput.disabled = !reminderEnabled.checked;
  if (!reminderEnabled.checked) reminderInput.value = "";
});

toggleDictationBtn.addEventListener("click", () => {
  if (isRecognizing) { stopDictation(); dictationStatus.textContent = "Stopped."; return; }
  const Ctor = getSpeechCtor();
  if (!Ctor) { dictationStatus.textContent = "STT unsupported here."; return; }
  const seed = dictationInput.value.trim();
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = true;
  rec.onresult = (e: SpeechEventLike) => {
    let spoken = "";
    for (let i = 0; i < e.results.length; i++) spoken += e.results[i][0].transcript;
    dictationInput.value = seed ? `${seed} ${spoken.trim()}` : spoken.trim();
  };
  rec.onerror = () => { dictationStatus.textContent = "Mic blocked or no speech."; };
  rec.onend = () => { isRecognizing = false; toggleDictationBtn.textContent = "Start speaking"; };
  recognizer = rec;
  isRecognizing = true;
  toggleDictationBtn.textContent = "Stop speaking";
  dictationStatus.textContent = "Listening...";
  rec.start();
});

recordAudioBtn.addEventListener("click", async () => {
  if (!modalTaskId) return;
  try {
    audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    audioRecorder = new MediaRecorder(audioStream);
    audioRecorder.ondataavailable = (e: BlobEvent) => { if (e.data.size > 0) audioChunks.push(e.data); };
    audioRecorder.onstop = () => {
      const url = URL.createObjectURL(new Blob(audioChunks, { type: "audio/webm" }));
      if (modalTaskId) sessionAudioUrls.set(modalTaskId, url);
      audioPlayback.src = url;
      audioPlayback.hidden = false;
      audioStatus.textContent = "Audio ready to play back.";
    };
    audioRecorder.start();
    recordAudioBtn.disabled = true;
    stopAudioBtn.disabled = false;
    audioStatus.textContent = "Recording...";
  } catch {
    audioStatus.textContent = "Mic permission blocked.";
  }
});

stopAudioBtn.addEventListener("click", stopAudioRecording);
modeTabs.forEach((tab) => tab.addEventListener("click", () => setMode(tab.dataset.mode as ProofMode)));
closeProofBtn.addEventListener("click", closeProofModal);
proofModal.addEventListener("click", (e) => { if (e.target === proofModal) closeProofModal(); });

saveProofBtn.addEventListener("click", async () => {
  if (!modalTaskId) return;
  const text =
    currentMode === "writing"
      ? writingInput.value.trim()
      : currentMode === "dictation"
        ? dictationInput.value.trim()
        : sessionAudioUrls.has(modalTaskId)
          ? "Voice note attached"
          : "";

  const now = new Date().toISOString();
  const { error } = await supabaseClient
    .from("study_tasks")
    .update({ proof_mode: currentMode, proof_text: text, proof_updated_at: now })
    .eq("id", modalTaskId);

  if (!error) {
    const t = tasks.find((x) => x.id === modalTaskId);
    if (t) {
      t.proof_mode = currentMode;
      t.proof_text = text;
      t.proof_updated_at = now;
    }
    render();
  }
  closeProofModal();
});

form.addEventListener("submit", async (e: Event) => {
  e.preventDefault();
  const title = taskInput.value.trim();
  if (!title) return;
  const reminderAt = reminderEnabled.checked && reminderInput.value ? reminderInput.value : null;
  await addTask(title, topicInput.value.trim(), difficultySelect.value as Difficulty, reminderAt);
  taskInput.value = "";
  topicInput.value = "";
  reminderEnabled.checked = false;
  reminderInput.value = "";
  reminderInput.disabled = true;
  taskInput.focus();
});

// Boot: check existing session
(async () => {
  const { data } = await supabaseClient.auth.getSession();
  if (data.session?.user) {
    await enterWorkspace(data.session.user);
  }
})();

setInterval(renderReminderBanner, 30000);