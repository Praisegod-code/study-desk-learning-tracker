const SUPABASE_URL = "https://ddywvrihumxgoduxgblg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_bT5pMkNctrn6PruZese1Fw_WNUxqjZj";

type ProofMode = "writing" | "dictation" | "audio";

interface Task {
  id: string;
  user_id: string;
  title: string;
  completed: boolean;
  proof_mode: ProofMode | null;
  proof_text: string | null;
  proof_updated_at: string | null;
}

interface AuthUser {
  id: string;
  email?: string;
  user_metadata?: { display_name?: string; full_name?: string };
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
const googleSignInBtn = document.getElementById("google-signin-btn") as HTMLButtonElement;
const tabSignIn = document.getElementById("tab-signin") as HTMLButtonElement;
const tabSignUp = document.getElementById("tab-signup") as HTMLButtonElement;
const authForm = document.getElementById("auth-form") as HTMLFormElement;
const authName = document.getElementById("auth-name") as HTMLInputElement;
const authEmail = document.getElementById("auth-email") as HTMLInputElement;
const authPassword = document.getElementById("auth-password") as HTMLInputElement;
const authStatus = document.getElementById("auth-status") as HTMLParagraphElement;
const authSubmitBtn = document.getElementById("auth-submit-btn") as HTMLButtonElement;
const signOutBtn = document.getElementById("signout-btn") as HTMLButtonElement;

// Workspace elements
const profileAvatar = document.getElementById("profile-avatar") as HTMLDivElement;
const profileName = document.getElementById("profile-name") as HTMLSpanElement;
const xpCount = document.getElementById("xp-count") as HTMLSpanElement;
const form = document.getElementById("task-form") as HTMLFormElement;
const taskInput = document.getElementById("task-input") as HTMLInputElement;
const statRatio = document.getElementById("stat-ratio") as HTMLSpanElement;
const progressLabel = document.getElementById("progress-label") as HTMLSpanElement;
const progressFill = document.getElementById("progress-fill") as HTMLDivElement;
const sparkLayer = document.getElementById("spark-layer") as HTMLDivElement;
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
let modalTaskId: string | null = null;
let currentMode: ProofMode = "writing";
let lastMasteredId: string | null = null;

let recognizer: SpeechRecognizerLike | null = null;
let isRecognizing = false;
let audioRecorder: MediaRecorder | null = null;
let audioStream: MediaStream | null = null;
let audioChunks: BlobPart[] = [];
const sessionAudioUrls = new Map<string, string>();

// Spark burst on mastery
function fireSparks(pct: number): void {
  const origin = Math.min(Math.max(pct, 5), 98);
  for (let i = 0; i < 10; i++) {
    const spark = document.createElement("span");
    spark.className = "spark";
    spark.style.left = `${origin}%`;
    const angle = (Math.PI * 2 * i) / 10;
    const dist = 18 + Math.random() * 24;
    spark.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
    spark.style.setProperty("--ty", `${Math.sin(angle) * dist}px`);
    spark.style.background = i % 2 === 0 ? "#c8ff00" : "#8b5cf6";
    sparkLayer.appendChild(spark);
    setTimeout(() => spark.remove(), 650);
  }
}

// Auth
googleSignInBtn.addEventListener("click", async () => {
  authStatus.textContent = "Redirecting to Google...";
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.origin },
  });
  if (error) authStatus.textContent = error.message;
});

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
    if (error) { authStatus.textContent = error.message; return; }
    if (data.session?.user) await enterWorkspace(data.session.user);
    else authStatus.textContent = "Account created — confirm email or sign in.";
  } else {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) { authStatus.textContent = error.message; return; }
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
  if (currentUser?.id === user.id && !appWorkspace.hidden) return;
  currentUser = user;
  const name =
    user.user_metadata?.display_name ||
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "Learner";
  profileName.textContent = name;
  profileAvatar.textContent = name.charAt(0).toUpperCase();

  authScreen.hidden = true;
  appWorkspace.hidden = false;
  await fetchTasks();
}

async function fetchTasks(): Promise<void> {
  if (!currentUser) return;
  const { data, error } = await supabaseClient
    .from("study_tasks")
    .select("id, user_id, title, completed, proof_mode, proof_text, proof_updated_at")
    .order("created_at", { ascending: false });

  if (error) { console.error("Error loading tasks:", error); return; }
  tasks = (data || []) as Task[];
  render();
}

async function addTask(title: string): Promise<void> {
  if (!currentUser) return;
  const { data, error } = await supabaseClient
    .from("study_tasks")
    .insert({ user_id: currentUser.id, title, completed: false })
    .select("id, user_id, title, completed, proof_mode, proof_text, proof_updated_at")
    .single();

  if (error) { console.error("Error adding task:", error); return; }
  tasks.unshift(data as Task);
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
  lastMasteredId = next ? id : null;
  render();

  if (next) {
    const done = tasks.filter((t) => t.completed).length;
    const pct = tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100);
    fireSparks(pct);
  }
}

async function deleteTask(id: string): Promise<void> {
  const { error } = await supabaseClient.from("study_tasks").delete().eq("id", id);
  if (error) return;
  tasks = tasks.filter((t) => t.id !== id);
  render();
}

function render(): void {
  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  statRatio.textContent = `${done} / ${total} mastered`;
  progressLabel.textContent = `${pct}%`;
  xpCount.textContent = `${done * 25} XP`;
  progressFill.style.width = `${pct}%`;
  progressFill.classList.toggle("is-complete", total > 0 && pct === 100);

  const active = tasks.filter((t) => !t.completed);
  const mastered = tasks.filter((t) => t.completed);
  activeCountEl.textContent = String(active.length);
  doneCountEl.textContent = String(mastered.length);

  activeListEl.innerHTML = "";
  if (active.length === 0) {
    activeListEl.innerHTML = '<p class="col-empty">Queue clear. Drop a topic above to start.</p>';
  } else {
    active.forEach((t) => activeListEl.appendChild(createCard(t)));
  }

  doneListEl.innerHTML = "";
  if (mastered.length === 0) {
    doneListEl.innerHTML = '<p class="col-empty">Zero mastered yet. Crush your first card.</p>';
  } else {
    mastered.forEach((t) => doneListEl.appendChild(createCard(t)));
  }
  lastMasteredId = null;
}

function createCard(task: Task): HTMLElement {
  const card = document.createElement("article");
  card.className = `study-card${task.completed ? " is-done" : ""}${task.id === lastMasteredId ? " just-mastered" : ""}`;

  if (task.completed || task.proof_mode) {
    const top = document.createElement("div");
    top.className = "card-top";
    if (task.completed) {
      const db = document.createElement("span");
      db.className = "badge badge-done";
      db.textContent = "Mastered";
      top.appendChild(db);
    }
    if (task.proof_mode) {
      const pb = document.createElement("span");
      pb.className = "badge badge-proof";
      pb.textContent = task.proof_mode;
      top.appendChild(pb);
    }
    card.appendChild(top);
  }

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = task.title;
  card.appendChild(title);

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

  const prb = document.createElement("button");
  prb.type = "button";
  prb.className = "card-btn";
  prb.textContent = "Proof";
  prb.addEventListener("click", () => openProofModal(task.id));

  const dnb = document.createElement("button");
  dnb.type = "button";
  dnb.className = `card-btn${task.completed ? "" : " done-btn"}`;
  dnb.textContent = task.completed ? "Reopen" : "Mastered ✓";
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

// Proof Modal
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

function setMode(mode: ProofMode): void {
  stopDictation();
  stopAudioRecording();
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
  stopDictation();
  stopAudioRecording();
  proofModal.hidden = true;
  modalTaskId = null;
}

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
  await addTask(title);
  taskInput.value = "";
  taskInput.focus();
});

supabaseClient.auth.onAuthStateChange(
  async (_event: string, session: { user?: AuthUser } | null) => {
    if (session?.user) await enterWorkspace(session.user);
  }
);

(async () => {
  const { data } = await supabaseClient.auth.getSession();
  if (data.session?.user) await enterWorkspace(data.session.user);
})();