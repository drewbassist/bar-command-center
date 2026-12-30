const recommendedReviewIntervals = [3, 5, 7, 14, 21];
let reviewIntervals = [...recommendedReviewIntervals];

const SUPABASE_URL = "https://rudhrifkjhretilqdncy.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_TGTjuqPmo8AOx_P2OpxnOw_NGT-1Z9l";

let supabaseClient = null;
let dailyTraining = null;
let basickAnswers = {};
// Independent review progress; legacy answer/archive checks remain intact.
let basickCycleChecks = {};
let basickColumnRotation = {};
let currentUser = null;
let cloudSaveTimer = null;
let appControlsReady = false;

let subjects = [];
let essaySources = [];
let mcqSources = [];
let flashcardSources = [];

let baseSubjects = [];
let baseEssaySources = [];
let baseMcqSources = [];
let baseFlashcardSources = [];

let customSubjects = [];
let customEssaySources = [];
let customMcqSources = [];
let customFlashcardSources = [];

let studyGoals = {};
let studyCycle = [];
let studyModes = {};
let currentStudyMode = "full";

let essays = [];
let mcqs = [];
let mcqChecklist = {};
let mcqRatings = {};
let flashcards = [];
let flashcardsPlus = loadLocalData('bcc_flashcards_plus', []);
let lectures = [];
let reviews = [];
let sessionHistory = [];
let currentSession = 1;
let editingEntry = null;
let essayGrid = {};
let barCycleRotation = {};
let modelEssayTitles = {};

const studyLogActivityIds = [
  "live_lectures",
  "archived_lectures",
  "chat_sessions",
  "study_groups",
  "case_readings",
  "outline_prep",
  "essay_prep",
  "other"
];

let studyLog = createEmptyStudyLog();

document.addEventListener("DOMContentLoaded", init);

async function init() {
  initializeSupabase();
  setupAuthControls();
  await loadData();
  setupAppControlsOnce();
  renderAll();

  const { data, error } = await supabaseClient.auth.getSession();

  if (error) {
    setAuthMessage(error.message);
    showSignedOutState();
  } else if (data.session) {
    await openSignedInApp(data.session.user);
  } else {
    showSignedOutState();
  }

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      currentUser = null;
      showSignedOutState();
      return;
    }

    if (event === "SIGNED_IN" && session.user?.id !== currentUser?.id) {
      window.setTimeout(() => openSignedInApp(session.user), 0);
    }
  });
}

async function loadData() {
  baseSubjects = await loadJson("subjects.json", []);
  baseEssaySources = await loadJson("essaySources.json", []);
  baseMcqSources = await loadJson("mcqSources.json", []);
  baseFlashcardSources = await loadJson("flashcardSources.json", []);

  customSubjects = normalizeCustomSubjects(
    loadLocalData("bcc_custom_subjects", [])
  );
  customEssaySources = normalizeCustomSourceList(
    loadLocalData("bcc_custom_essay_sources", [])
  );
  customMcqSources = normalizeCustomSourceList(
    loadLocalData("bcc_custom_mcq_sources", [])
  );
  customFlashcardSources = normalizeCustomSourceList(
    loadLocalData("bcc_custom_flashcard_sources", [])
  );

  rebuildCustomizableLists();

  studyGoals = {
    ...await loadJson("studyGoals.json", {}),
    ...loadLocalData("bcc_study_goals", {})
  };
  studyCycle = await loadJson("studyCycle.json", []);
  studyModes = await loadJson("studyModes.json", {});
  currentStudyMode = getUserLocalItem("bcc_study_mode") || "full";

  essays = loadLocalData("bcc_essays", await loadJson("essays.json", []));
  mcqs = loadLocalData("bcc_mcqs", await loadJson("mcqs.json", []));
  mcqChecklist = normalizeMcqChecklist(loadLocalData("bcc_mcq_checklist", {}));
  mcqRatings = normalizeMcqRatings(loadLocalData("bcc_mcq_ratings", {}));
  flashcards = loadLocalData("bcc_flashcards", await loadJson("flashcards.json", []));
  lectures = loadLocalData("bcc_lectures", []);
  reviews = loadLocalData("bcc_reviews", await loadJson("reviews.json", []));
  sessionHistory = loadLocalData("bcc_session_history", []);
  reviewIntervals = normalizeReviewIntervals(
    loadLocalData("bcc_review_intervals", recommendedReviewIntervals)
  );
  studyLog = normalizeStudyLog(loadLocalData("bcc_study_log", createEmptyStudyLog()));
  essayGrid = normalizeEssayGrid(loadLocalData("bcc_essay_grid", {}));
  dailyTraining = loadLocalData("bcc_daily_training", null);
  basickAnswers = loadLocalData("bcc_basick_answers", {});
  basickCycleChecks = normalizeBasickCycleChecks(loadLocalData("bcc_basick_cycle_checks_18", {}));
  basickColumnRotation = loadLocalData("bcc_basick_column_rotation", {});
  barCycleRotation = normalizeBarCycleRotation(loadLocalData("bcc_bar_cycle_rotation", {}));
  modelEssayTitles = loadLocalData("bcc_model_essay_titles", {});

  migrateLegacyReviewSchedule();
  normalizeReviewMetrics();

  currentSession = Number(getUserLocalItem("bcc_current_session") || "1");

  if (!Number.isFinite(currentSession) || currentSession < 1) {
    currentSession = 1;
  }

  if (studyCycle.length > 0 && currentSession > studyCycle.length) {
    currentSession = 1;
  }
}

async function loadJson(path, fallback) {
  try {
    const response = await fetch(path);

    if (!response.ok) {
      console.warn(`Could not load ${path}`);
      return fallback;
    }

    return await response.json();
  } catch (error) {
    console.warn(`Error loading ${path}`, error);
    return fallback;
  }
}

function userStorageKey(key) {
  return currentUser?.id ? `${key}::${currentUser.id}` : key;
}

function getUserLocalItem(key) {
  return localStorage.getItem(userStorageKey(key));
}

function setUserLocalItem(key, value) {
  localStorage.setItem(userStorageKey(key), value);
}

function removeUserLocalItem(key) {
  localStorage.removeItem(userStorageKey(key));
}

function loadLocalData(key, fallback) {
  try {
    const saved = getUserLocalItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch (error) {
    return fallback;
  }
}

function saveData() {
  saveLocalData();
  scheduleCloudSave();
}

function saveLocalData() {
  setUserLocalItem("bcc_essays", JSON.stringify(essays));
  setUserLocalItem("bcc_mcqs", JSON.stringify(mcqs));
  setUserLocalItem("bcc_mcq_checklist", JSON.stringify(mcqChecklist));
  setUserLocalItem("bcc_mcq_ratings", JSON.stringify(mcqRatings));
  setUserLocalItem("bcc_flashcards", JSON.stringify(flashcards));
  setUserLocalItem("bcc_flashcards_plus", JSON.stringify(flashcardsPlus));
  setUserLocalItem("bcc_lectures", JSON.stringify(lectures));
  setUserLocalItem("bcc_reviews", JSON.stringify(reviews));
  setUserLocalItem("bcc_session_history", JSON.stringify(sessionHistory));
  setUserLocalItem("bcc_current_session", String(currentSession));
  setUserLocalItem("bcc_study_mode", currentStudyMode);
  setUserLocalItem("bcc_study_log", JSON.stringify(studyLog));
  setUserLocalItem("bcc_essay_grid", JSON.stringify(essayGrid));
  setUserLocalItem("bcc_daily_training", JSON.stringify(dailyTraining));
  setUserLocalItem("bcc_basick_answers", JSON.stringify(basickAnswers));
  setUserLocalItem("bcc_basick_cycle_checks_18", JSON.stringify(basickCycleChecks));
  setUserLocalItem("bcc_basick_column_rotation", JSON.stringify(basickColumnRotation));
  setUserLocalItem("bcc_bar_cycle_rotation", JSON.stringify(barCycleRotation));
  setUserLocalItem("bcc_model_essay_titles", JSON.stringify(modelEssayTitles));
  setUserLocalItem("bcc_review_intervals", JSON.stringify(reviewIntervals));
  setUserLocalItem("bcc_custom_subjects", JSON.stringify(customSubjects));
  setUserLocalItem("bcc_custom_essay_sources", JSON.stringify(customEssaySources));
  setUserLocalItem("bcc_custom_mcq_sources", JSON.stringify(customMcqSources));
  setUserLocalItem("bcc_custom_flashcard_sources", JSON.stringify(customFlashcardSources));
  setUserLocalItem("bcc_study_goals", JSON.stringify(studyGoals));
}

function getCompleteBarOSData() {
  return {
    version: 1,
    essays,
    mcqs,
    mcqChecklist,
    mcqRatings,
    flashcards,
    lectures,
    reviews,
    sessionHistory,
    currentSession,
    currentStudyMode,
    studyLog,
    essayGrid,
    dailyTraining,
    basickAnswers,
    basickCycleChecks,
    basickColumnRotation,
    barCycleRotation,
    modelEssayTitles,
    reviewIntervals,
    customSubjects,
    customEssaySources,
    customMcqSources,
    customFlashcardSources,
    studyGoals
  };
}

function applyCompleteBarOSData(data) {
  essays = Array.isArray(data?.essays) ? data.essays : [];
  mcqs = Array.isArray(data?.mcqs) ? data.mcqs : [];
  mcqChecklist = normalizeMcqChecklist(data?.mcqChecklist || mcqChecklist);
  mcqRatings = normalizeMcqRatings(data?.mcqRatings || mcqRatings);
  flashcards = Array.isArray(data?.flashcards) ? data.flashcards : [];
  lectures = Array.isArray(data?.lectures) ? data.lectures : [];
  reviews = Array.isArray(data?.reviews) ? data.reviews : [];
  sessionHistory = Array.isArray(data?.sessionHistory) ? data.sessionHistory : [];
  currentSession = Number(data?.currentSession || 1);
  currentStudyMode = data?.currentStudyMode || currentStudyMode || "full";
  studyLog = normalizeStudyLog(data?.studyLog);
  essayGrid = normalizeEssayGrid(data?.essayGrid);
  dailyTraining = data?.dailyTraining || dailyTraining;
  basickAnswers = data?.basickAnswers && typeof data.basickAnswers === "object" ? data.basickAnswers : {};
  basickCycleChecks = mergeBasickCycleChecks(basickCycleChecks, data?.basickCycleChecks);
  basickColumnRotation = data?.basickColumnRotation && typeof data.basickColumnRotation === "object" ? data.basickColumnRotation : {};
  barCycleRotation = normalizeBarCycleRotation(data?.barCycleRotation);
  modelEssayTitles = data?.modelEssayTitles && typeof data.modelEssayTitles === "object" ? data.modelEssayTitles : {};
  reviewIntervals = normalizeReviewIntervals(
    data?.reviewIntervals || recommendedReviewIntervals
  );

  migrateLegacyReviewSchedule();

  customSubjects = normalizeCustomSubjects(data?.customSubjects || []);
  customEssaySources = normalizeCustomSourceList(data?.customEssaySources || []);
  customMcqSources = normalizeCustomSourceList(data?.customMcqSources || []);
  customFlashcardSources = normalizeCustomSourceList(data?.customFlashcardSources || []);
  rebuildCustomizableLists();

  normalizeReviewMetrics();

  studyGoals = {
    ...studyGoals,
    ...(data?.studyGoals && typeof data.studyGoals === "object" ? data.studyGoals : {})
  };

  if (!Number.isFinite(currentSession) || currentSession < 1) {
    currentSession = 1;
  }
}

function scheduleCloudSave() {
  if (!currentUser || !supabaseClient) return;

  setCloudStatus("Saving to cloud…", "saving");
  window.clearTimeout(cloudSaveTimer);
  cloudSaveTimer = window.setTimeout(saveCloudData, 350);
}

async function saveCloudData() {
  if (!currentUser || !supabaseClient) return;

  const payload = {
    user_id: currentUser.id,
    data: getCompleteBarOSData(),
    updated_at: new Date().toISOString()
  };

  const { error } = await supabaseClient
    .from("baros_data")
    .upsert(payload, { onConflict: "user_id" });

  if (error) {
    console.error("Cloud save failed:", error);
    setCloudStatus("Saved locally · Cloud save failed", "error");
    return;
  }

  setCloudStatus(`Cloud saved ${formatTime(new Date())}`, "saved");
}

async function loadCloudData() {
  if (!currentUser || !supabaseClient) return;

  setCloudStatus("Loading cloud data…", "saving");

  const { data, error } = await supabaseClient
    .from("baros_data")
    .select("data, updated_at")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (error) {
    console.error("Cloud load failed:", error);
    setCloudStatus("Using local data · Cloud unavailable", "error");
    return;
  }

  if (data?.data) {
    applyCompleteBarOSData(data.data);
    const remoteCycles = normalizeBasickCycleChecks(data.data.basickCycleChecks);
    const localCyclesAhead = Object.entries(basickCycleChecks).some(([key, entry]) =>
      !remoteCycles[key] || remoteCycles[key].updatedAt < entry.updatedAt ||
      remoteCycles[key].checked !== entry.checked);
    window.barosActivateJuly2000?.();
    window.barosActivateFeb2005?.();
    window.barosActivateFeb1996?.();
    window.barosActivateFeb1987?.();
    saveLocalData();
    setCloudStatus(
      data.updated_at
        ? `Cloud loaded · Saved ${formatDateTime(data.updated_at)}`
        : "Cloud loaded",
      "saved"
    );
    if (localCyclesAhead) scheduleCloudSave();
    return;
  }

  window.barosActivateFeb1996?.();
    window.barosActivateFeb1987?.();
  await saveCloudData();
}

function initializeSupabase() {
  if (!window.supabase?.createClient) {
    throw new Error("Supabase client library did not load.");
  }

  supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );
}

function setupAuthControls() {
  const authForm = document.getElementById("auth-form");
  const createAccountButton = document.getElementById("create-account-button");
  const signOutButton = document.getElementById("sign-out-button");
  const settingsSignOutButton = document.getElementById("settings-sign-out-button");

  if (authForm) {
    authForm.addEventListener("submit", handleSignIn);
  }

  if (createAccountButton) {
    createAccountButton.addEventListener("click", handleCreateAccount);
  }

  if (signOutButton) {
    signOutButton.addEventListener("click", handleSignOut);
  }

  if (settingsSignOutButton) {
    settingsSignOutButton.addEventListener("click", handleSignOut);
  }
}

function setupAppControlsOnce() {
  if (appControlsReady) return;

  setupNavigation();
  setupViewJumpButtons();
  setupRatingDropdowns();
  populateSubjectDropdowns();
  populateSourceDropdowns();
  setupForms();
  setupSessionButton();
  setupStudyModeSelector();
  setupBackupButtons();
  setupStudyLog();
  setupReviewFrequencyControls();
  setupCustomizationControls();
  setupSettingsControls();
  setupBarCycleRotation();
appControlsReady = true;
}

async function handleSignIn(event) {
  event.preventDefault();

  const email = getValue("auth-email");
  const password = getValue("auth-password");

  setAuthMessage("Signing in…", false);

  const { error } = await supabaseClient.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    setAuthMessage(error.message);
  }
}

async function handleCreateAccount() {
  const email = getValue("auth-email");
  const password = getValue("auth-password");

  if (!email || !password) {
    setAuthMessage("Enter an email and password first.");
    return;
  }

  setAuthMessage("Creating account…", false);

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password
  });

  if (error) {
    setAuthMessage(error.message);
    return;
  }

  if (data.session) {
    setAuthMessage("Account created.", false);
  } else {
    setAuthMessage("Account created. Check your email to confirm it, then sign in.", false);
  }
}

async function handleSignOut() {
  window.clearTimeout(cloudSaveTimer);
  await saveCloudData();
  await supabaseClient.auth.signOut();
}

async function openSignedInApp(user) {
  if (!user) return;

  currentUser = user;
  setAuthMessage("", false);
  setText("signed-in-email", user.email || "");
  showSignedInState();

  // Reload browser state in the namespace for this authenticated account.
  // A brand-new account therefore starts from the empty bundled defaults.
  await loadData();
  refreshBarMcqChecklistForCurrentUser();
  await loadCloudData();
  renderAll();
  window.activateBccView?.(getUserLocalItem("bcc_active_view") || "daily-training");
}

function showSignedInState() {
  const authScreen = document.getElementById("auth-screen");
  const appShell = document.getElementById("app-shell");
  const cloudControls = document.getElementById("cloud-controls");

  if (authScreen) authScreen.hidden = true;
  if (appShell) appShell.hidden = false;
  if (cloudControls) cloudControls.hidden = false;
}

function showSignedOutState() {
  const authScreen = document.getElementById("auth-screen");
  const appShell = document.getElementById("app-shell");
  const cloudControls = document.getElementById("cloud-controls");

  if (authScreen) authScreen.hidden = false;
  if (appShell) appShell.hidden = true;
  if (cloudControls) cloudControls.hidden = true;
}

function setAuthMessage(message, isError = true) {
  const element = document.getElementById("auth-message");
  if (!element) return;

  element.textContent = message || "";
  element.style.color = isError ? "#9a1c1c" : "#555555";
}

function setCloudStatus(message, state = "") {
  const element = document.getElementById("cloud-save-status");
  if (!element) return;

  element.textContent = message;
  element.dataset.state = state;
}

function formatTime(date) {
  return date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  });
}

function formatDateTime(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function setupNavigation() {
  // Mute legacy training UI without deleting its records or controls.
  const legacyTraining = document.getElementById("struggle-training");
  if (legacyTraining) legacyTraining.style.setProperty("display", "none", "important");

  const buttons = document.querySelectorAll(".bcc-nav-button");
  const views = document.querySelectorAll(".bcc-view");

  // Keep all existing data and pages intact; display only the two study tabs.
  const visibleViews = new Set(["essay-grid", "mcqs", "civil-procedure", "daily-training", "essay-workflow-guide", "curriculum"]);
  buttons.forEach((button) => {
    button.style.display = visibleViews.has(button.dataset.view) ? "" : "none";
  });

  window.activateBccView = function (viewId) {
    if (!visibleViews.has(viewId)) viewId = "daily-training";
    const targetView = document.getElementById(viewId);
    if (!targetView) return;

    buttons.forEach((button) => {
      button.classList.toggle("active", button.dataset.view === viewId);
    });

    views.forEach((view) => {
      view.classList.toggle("active", view.id === viewId);
    });

    setUserLocalItem("bcc_active_view", viewId);
    if (viewId === "daily-training") window.renderDailyTraining?.();
    if (viewId === "curriculum") window.renderCurriculum?.();
  };

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      window.activateBccView(button.dataset.view);
    });
  });

  const savedView = getUserLocalItem("bcc_active_view");
  window.activateBccView(visibleViews.has(savedView) && document.getElementById(savedView) ? savedView : "daily-training");
}

function setupViewJumpButtons() {
  const jumpButtons = document.querySelectorAll("[data-view-jump]");

  jumpButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (window.activateBccView) {
        window.activateBccView(button.dataset.viewJump);
      }
    });
  });
}

function setupSessionButton() {
  const button = document.getElementById("complete-session-button");
  if (!button) return;

  button.addEventListener("click", completeCurrentSession);
}

function setupStudyModeSelector() {
  const selector = document.getElementById("study-mode-select");
  if (!selector) return;

  selector.innerHTML = "";

  Object.entries(studyModes).forEach(([modeId, mode]) => {
    const option = document.createElement("option");
    option.value = modeId;
    option.textContent = mode.label || capitalize(modeId);
    selector.appendChild(option);
  });

  if (!studyModes[currentStudyMode]) {
    currentStudyMode = Object.keys(studyModes)[0] || "full";
  }

  selector.value = currentStudyMode;

  selector.addEventListener("change", () => {
    currentStudyMode = selector.value;
    saveData();
    renderAll();
  });
}

function completeCurrentSession() {
  const sessionInfo = getCurrentSessionInfo();

  sessionHistory.push({
    id: createId("session"),
    sessionNumber: sessionInfo.sessionNumber,
    completedDate: todayString(),
    subjects: sessionInfo.sessionPlan.subjects,
    essaysTarget: getEssayGoal(),
    mcqsTarget: getMcqGoal(),
    flashcardsTarget: getFlashcardGoal(),
    lecturesTarget: getLectureGoal()
  });

  currentSession += 1;

  if (studyCycle.length > 0 && currentSession > studyCycle.length) {
    currentSession = 1;
  }

  saveData();
  renderAll();
}

function setupRatingDropdowns() {
  populateNumberDropdown("essay-rating", 1, 10);
  populateNumberDropdown("mcq-rating", 1, 10);
  populateNumberDropdown("flashcard-rating", 1, 10);
  populateNumberDropdown("lecture-rating", 1, 10);
}

function populateNumberDropdown(id, min, max) {
  const dropdown = document.getElementById(id);
  if (!dropdown) return;

  dropdown.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Rating";
  placeholder.disabled = true;
  placeholder.selected = true;
  dropdown.appendChild(placeholder);

  for (let i = min; i <= max; i++) {
    const option = document.createElement("option");
    option.value = String(i);
    option.textContent = String(i);
    dropdown.appendChild(option);
  }

  dropdown.value = "";
}

function populateSubjectDropdowns() {
  populateSubjectDropdown("essay-subject");
  populateSubjectDropdown("mcq-subject");
  populateSubjectDropdown("flashcard-subject");
  populateSubjectDropdown("flashcardsplus-subject");
  populateSubjectDropdown("lecture-subject");
}

function populateSubjectDropdown(id) {
  const dropdown = document.getElementById(id);
  if (!dropdown) return;

  dropdown.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select Subject";
  placeholder.disabled = true;
  placeholder.selected = true;
  dropdown.appendChild(placeholder);

  subjects.forEach((subject) => {
    const option = document.createElement("option");
    option.value = subject.id;
    option.textContent = subject.name;
    dropdown.appendChild(option);
  });
}
function populateSourceDropdowns() {
  populateDropdown("essay-source", essaySources);
  populateDropdown("mcq-source", mcqSources);
  populateDropdown("flashcard-source", flashcardSources);
}

function populateDropdown(id, items) {
  const dropdown = document.getElementById(id);
  if (!dropdown) return;

  dropdown.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.disabled = true;
  placeholder.selected = true;

  if (id.includes("source")) {
    placeholder.textContent = "Select Source";
  } else if (id.includes("rating")) {
    placeholder.textContent = "Rating";
  } else {
    placeholder.textContent = "Select";
  }

  dropdown.appendChild(placeholder);

  items.forEach((item) => {
    const option = document.createElement("option");
    option.value = item;
    option.textContent = item;
    dropdown.appendChild(option);
  });
}


function normalizeCustomSubjects(value) {
  if (!Array.isArray(value)) return [];

  const seenIds = new Set();
  const seenNames = new Set();

  return value
    .map((item) => {
      if (typeof item === "string") {
        return {
          id: createCustomSubjectId(item),
          name: item.trim()
        };
      }

      return {
        id: String(item?.id || createCustomSubjectId(item?.name || "")),
        name: String(item?.name || "").trim()
      };
    })
    .filter((item) => {
      const normalizedName = item.name.toLowerCase();

      if (!item.name || seenIds.has(item.id) || seenNames.has(normalizedName)) {
        return false;
      }

      seenIds.add(item.id);
      seenNames.add(normalizedName);
      return true;
    });
}

function normalizeCustomSourceList(value) {
  if (!Array.isArray(value)) return [];

  const seen = new Set();

  return value
    .map((item) => String(item || "").trim())
    .filter((item) => {
      const key = item.toLowerCase();

      if (!item || seen.has(key)) return false;

      seen.add(key);
      return true;
    });
}

function createCustomSubjectId(name) {
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return `custom_${slug || createId("subject")}`;
}

function mergeSubjects(baseItems, customItems) {
  const result = [];
  const seen = new Set();

  [...baseItems, ...customItems].forEach((item) => {
    const id = String(item?.id || "");
    const name = String(item?.name || "").trim();
    const key = name.toLowerCase();

    if (!id || !name || seen.has(key)) return;

    seen.add(key);
    result.push({ id, name });
  });

  return result;
}

function mergeSourceLists(baseItems, customItems) {
  const result = [];
  const seen = new Set();

  [...baseItems, ...customItems].forEach((item) => {
    const value = String(item || "").trim();
    const key = value.toLowerCase();

    if (!value || seen.has(key)) return;

    seen.add(key);
    result.push(value);
  });

  return result;
}

function rebuildCustomizableLists() {
  subjects = mergeSubjects(baseSubjects, customSubjects);
  essaySources = mergeSourceLists(baseEssaySources, customEssaySources);
  mcqSources = mergeSourceLists(baseMcqSources, customMcqSources);
  flashcardSources = mergeSourceLists(baseFlashcardSources, customFlashcardSources);
}

function setupCustomizationControls() {
  const configurations = [
    {
      formId: "custom-subject-form",
      inputId: "custom-subject-input",
      type: "subject"
    },
    {
      formId: "custom-essay-source-form",
      inputId: "custom-essay-source-input",
      type: "essay"
    },
    {
      formId: "custom-mcq-source-form",
      inputId: "custom-mcq-source-input",
      type: "mcq"
    },
    {
      formId: "custom-flashcard-source-form",
      inputId: "custom-flashcard-source-input",
      type: "flashcard"
    }
  ];

  configurations.forEach(({ formId, inputId, type }) => {
    const form = document.getElementById(formId);

    if (!form) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      addCustomItem(type, getValue(inputId));
      setFormValue(inputId, "");
    });
  });
}

function addCustomItem(type, rawValue) {
  const value = String(rawValue || "").trim();

  if (!value) {
    setCustomizationMessage("Enter a name first.", true);
    return;
  }

  if (type === "subject") {
    const exists = subjects.some(
      (item) => item.name.toLowerCase() === value.toLowerCase()
    );

    if (exists) {
      setCustomizationMessage("That course or subject already exists.", true);
      return;
    }

    customSubjects.push({
      id: createCustomSubjectId(value),
      name: value
    });
  } else {
    const sourceList = getCustomSourceList(type);
    const completeList = getCompleteSourceList(type);

    const exists = completeList.some(
      (item) => item.toLowerCase() === value.toLowerCase()
    );

    if (exists) {
      setCustomizationMessage("That source already exists.", true);
      return;
    }

    sourceList.push(value);
  }

  rebuildCustomizableLists();
  saveData();
  populateSubjectDropdowns();
  populateSourceDropdowns();
  renderCustomizationControls();
  setCustomizationMessage(`${value} added.`);
}

function removeCustomItem(type, identifier) {
  if (type === "subject") {
    customSubjects = customSubjects.filter((item) => item.id !== identifier);
  } else {
    const list = getCustomSourceList(type);
    const index = list.findIndex((item) => item === identifier);

    if (index >= 0) list.splice(index, 1);
  }

  rebuildCustomizableLists();
  saveData();
  populateSubjectDropdowns();
  populateSourceDropdowns();
  renderCustomizationControls();
  setCustomizationMessage("Custom item removed.");
}

function getCustomSourceList(type) {
  if (type === "essay") return customEssaySources;
  if (type === "mcq") return customMcqSources;
  return customFlashcardSources;
}

function getCompleteSourceList(type) {
  if (type === "essay") return essaySources;
  if (type === "mcq") return mcqSources;
  return flashcardSources;
}

function renderCustomizationControls() {
  renderCustomItemList(
    "custom-subject-list",
    customSubjects.map((item) => ({
      id: item.id,
      label: item.name
    })),
    "subject"
  );

  renderCustomItemList(
    "custom-essay-source-list",
    customEssaySources.map((item) => ({
      id: item,
      label: item
    })),
    "essay"
  );

  renderCustomItemList(
    "custom-mcq-source-list",
    customMcqSources.map((item) => ({
      id: item,
      label: item
    })),
    "mcq"
  );

  renderCustomItemList(
    "custom-flashcard-source-list",
    customFlashcardSources.map((item) => ({
      id: item,
      label: item
    })),
    "flashcard"
  );
}

function renderCustomItemList(containerId, items, type) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (items.length === 0) {
    container.innerHTML = '<div class="bcc-list-empty">No custom entries yet.</div>';
    return;
  }

  container.innerHTML = items.map((item) => `
    <div class="bcc-custom-item">
      <span>${escapeHtml(item.label)}</span>
      <button
        type="button"
        class="bcc-small-button"
        onclick="removeCustomItem('${escapeHtml(type)}', '${escapeHtml(item.id)}')"
      >
        Remove
      </button>
    </div>
  `).join("");
}

function setCustomizationMessage(message, isError = false) {
  const element = document.getElementById("customization-message");
  if (!element) return;

  element.textContent = message || "";
  element.style.color = isError ? "#9a1c1c" : "#1f6f36";
}

window.removeCustomItem = removeCustomItem;


function setupSettingsControls() {
  const form = document.getElementById("daily-goals-form");
  if (!form) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    studyGoals = {
      ...studyGoals,
      essaysPerDay: Math.max(0, Number(getValue("settings-essay-goal")) || 0),
      mcqsPerDay: Math.max(0, Number(getValue("settings-mcq-goal")) || 0),
      flashcardsPerDay: Math.max(0, Number(getValue("settings-flashcard-goal")) || 0)
    };

    saveData();
    renderAll();
    setSettingsMessage("Daily minimums saved.");
  });
}

function renderSettingsControls() {
  setFormValue("settings-essay-goal", getEssayGoal());
  setFormValue("settings-mcq-goal", getMcqGoal());
  setFormValue("settings-flashcard-goal", getFlashcardGoal());

  setText("settings-account-email", currentUser?.email || "");
  setText(
    "settings-cloud-status",
    document.getElementById("cloud-save-status")?.textContent || "Cloud ready"
  );
}

function setSettingsMessage(message, isError = false) {
  const element = document.getElementById("daily-goals-message");
  if (!element) return;

  element.textContent = message || "";
  element.style.color = isError ? "#9a1c1c" : "#1f6f36";
}

function setupForms() {
  const essayForm = document.getElementById("essay-form");
  const mcqForm = document.getElementById("mcq-form");
  const flashcardForm = document.getElementById("flashcard-form");
  const lectureForm = document.getElementById("lecture-form");

  if (essayForm) essayForm.addEventListener("submit", handleEssaySubmit);
  if (mcqForm) mcqForm.addEventListener("submit", handleMcqSubmit);
  if (flashcardForm) flashcardForm.addEventListener("submit", handleFlashcardSubmit);
  if (lectureForm) lectureForm.addEventListener("submit", handleLectureSubmit);
}

function handleEssaySubmit(event) {
  event.preventDefault();

  const essayData = {
    type: "essay",
    subject: normalizeSubjectSelection(getValue("essay-subject"), getValue("essay-source")),
    source: getValue("essay-source"),
    title: getValue("essay-title"),
    pageNumber: getValue("essay-page-number"),
    questionNumber: getValue("essay-question-number"),
    rating: Number(getValue("essay-rating")),
    notes: getValue("essay-notes")
  };

  if (editingEntry && editingEntry.type === "essay") {
    const existing = essays.find((item) => item.id === editingEntry.id);
    if (existing) {
      Object.assign(existing, essayData, {
        id: existing.id,
        completedDate: existing.completedDate,
        editedAt: new Date().toISOString()
      });
      syncReviewsForEditedItem(existing);
      finishEditing(event.target);
      return;
    }
  }

  const essay = {
    id: createId("essay"),
    ...essayData,
    completedDate: todayString(),
    cyclesCompleted: 0,
    reviewEvents: 0,
    lastReviewed: ""
  };

  essays.push(essay);
  createReviewsForItem(essay);
  saveData();
  resetForm(event.target);
  renderAll();
}

function handleMcqSubmit(event) {
  event.preventDefault();

  const count = Number(getValue("mcq-count")) || 0;
  const correctCount = Number(getValue("mcq-correct-count")) || 0;
  const incorrectCount = Math.max(count - correctCount, 0);
  const accuracy = count > 0 ? Math.round((correctCount / count) * 100) : 0;

  const mcqData = {
    type: "mcq",
    subject: normalizeSubjectSelection(getValue("mcq-subject"), getValue("mcq-source")),
    source: getValue("mcq-source"),
    count,
    correctCount,
    incorrectCount,
    accuracy,
    questionNumbers: getValue("mcq-question-numbers"),
    rating: Number(getValue("mcq-rating")),
    notes: getValue("mcq-notes")
  };

  if (editingEntry && editingEntry.type === "mcq") {
    const existing = mcqs.find((item) => item.id === editingEntry.id);
    if (existing) {
      Object.assign(existing, mcqData, {
        id: existing.id,
        completedDate: existing.completedDate,
        editedAt: new Date().toISOString()
      });
      syncReviewsForEditedItem(existing);
      finishEditing(event.target);
      return;
    }
  }

  const mcq = {
    id: createId("mcq"),
    ...mcqData,
    completedDate: todayString(),
    cyclesCompleted: 0,
    reviewEvents: 0,
    lastReviewed: ""
  };

  mcqs.push(mcq);
  createReviewsForItem(mcq);
  saveData();
  resetForm(event.target);
  renderAll();
}

function handleFlashcardSubmit(event) {
  event.preventDefault();

  const cardRange = getValue("flashcard-card-range");
  const count = getCountFromCardRange(cardRange);

  const flashcardData = {
    type: "flashcard",
    subject: normalizeSubjectSelection(getValue("flashcard-subject"), getValue("flashcard-source")),
    source: getValue("flashcard-source"),
    cardRange,
    count,
    rating: Number(getValue("flashcard-rating")),
    notes: getValue("flashcard-notes")
  };

  if (editingEntry && editingEntry.type === "flashcard") {
    const existing = flashcards.find((item) => item.id === editingEntry.id);
    if (existing) {
      Object.assign(existing, flashcardData, {
        id: existing.id,
        completedDate: existing.completedDate,
        editedAt: new Date().toISOString()
      });
      syncReviewsForEditedItem(existing);
      finishEditing(event.target);
      return;
    }
  }

  const flashcard = {
    id: createId("flashcard"),
    ...flashcardData,
    completedDate: todayString(),
    cyclesCompleted: 0,
    reviewEvents: 0,
    lastReviewed: ""
  };

  flashcards.push(flashcard);
  createReviewsForItem(flashcard);
  saveData();
  resetForm(event.target);
  renderAll();
}

function handleLectureSubmit(event) {
  event.preventDefault();

  const lectureData = {
    type: "lecture",
    subject: getValue("lecture-subject"),
    source: "AIL",
    title: getValue("lecture-title"),
    minutes: Number(getValue("lecture-minutes")) || 0,
    rating: Number(getValue("lecture-rating")),
    notes: getValue("lecture-notes")
  };

  if (editingEntry && editingEntry.type === "lecture") {
    const existing = lectures.find((item) => item.id === editingEntry.id);
    if (existing) {
      Object.assign(existing, lectureData, {
        id: existing.id,
        completedDate: existing.completedDate,
        editedAt: new Date().toISOString()
      });
      syncReviewsForEditedItem(existing);
      finishEditing(event.target);
      return;
    }
  }

  const lecture = {
    id: createId("lecture"),
    ...lectureData,
    completedDate: todayString(),
    cyclesCompleted: 0,
    reviewEvents: 0,
    lastReviewed: ""
  };

  lectures.push(lecture);
  createReviewsForItem(lecture);
  saveData();
  resetForm(event.target);
  renderAll();
}


function startEditEntry(type, id) {
  const item = findItem(id, type);
  if (!item) return;

  editingEntry = { type, id };

  if (type === "essay") {
    setFormValue("essay-subject", item.subject);
    setFormValue("essay-source", item.source);
    setFormValue("essay-title", item.title);
    setFormValue("essay-page-number", item.pageNumber);
    setFormValue("essay-question-number", item.questionNumber);
    setFormValue("essay-rating", item.rating);
    setFormValue("essay-notes", item.notes);
    setSubmitButtonText("essay-form", "Save Edit");
    showEditNotice("essay-form", "Editing saved essay entry. Existing review schedule will be retained.");
    goToView("essays");
  }

  if (type === "mcq") {
    setFormValue("mcq-subject", item.subject);
    setFormValue("mcq-source", item.source);
    setFormValue("mcq-count", item.count);
    setFormValue("mcq-correct-count", item.correctCount);
    setFormValue("mcq-question-numbers", item.questionNumbers || "");
    setFormValue("mcq-rating", item.rating);
    setFormValue("mcq-notes", item.notes);
    setSubmitButtonText("mcq-form", "Save Edit");
    showEditNotice("mcq-form", "Editing saved MCQ entry. Existing review schedule will be retained.");
    goToView("mcqs");
  }

  if (type === "flashcard") {
    setFormValue("flashcard-subject", item.subject);
    setFormValue("flashcard-source", item.source);
    setFormValue("flashcard-card-range", item.cardRange);
    setFormValue("flashcard-rating", item.rating);
    setFormValue("flashcard-notes", item.notes);
    setSubmitButtonText("flashcard-form", "Save Edit");
    showEditNotice("flashcard-form", "Editing saved flashcard entry. Existing review schedule will be retained.");
    goToView("flashcards");
  }

  if (type === "lecture") {
    setFormValue("lecture-subject", item.subject);
    setFormValue("lecture-title", item.title);
    setFormValue("lecture-minutes", item.minutes);
    setFormValue("lecture-rating", item.rating);
    setFormValue("lecture-notes", item.notes);
    setSubmitButtonText("lecture-form", "Save Edit");
    showEditNotice("lecture-form", "Editing saved lecture entry. Existing review schedule will be retained.");
    goToView("lectures");
  }

  const form = document.getElementById(`${type === "mcq" ? "mcq" : type}-form`);
  if (form) {
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function cancelEditEntry(form) {
  editingEntry = null;
  resetForm(form);
  renderAll();
}

function finishEditing(form) {
  saveData();
  editingEntry = null;
  resetForm(form);
  renderAll();
}

function syncReviewsForEditedItem(item) {
  reviews.forEach((review) => {
    if (review.itemId === item.id && review.itemType === item.type) {
      review.subject = item.subject;
      review.ratingAtCreation = item.rating;
    }
  });
}

function showEditNotice(formId, message) {
  const form = document.getElementById(formId);
  if (!form) return;

  let notice = form.querySelector(".bcc-edit-notice");

  if (!notice) {
    notice = document.createElement("div");
    notice.className = "bcc-edit-notice";
    notice.style.margin = "8px 0";
    notice.style.fontSize = "12px";
    notice.style.color = "#555555";
    form.prepend(notice);
  }

  notice.innerHTML = `${escapeHtml(message)} <button type="button" class="bcc-small-button" onclick="cancelEditEntry(this.closest('form'))">Cancel</button>`;
}

function clearEditNotice(form) {
  if (!form) return;
  const notice = form.querySelector(".bcc-edit-notice");
  if (notice) notice.remove();
}

function setSubmitButtonText(formId, text) {
  const form = document.getElementById(formId);
  if (!form) return;

  const button = form.querySelector('button[type="submit"]');
  if (button) button.textContent = text;
}

function resetSubmitButtonText(form) {
  if (!form) return;

  const button = form.querySelector('button[type="submit"]');
  if (!button) return;

  if (form.id === "essay-form") button.textContent = "Add Essay";
  if (form.id === "mcq-form") button.textContent = "Add MCQ Session";
  if (form.id === "flashcard-form") button.textContent = "Add Flashcard Session";
  if (form.id === "lecture-form") button.textContent = "Add Lecture Review";
}

function setFormValue(id, value) {
  const element = document.getElementById(id);
  if (!element) return;
  element.value = value ?? "";
}

function goToView(viewId) {
  if (window.activateBccView) {
    window.activateBccView(viewId);
  }
}

window.startEditEntry = startEditEntry;
window.cancelEditEntry = cancelEditEntry;


function resetForm(form) {
  form.reset();
  setupRatingDropdowns();
  populateSubjectDropdowns();
  populateSourceDropdowns();
  clearEditNotice(form);
  resetSubmitButtonText(form);
}


// One-time migration of the former default schedule. Keep completed reviews and
// custom schedules unchanged; anchor pending dates to their original cycle start.
function migrateLegacyReviewSchedule() {
  if (reviewIntervals.join(',') !== '1,3,7,30') return;
  reviewIntervals = [...recommendedReviewIntervals];
  const cycles = new Map();
  for (const review of reviews) {
    const key = review.cycleId || `${review.itemType}:${review.itemId}:${review.cycleNumber || 1}`;
    if (!cycles.has(key)) cycles.set(key, []);
    cycles.get(key).push(review);
  }
  for (const group of cycles.values()) {
    const first = group.find(r => r.dueDate && Number.isFinite(Number(r.intervalDays)));
    if (!first) continue;
    const start = addDays(first.dueDate, -Number(first.intervalDays));
    const used = new Set(group.map(r => Number(r.intervalDays)));
    for (const r of group) {
      if (r.status === 'completed') continue;
      if (Number(r.intervalDays) === 1) {
        r.intervalDays = 3;
        r.dueDate = addDays(start, 3);
      } else if (Number(r.intervalDays) === 3) {
        r.intervalDays = 5;
        r.dueDate = addDays(start, 5);
      } else if (Number(r.intervalDays) === 30) {
        r.intervalDays = 21;
        r.dueDate = addDays(start, 21);
      }
    }
    if (!used.has(14)) {
      const sample = group[0];
      reviews.push({...sample, id: createId('review'), intervalDays: 14,
        dueDate: addDays(start,14), status:'pending', completedDate:'', reviewNumber: 4});
    }
  }
  // Do not rewrite completed review records or scores.
}

function normalizeReviewIntervals(value) {
  const source = Array.isArray(value) ? value : recommendedReviewIntervals;

  const normalized = [...new Set(
    source
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item > 0 && item <= 3650)
  )].sort((a, b) => a - b);

  return normalized.length > 0
    ? normalized
    : [...recommendedReviewIntervals];
}

function setupReviewFrequencyControls() {
  const form = document.getElementById("review-frequency-form");
  const resetButton = document.getElementById("review-frequency-reset-button");

  if (form) {
    form.addEventListener("submit", handleReviewFrequencySubmit);
  }

  if (resetButton) {
    resetButton.addEventListener("click", () => {
      reviewIntervals = [...recommendedReviewIntervals];
      saveData();
      renderReviewFrequencyControls();
      setReviewFrequencyMessage("Recommended schedule restored.");
    });
  }
}

function handleReviewFrequencySubmit(event) {
  event.preventDefault();

  const input = document.getElementById("review-frequency-input");
  if (!input) return;

  const parts = String(input.value || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const numbers = parts.map((value) => Number(value));

  const isValid =
    numbers.length > 0 &&
    numbers.every((value) =>
      Number.isInteger(value) &&
      value > 0 &&
      value <= 3650
    );

  if (!isValid) {
    setReviewFrequencyMessage(
      "Enter positive whole numbers separated by commas, such as 3, 5, 7, 14, 21.",
      true
    );
    return;
  }

  reviewIntervals = normalizeReviewIntervals(numbers);
  saveData();
  renderReviewFrequencyControls();
  setReviewFrequencyMessage(
    `Review schedule saved: ${formatReviewIntervalList(reviewIntervals)}.`
  );
}

function renderReviewFrequencyControls() {
  const input = document.getElementById("review-frequency-input");
  if (!input) return;

  input.value = reviewIntervals.join(", ");
}

function setReviewFrequencyMessage(message, isError = false) {
  const element = document.getElementById("review-frequency-message");
  if (!element) return;

  element.textContent = message || "";
  element.style.color = isError ? "#9a1c1c" : "#1f6f36";
}

function formatReviewIntervalList(intervals) {
  return intervals
    .map((day) => `Day ${day}`)
    .join(", ");
}

function createReviewsForItem(item, cycleNumber = null) {
  const resolvedCycle = cycleNumber || getNextCycleNumber(item.id, item.type);
  const cycleId = createId("cycle");

  reviewIntervals.forEach((interval, index) => {
    reviews.push({
      id: createId("review"),
      itemId: item.id,
      itemType: item.type,
      subject: item.subject,
      dueDate: addDays(todayString(), interval),
      intervalDays: interval,
      reviewNumber: index + 1,
      cycleNumber: resolvedCycle,
      cycleId,
      status: "pending",
      ratingAtCreation: item.rating
    });
  });
}

function getNextCycleNumber(itemId, itemType) {
  const cycleNumbers = reviews
    .filter((review) => review.itemId === itemId && review.itemType === itemType)
    .map((review) => Number(review.cycleNumber) || 1);

  return cycleNumbers.length ? Math.max(...cycleNumbers) + 1 : 1;
}

function normalizeReviewMetrics() {
  const collections = [essays, mcqs, flashcards, lectures];

  collections.flat().forEach((item) => {
    const itemReviews = reviews.filter(
      (review) => review.itemId === item.id && review.itemType === item.type
    );
    const completed = itemReviews.filter((review) => review.status === "completed");

    if (!Number.isFinite(Number(item.reviewEvents))) {
      item.reviewEvents = completed.length;
    } else {
      item.reviewEvents = Number(item.reviewEvents);
    }

    if (!item.lastReviewed) {
      const dates = completed
        .map((review) => review.completedDate)
        .filter(Boolean)
        .sort();
      item.lastReviewed = dates.length ? dates[dates.length - 1] : "";
    }

    if (!Number.isFinite(Number(item.cyclesCompleted))) {
      const cycleMap = new Map();
      itemReviews.forEach((review) => {
        const key = review.cycleId || `legacy-${Number(review.cycleNumber) || 1}`;
        if (!cycleMap.has(key)) cycleMap.set(key, []);
        cycleMap.get(key).push(review);
      });
      item.cyclesCompleted = [...cycleMap.values()].filter(
        (cycleReviews) => cycleReviews.length > 0 && cycleReviews.every((review) => review.status === "completed")
      ).length;
    } else {
      item.cyclesCompleted = Number(item.cyclesCompleted);
    }
  });

  reviews.forEach((review) => {
    if (!review.cycleNumber) review.cycleNumber = 1;
    if (!review.cycleId) review.cycleId = `legacy-${review.itemType}-${review.itemId}-${review.cycleNumber}`;
  });
}

function setupBackupButtons() {
  const exportButton = document.getElementById("export-backup-button");
  const importInput = document.getElementById("import-backup-input");

  if (exportButton) exportButton.addEventListener("click", exportBackup);
  if (importInput) importInput.addEventListener("change", importBackup);
}

function exportBackup() {
  const backup = {
    exportedAt: new Date().toISOString(),
    app: "Drew's BarOS",
    essays,
    mcqs,
    flashcards,
    lectures,
    reviews,
    sessionHistory,
    currentSession,
    currentStudyMode,
    studyLog,
    essayGrid,
    dailyTraining,
    basickAnswers,
    basickCycleChecks,
    basickColumnRotation,
    barCycleRotation,
    modelEssayTitles,
    reviewIntervals,
    customSubjects,
    customEssaySources,
    customMcqSources,
    customFlashcardSources,
    studyGoals
  };

  const file = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json"
  });

  const url = URL.createObjectURL(file);
  const link = document.createElement("a");

  link.href = url;
  link.download = `baros-backup-${todayString()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = function () {
    try {
      const backup = JSON.parse(reader.result);

      essays = Array.isArray(backup.essays) ? backup.essays : [];
      mcqs = Array.isArray(backup.mcqs) ? backup.mcqs : [];
      mcqChecklist = normalizeMcqChecklist(backup.mcqChecklist || mcqChecklist);
      mcqRatings = normalizeMcqRatings(backup.mcqRatings || mcqRatings);
      flashcards = Array.isArray(backup.flashcards) ? backup.flashcards : [];
      lectures = Array.isArray(backup.lectures) ? backup.lectures : [];
      reviews = Array.isArray(backup.reviews) ? backup.reviews : [];
      sessionHistory = Array.isArray(backup.sessionHistory) ? backup.sessionHistory : [];
      currentSession = Number(backup.currentSession || 1);
      currentStudyMode = backup.currentStudyMode || currentStudyMode || "full";
      studyLog = normalizeStudyLog(backup.studyLog);
      essayGrid = normalizeEssayGrid(backup.essayGrid);
      if (backup.dailyTraining) dailyTraining = backup.dailyTraining;
      if (backup.basickAnswers && typeof backup.basickAnswers === "object") basickAnswers = backup.basickAnswers;
      if (backup.basickCycleChecks && typeof backup.basickCycleChecks === "object") {
        basickCycleChecks = normalizeBasickCycleChecks(backup.basickCycleChecks);
      }
      if (backup.basickColumnRotation && typeof backup.basickColumnRotation === "object") basickColumnRotation = backup.basickColumnRotation;
      if (backup.barCycleRotation && typeof backup.barCycleRotation === "object") barCycleRotation = normalizeBarCycleRotation(backup.barCycleRotation);
      if (backup.modelEssayTitles && typeof backup.modelEssayTitles === "object") modelEssayTitles = backup.modelEssayTitles;
      reviewIntervals = normalizeReviewIntervals(
        backup.reviewIntervals || recommendedReviewIntervals
      );
      customSubjects = normalizeCustomSubjects(backup.customSubjects || []);
      customEssaySources = normalizeCustomSourceList(backup.customEssaySources || []);
      customMcqSources = normalizeCustomSourceList(backup.customMcqSources || []);
      customFlashcardSources = normalizeCustomSourceList(backup.customFlashcardSources || []);
      rebuildCustomizableLists();
      studyGoals = {
        ...studyGoals,
        ...(backup.studyGoals && typeof backup.studyGoals === "object" ? backup.studyGoals : {})
      };

      if (!Number.isFinite(currentSession) || currentSession < 1) {
        currentSession = 1;
      }

      saveData();
      renderAll();

      event.target.value = "";
      alert("Backup imported successfully.");
    } catch (error) {
      event.target.value = "";
      alert("Could not import backup. The file is not valid BarOS JSON.");
    }
  };

  reader.readAsText(file);
}

function renderAll() {
  renderEssayGrid();
  renderBarCycleRotation();
  renderPlanner();
  renderEssays();
  renderMcqs();
  renderFlashcards();
  renderLectures();
  renderReviews();
  renderReviewFrequencyControls();
  renderCustomizationControls();
  renderSettingsControls();
  renderDashboard();
  renderStudyLog();
  renderStats();
  renderBasickTracker();
}

function renderPlanner() {
  const essaysToday = getTodayCount(essays);
  const mcqsToday = getTodayMcqTotal();
  const flashcardsToday = getTodayFlashcardTotal();
  const lectureMinutesToday = getTodayLectureMinutes();
  const sessionInfo = getCurrentSessionInfo();
  const subjectsToday = Array.isArray(sessionInfo.sessionPlan.subjects)
    ? sessionInfo.sessionPlan.subjects
    : [];

  setText("dashboard-essays-target", essaysToday);
  setText("dashboard-mcqs-target", mcqsToday);
  setText("dashboard-flashcards-target", flashcardsToday);
  setText("dashboard-lectures-target", lectureMinutesToday);

  setText("dashboard-essays-target-minimum", essaysToday);
  setText("dashboard-mcqs-target-minimum", mcqsToday);
  setText("dashboard-flashcards-target-minimum", flashcardsToday);
  setText("dashboard-lectures-target-minimum", lectureMinutesToday);

  setText("dashboard-essays-goal", getEssayGoal());
  setText("dashboard-mcqs-goal", getMcqGoal());
  setText("dashboard-flashcards-goal", getFlashcardGoal());
  setText("dashboard-lectures-goal", getLectureGoal());

  setText("dashboard-session-number", sessionInfo.sessionNumber);
  setText("dashboard-study-mode-label", getCurrentStudyModeLabel());
  setText("dashboard-mission-subjects", subjectsToday.join(" + ") || "Unassigned");
  setText("dashboard-mission-targets", `Essay ${getEssayGoal()} · MCQs ${getMcqGoal()} · Flashcards ${getFlashcardGoal()} · Lecture minutes ${getLectureGoal()}`);

  renderCycleMap();
}

function renderCycleMap() {
  const map = document.getElementById("cycle-map");
  if (!map) return;

  map.innerHTML = studyCycle.map((day) => {
    const dayNumber = Number(day.day);
    const isActive = dayNumber === Number(currentSession);
    const wasCompleted = sessionHistory.some((session) => Number(session.sessionNumber) === dayNumber);
    const subjectsText = Array.isArray(day.subjects) ? day.subjects.join(" + ") : "Unassigned";

    return `
      <div class="bcc-cycle-day ${isActive ? "active" : ""} ${wasCompleted ? "completed" : ""}">
        <div>Day ${escapeHtml(dayNumber)}</div>
        <div>${escapeHtml(subjectsText)}</div>
      </div>
    `;
  }).join("");
}

function renderDashboard() {
  const dueReviews = getDueReviews();
  setText("dashboard-reviews-due", dueReviews.length);

  const todayList = document.getElementById("today-list");
  if (!todayList) return;

  if (dueReviews.length === 0) {
    todayList.className = "bcc-list-empty";
    todayList.textContent = "No due items yet.";
    return;
  }

  todayList.className = "";
  todayList.innerHTML = dueReviews.map(renderReviewItem).join("");
}

function renderEssays() {
  const list = document.getElementById("essay-list");
  if (!list) return;

  if (essays.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No essays added yet.";
    return;
  }

  list.className = "";
  list.innerHTML = essays.map((essay) => `
    <div class="bcc-item">
      <div class="bcc-item-title">${escapeHtml(essay.title || "Untitled Essay")}</div>
      <div class="bcc-item-meta">
        ${escapeHtml(getSubjectName(essay.subject))} · ${escapeHtml(essay.source || "No source")} · ${escapeHtml(essay.pageNumber || "No page number")} · ${escapeHtml(essay.questionNumber || "No question number")}
      </div>
      ${renderItemReviewSummary(essay)}
      <button class="bcc-small-button" type="button" onclick="startEditEntry('essay', '${escapeHtml(essay.id)}')">Edit</button>
      ${essay.notes ? `<div class="bcc-item-notes">${escapeHtml(essay.notes)}</div>` : ""}
    </div>
  `).join("");
}

function renderMcqs() {
  renderNumberedMcqChecklist();
  const list = document.getElementById("mcq-list");
  if (!list) return;

  if (mcqs.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No MCQ sessions added yet.";
    return;
  }

  list.className = "";
  list.innerHTML = mcqs.map((mcq) => `
    <div class="bcc-item">
      <div class="bcc-item-title">${escapeHtml(getSubjectName(mcq.subject))} · ${getMcqCountValue(mcq)} questions</div>
      <div class="bcc-item-meta">
        ${escapeHtml(mcq.source || "No source")} · ${Number(mcq.correctCount) || 0} correct · ${getMcqAccuracy(mcq)}%${mcq.questionNumbers ? ` · Questions ${escapeHtml(mcq.questionNumbers)}` : ""}
      </div>
      ${renderItemReviewSummary(mcq)}
      <button class="bcc-small-button" type="button" onclick="startEditEntry('mcq', '${escapeHtml(mcq.id)}')">Edit</button>
      ${mcq.notes ? `<div class="bcc-item-notes">${escapeHtml(mcq.notes)}</div>` : ""}
    </div>
  `).join("");
}

function renderFlashcards() {
  const list = document.getElementById("flashcard-list");
  if (!list) return;

  if (flashcards.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No flashcard sessions added yet.";
    return;
  }

  list.className = "";
  list.innerHTML = flashcards.map((card) => `
    <div class="bcc-item">
      <div class="bcc-item-title">${escapeHtml(getFlashcardTitle(card))}</div>
      <div class="bcc-item-meta">
        ${escapeHtml(card.source || "No source")} · ${Number(card.count) || 0} cards reviewed
      </div>
      ${renderItemReviewSummary(card)}
      <button class="bcc-small-button" type="button" onclick="startEditEntry('flashcard', '${escapeHtml(card.id)}')">Edit</button>
      ${card.notes ? `<div class="bcc-item-notes">${escapeHtml(card.notes)}</div>` : ""}
    </div>
  `).join("");
}

function renderLectures() {
  const list = document.getElementById("lecture-list");
  if (!list) return;

  if (lectures.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No lecture reviews added yet.";
    return;
  }

  list.className = "";
  list.innerHTML = lectures.map((lecture) => `
    <div class="bcc-item">
      <div class="bcc-item-title">${escapeHtml(lecture.title || "Untitled Lecture")}</div>
      <div class="bcc-item-meta">
        ${escapeHtml(getSubjectName(lecture.subject))} · ${escapeHtml(lecture.source || "AIL")} · ${Number(lecture.minutes) || 0} min
      </div>
      ${renderItemReviewSummary(lecture)}
      <button class="bcc-small-button" type="button" onclick="startEditEntry('lecture', '${escapeHtml(lecture.id)}')">Edit</button>
      ${lecture.notes ? `<div class="bcc-item-notes">${escapeHtml(lecture.notes)}</div>` : ""}
    </div>
  `).join("");
}

function renderItemReviewSummary(item) {
  const nextReview = getNextReviewDate(item.id, item.type);
  const hasAnyReviews = reviews.some(
    (review) => review.itemId === item.id && review.itemType === item.type
  );
  const hasPending = Boolean(nextReview);

  return `
    <div class="bcc-review-summary">
      <div>Cycles Completed: <strong>${Number(item.cyclesCompleted) || 0}</strong></div>
      <div>Review Events: <strong>${Number(item.reviewEvents) || 0}</strong></div>
      <div>Last Reviewed: <strong>${item.lastReviewed ? formatDate(item.lastReviewed) : "Not yet"}</strong></div>
      ${hasPending ? `<div>Next Review: <strong>${formatDate(nextReview)}</strong></div>` : ""}
    </div>
    ${hasAnyReviews && !hasPending ? `<button class="bcc-small-button" type="button" onclick="startNewReviewCycle('${escapeHtml(item.id)}', '${escapeHtml(item.type)}')">Start New Cycle</button>` : ""}
  `;
}

function startNewReviewCycle(itemId, itemType) {
  const item = findItem(itemId, itemType);
  if (!item) return;

  const hasPending = reviews.some(
    (review) => review.itemId === itemId && review.itemType === itemType && review.status === "pending"
  );
  if (hasPending) return;

  createReviewsForItem(item);
  saveData();
  renderAll();
}

window.startNewReviewCycle = startNewReviewCycle;

function renderReviews() {
  const list = document.getElementById("review-list");
  if (!list) return;

  if (reviews.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No reviews scheduled yet.";
    return;
  }

  const groups = getReviewGroups();

  if (groups.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No reviews scheduled yet.";
    return;
  }

  list.className = "";
  list.innerHTML = groups.map(renderReviewGroup).join("");
}

function renderReviewGroup(group) {
  const item = findItem(group.itemId, group.itemType);
  const title = getItemTitle(item, group.itemType);
  const subject = getSubjectName(group.subject);
  const detail = getReviewDetailLine(item, group.itemType);

  const cells = group.reviews.map((review) => {
    const isCompleted = review.status === "completed";
    const isDue = review.status === "pending" && review.dueDate <= todayString();

    if (isCompleted) {
      return `<div class="bcc-review-chip" title="Reviewed ${formatDate(review.completedDate || review.dueDate)}${review.recallScore !== undefined ? ` · ${review.recallScore}% first-attempt recall` : ""}">✓ D${escapeHtml(review.intervalDays || "")}</div>`;
    }

    return `
      <div class="bcc-review-cell ${isDue ? "due" : ""}">
        <div class="bcc-review-label">Day ${escapeHtml(review.intervalDays || "")}</div>
        <div class="bcc-review-date">${formatDate(review.dueDate)}</div>
        <div class="bcc-review-date">Record first-attempt score when marking reviewed</div>
        <button class="bcc-small-button" onclick="completeReview('${escapeHtml(review.id)}')">Mark Reviewed</button>
      </div>
    `;
  }).join("");

  return `
    <div class="bcc-item bcc-review-row">
      <div class="bcc-item-title">${escapeHtml(title)}</div>
      <div class="bcc-item-meta">
        ${escapeHtml(getTypeLabel(group.itemType))} · ${escapeHtml(subject)}
        ${detail ? ` · ${escapeHtml(detail)}` : ""}
        · Cycle ${escapeHtml(group.cycleNumber || 1)}
      </div>
      <div class="bcc-review-grid">
        ${cells}
      </div>
    </div>
  `;
}

function renderReviewItem(review) {
  const item = findItem(review.itemId, review.itemType);
  const title = getItemTitle(item, review.itemType);
  const detail = getReviewDetailLine(item, review.itemType);

  return `
    <div class="bcc-item">
      <div class="bcc-item-title">${escapeHtml(title)}</div>
      <div class="bcc-item-meta">
        ${escapeHtml(getTypeLabel(review.itemType))} · ${escapeHtml(getSubjectName(review.subject))}
        ${detail ? ` · ${escapeHtml(detail)}` : ""}
        · Review ${escapeHtml(review.reviewNumber || "")} · Due ${formatDate(review.dueDate)} · ${escapeHtml(capitalize(review.status))}
      </div>
      ${
        review.status === "pending"
          ? `<button class="bcc-small-button" onclick="completeReview('${escapeHtml(review.id)}')">Mark Reviewed</button>`
          : ""
      }
    </div>
  `;
}

function completeReview(reviewId) {
  const review = reviews.find((item) => item.id === reviewId);
  if (!review || review.status === "completed") return;

  const answer = window.prompt('First-attempt blind recall score (0–100). Leave blank if not scored:');
  if (answer === null) return;
  const score = answer.trim();
  if (score !== '' && (!/^\d{1,3}$/.test(score) || Number(score) > 100)) {
    window.alert('Enter a whole-number score from 0 to 100, or leave blank.');
    return;
  }
  if (score !== '') review.recallScore = Number(score);
  review.status = "completed";
  review.completedDate = todayString();

  const item = findItem(review.itemId, review.itemType);
  if (item) {
    item.reviewEvents = (Number(item.reviewEvents) || 0) + 1;
    item.lastReviewed = review.completedDate;

    const cycleReviews = reviews.filter(
      (candidate) => candidate.itemId === review.itemId &&
        candidate.itemType === review.itemType &&
        candidate.cycleId === review.cycleId
    );

    if (cycleReviews.length > 0 && cycleReviews.every((candidate) => candidate.status === "completed")) {
      item.cyclesCompleted = (Number(item.cyclesCompleted) || 0) + 1;
    }
  }

  saveData();
  renderAll();
}

function renderStats() {
  const pendingReviews = reviews.filter((review) => review.status === "pending").length;

  const essaysLearned = essays.length;
  const essayCycles = essays.reduce((total, item) => total + (Number(item.cyclesCompleted) || 0), 0);
  const essayReviewEvents = essays.reduce((total, item) => total + (Number(item.reviewEvents) || 0), 0);

  const mcqSessionsLearned = mcqs.length;
  const mcqCycles = mcqs.reduce((total, item) => total + (Number(item.cyclesCompleted) || 0), 0);
  const mcqReviewEvents = mcqs.reduce((total, item) => total + (Number(item.reviewEvents) || 0), 0);
  const mcqsDone = mcqs.reduce((total, item) => total + (Number(item.count) || 0), 0);

  const flashcardSessionsLearned = flashcards.length;
  const flashcardCycles = flashcards.reduce((total, item) => total + (Number(item.cyclesCompleted) || 0), 0);
  const flashcardReviewEvents = flashcards.reduce((total, item) => total + (Number(item.reviewEvents) || 0), 0);
  const flashcardsDone = flashcards.reduce((total, item) => total + (Number(item.count) || 0), 0);

  setText("stats-essays", essaysLearned);
  setText("stats-mcqs", mcqsDone);
  setText("stats-flashcards", flashcardsDone);
  setText("stats-reviews", pendingReviews);

  setText("stats-essay-learned", essaysLearned);
  setText("stats-essay-cycles", essayCycles);
  setText("stats-essay-review-events", essayReviewEvents);

  setText("stats-mcq-learned", mcqSessionsLearned);
  setText("stats-mcq-cycles", mcqCycles);
  setText("stats-mcq-review-events", mcqReviewEvents);

  setText("stats-flashcard-learned", flashcardSessionsLearned);
  setText("stats-flashcard-cycles", flashcardCycles);
  setText("stats-flashcard-review-events", flashcardReviewEvents);

  const panel=document.getElementById("session-stats-panel");
  if(panel) panel.remove();
  const today = todayString();
  const todayEssayCount = essays.filter((item) => item.date === today).length;
  const todayMcqCount = mcqs
    .filter((item) => item.date === today)
    .reduce((total, item) => total + getMcqCountValue(item), 0);
  const todayFlashcardCount = flashcards
    .filter((item) => item.date === today)
    .reduce((total, item) => total + (Number(item.count) || 0), 0);

  const goalPairs = [
    [todayEssayCount, getEssayGoal()],
    [todayMcqCount, getMcqGoal()],
    [todayFlashcardCount, getFlashcardGoal()]
  ].filter(([, goal]) => goal > 0);

  const overallPercent = goalPairs.length
    ? goalPairs.reduce((sum, [done, goal]) => sum + Math.min(1, done / goal), 0) / goalPairs.length * 100
    : 0;

  setText("stats-overall-progress-label", `${Math.round(overallPercent)}%`);
  const overallBar = document.getElementById("stats-overall-progress-bar");
  if (overallBar) overallBar.style.width = `${Math.min(100, Math.max(0, overallPercent))}%`;

}

function getReviewGroups() {
  const groups = {};

  reviews.forEach((review) => {
    const cycleKey = review.cycleId || `legacy-${review.itemType}-${review.itemId}-${review.cycleNumber || 1}`;
    const key = `${review.itemType}_${review.itemId}_${cycleKey}`;

    if (!groups[key]) {
      groups[key] = {
        itemId: review.itemId,
        itemType: review.itemType,
        subject: review.subject,
        cycleNumber: Number(review.cycleNumber) || 1,
        cycleId: cycleKey,
        reviews: []
      };
    }

    groups[key].reviews.push(review);
  });

  return Object.values(groups)
    .filter((group) => group.reviews.some((review) => review.status === "pending"))
    .map((group) => {
      group.reviews.sort((a, b) => Number(a.reviewNumber) - Number(b.reviewNumber));
      return group;
    })
    .sort((a, b) => {
      const nextA = getGroupNextDueDate(a);
      const nextB = getGroupNextDueDate(b);
      return new Date(nextA || "9999-12-31") - new Date(nextB || "9999-12-31");
    });
}

function getGroupNextDueDate(group) {
  const pending = group.reviews
    .filter((review) => review.status === "pending")
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  return pending.length > 0 ? pending[0].dueDate : "";
}

function countSessionsSince(days) {
  const cutoff = addDays(todayString(), -days);

  return sessionHistory.filter((session) => {
    return session.completedDate >= cutoff;
  }).length;
}

function getTodayCount(items) {
  const today = todayString();
  return items.filter((item) => item.completedDate === today).length;
}

function getTodayMcqTotal() {
  const today = todayString();
  return mcqs
    .filter((mcq) => mcq.completedDate === today)
    .reduce((total, mcq) => total + getMcqCountValue(mcq), 0);
}

function getMcqTotal() {
  return mcqs.reduce((total, mcq) => total + getMcqCountValue(mcq), 0);
}

function getMcqCountValue(mcq) {
  if (Number(mcq.count) > 0) return Number(mcq.count);

  if (mcq.questionNumber || typeof mcq.correct === "boolean") {
    return 1;
  }

  return 0;
}

function getMcqAccuracy(mcq) {
  const count = getMcqCountValue(mcq);
  const correct = Number(mcq.correctCount) || (mcq.correct ? 1 : 0);

  if (count <= 0) return 0;

  return Math.round((correct / count) * 100);
}

function getTodayFlashcardTotal() {
  const today = todayString();
  return flashcards
    .filter((card) => card.completedDate === today)
    .reduce((total, card) => total + (Number(card.count) || 0), 0);
}

function getFlashcardTotal() {
  return flashcards.reduce((total, card) => total + (Number(card.count) || 0), 0);
}

function getTodayLectureMinutes() {
  const today = todayString();
  return lectures
    .filter((lecture) => lecture.completedDate === today)
    .reduce((total, lecture) => total + (Number(lecture.minutes) || 0), 0);
}

function getLectureMinutesTotal() {
  return lectures.reduce((total, lecture) => total + (Number(lecture.minutes) || 0), 0);
}

function getDueReviews() {
  const today = todayString();

  return reviews.filter((review) => {
    return review.status === "pending" && review.dueDate <= today;
  });
}

function getNextReviewDate(itemId, itemType) {
  const pendingReviews = reviews
    .filter((review) => {
      return review.itemId === itemId &&
        review.itemType === itemType &&
        review.status === "pending";
    })
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  return pendingReviews.length > 0 ? pendingReviews[0].dueDate : "";
}

function getReviewCount(itemId, itemType) {
  const item = findItem(itemId, itemType);
  return item ? (Number(item.reviewEvents) || 0) : 0;
}

function countReviewedItems(type) {
  const reviewedItems = new Set();

  reviews.forEach((review) => {
    if (review.itemType === type && review.status === "completed") {
      reviewedItems.add(review.itemId);
    }
  });

  return reviewedItems.size;
}
function findItem(id, type) {
  if (type === "essay") return essays.find((item) => item.id === id);
  if (type === "mcq") return mcqs.find((item) => item.id === id);
  if (type === "flashcard") return flashcards.find((item) => item.id === id);
  if (type === "lecture") return lectures.find((item) => item.id === id);
  return null;
}

function getItemTitle(item, type) {
  if (!item) return "Missing Item";

  if (type === "essay") return item.title || "Untitled Essay";
  if (type === "mcq") return `${getSubjectName(item.subject)} MCQ Session`;
  if (type === "flashcard") return getFlashcardTitle(item);
  if (type === "lecture") return item.title || `${getSubjectName(item.subject)} Lecture Review`;

  return "Untitled Item";
}

function getFlashcardTitle(card) {
  if (!card) return "Flashcard Session";

  const subject = getSubjectName(card.subject);
  const source = card.source || "Flashcards";
  const range = card.cardRange || "";

  if (range) {
    return `${subject} · ${source} · Cards ${range}`;
  }

  return `${subject} · ${source} · Flashcard Session`;
}

function getReviewDetailLine(item, type) {
  if (!item) return "";

  if (type === "flashcard") {
    const source = item.source || "Flashcards";
    const range = item.cardRange ? `Cards ${item.cardRange}` : `${Number(item.count) || 0} cards`;
    return `${source} · ${range}`;
  }

  if (type === "mcq") {
    const source = item.source || "No source";
    const count = getMcqCountValue(item);
    const questionNumbers = item.questionNumbers ? ` · Questions ${item.questionNumbers}` : "";
    return `${source} · ${count} questions${questionNumbers}`;
  }

  if (type === "essay") {
    const source = item.source || "No source";
    const page = item.pageNumber ? `Page ${item.pageNumber}` : "No page";
    const question = item.questionNumber ? `Question ${item.questionNumber}` : "No question";
    return `${source} · ${page} · ${question}`;
  }

  return "";
}

function getTypeLabel(type) {
  if (type === "mcq") return "MCQ Session";
  if (type === "flashcard") return "Flashcard Session";
  if (type === "lecture") return "Lecture Review";
  return capitalize(type);
}

function getCurrentSessionInfo() {
  const cycleLength = studyCycle.length || 1;

  if (currentSession < 1) currentSession = 1;
  if (currentSession > cycleLength) currentSession = 1;

  const sessionPlan = studyCycle.find((item) => Number(item.day) === Number(currentSession)) || {
    day: currentSession,
    subjects: ["Unassigned"]
  };

  return {
    sessionNumber: currentSession,
    sessionPlan
  };
}

function getEssayGoal() {
  const mode = getCurrentStudyMode();
  return Number(studyGoals.essaysPerDay ?? mode.essaysPerDay ?? studyGoals.essayGoal ?? studyGoals.essays ?? 0);
}

function getMcqGoal() {
  const mode = getCurrentStudyMode();
  return Number(studyGoals.mcqsPerDay ?? mode.mcqsPerDay ?? studyGoals.mcqGoal ?? studyGoals.mcqs ?? 0);
}

function getFlashcardGoal() {
  const mode = getCurrentStudyMode();
  return Number(
    studyGoals.flashcardsPerDay ??
    mode.flashcardsPerDay ??
    studyGoals.flashcardGoal ??
    studyGoals.flashcards ??
    studyGoals.cardsPerDay ??
    0
  );
}

function getLectureGoal() {
  return Number(
    studyGoals.lectureMinutesPerDay ||
    studyGoals.lecturesPerDay ||
    studyGoals.lectureReviewsPerDay ||
    studyGoals.lectureGoal ||
    studyGoals.lectures ||
    0
  );
}

function getCurrentStudyMode() {
  return studyModes[currentStudyMode] || {};
}

function getCurrentStudyModeLabel() {
  const mode = getCurrentStudyMode();
  return mode.label || capitalize(currentStudyMode);
}

function normalizeSubjectSelection(selectedSubject, sourceText) {
  const inferredSubject = inferSubjectFromText(sourceText);

  if (inferredSubject && (!selectedSubject || selectedSubject === subjects[0]?.id)) {
    return inferredSubject;
  }

  return selectedSubject;
}

function inferSubjectFromText(text) {
  const value = String(text || "").toLowerCase();

  const matches = [
    ["constitutional", "constitutional_law"],
    ["con law", "constitutional_law"],
    ["civil procedure", "civil_procedure"],
    ["civ pro", "civil_procedure"],
    ["contracts", "contracts_sales"],
    ["sales", "contracts_sales"],
    ["criminal", "criminal_law_procedure"],
    ["evidence", "evidence"],
    ["real property", "real_property"],
    ["property", "real_property"],
    ["torts", "torts"],
    ["business", "business_associations"],
    ["community property", "community_property"],
    ["professional responsibility", "professional_responsibility"],
    ["remedies", "remedies"],
    ["trusts", "trusts"],
    ["wills", "wills_succession"],
    ["succession", "wills_succession"]
  ];

  const match = matches.find(([needle]) => value.includes(needle));
  return match ? match[1] : "";
}

function getCountFromRange(start, end) {
  const startNumber = Number(start);
  const endNumber = Number(end);

  if (!Number.isFinite(startNumber) || !Number.isFinite(endNumber)) {
    return 0;
  }

  if (endNumber < startNumber) {
    return 0;
  }

  return endNumber - startNumber + 1;
}
function getCountFromCardRange(range) {
  const match = String(range || "").match(/(\d+)\s*[-–]\s*(\d+)/);

  if (!match) return 0;

  const start = Number(match[1]);
  const end = Number(match[2]);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return 0;
  }

  return end - start + 1;
}

function createEmptyStudyLog() {
  return {
    configured: false,
    studentName: "",
    school: "",
    subject: "",
    startDate: "",
    numberOfWeeks: 18,
    requiredHours: 299,
    otherLabel: "Other",
    entries: []
  };
}

function normalizeStudyLog(value) {
  const base = createEmptyStudyLog();
  const source = value && typeof value === "object" ? value : {};

  return {
    configured: Boolean(source.configured),
    studentName: String(source.studentName || ""),
    school: String(source.school || ""),
    subject: String(source.subject || ""),
    startDate: String(source.startDate || ""),
    numberOfWeeks: Math.max(1, Number(source.numberOfWeeks || 18)),
    requiredHours: Math.max(0, Number(source.requiredHours || 299)),
    otherLabel: String(source.otherLabel || "Other"),
    entries: Array.isArray(source.entries) ? source.entries.map(normalizeStudyLogEntry) : []
  };
}

function normalizeStudyLogEntry(entry) {
  return {
    id: String(entry?.id || createId("study_log")),
    date: String(entry?.date || ""),
    activity: studyLogActivityIds.includes(entry?.activity) ? entry.activity : "other",
    minutes: Math.max(0, Number(entry?.minutes || 0)),
    notes: String(entry?.notes || ""),
    createdAt: String(entry?.createdAt || new Date().toISOString()),
    editedAt: entry?.editedAt ? String(entry.editedAt) : ""
  };
}

function setupStudyLog() {
  const setupForm = document.getElementById("study-log-setup-form");
  const resetButton = document.getElementById("study-log-reset-button");
  const weeksMinusButton = document.getElementById("study-log-weeks-minus");
  const weeksPlusButton = document.getElementById("study-log-weeks-plus");
  const hoursMinusButton = document.getElementById("study-log-hours-minus");
  const hoursPlusButton = document.getElementById("study-log-hours-plus");
  const editSetupButton = document.getElementById("study-log-edit-setup-button");
  const downloadButton = document.getElementById("study-log-print-button");
  const grid = document.getElementById("study-log-full-grid");

  if (setupForm) {
    setupForm.addEventListener("submit", handleStudyLogSetupSubmit);

    [
      "study-log-student-name",
      "study-log-school",
      "study-log-subject",
      "study-log-start-date",
      "study-log-weeks",
      "study-log-required-hours",
      "study-log-other-label"
    ].forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;

      input.addEventListener("input", renderStudyLogPreviewFromForm);
      input.addEventListener("change", renderStudyLogPreviewFromForm);
    });
  }

  if (resetButton) resetButton.addEventListener("click", resetStudyLog);

  if (weeksMinusButton) {
    weeksMinusButton.addEventListener("click", () => adjustStudyLogWeeks(-1));
  }

  if (weeksPlusButton) {
    weeksPlusButton.addEventListener("click", () => adjustStudyLogWeeks(1));
  }

  if (hoursMinusButton) {
    hoursMinusButton.addEventListener("click", () => adjustStudyLogRequiredHours(-1));
  }

  if (hoursPlusButton) {
    hoursPlusButton.addEventListener("click", () => adjustStudyLogRequiredHours(1));
  }

  if (editSetupButton) editSetupButton.addEventListener("click", editStudyLogSetup);
  if (downloadButton) downloadButton.addEventListener("click", downloadStudyLogXlsx);

  if (grid) {
    grid.addEventListener("focusin", handleStudyLogCellFocus);
    grid.addEventListener("change", handleStudyLogCellChange);
    grid.addEventListener("keydown", handleStudyLogCellKeydown);
  }

  renderStudyLogPreviewFromForm();
}

function populateStudyLogActivityDropdown() {
  const select = document.getElementById("study-log-entry-activity");
  if (!select) return;

  select.innerHTML = studyLogActivityIds.map((activityId) => {
    return `<option value="${escapeHtml(activityId)}">${escapeHtml(getStudyLogActivityLabel(activityId))}</option>`;
  }).join("");
}


function adjustStudyLogWeeks(amount) {
  const input = document.getElementById("study-log-weeks");
  if (!input) return;

  const currentValue = Number(input.value) || 1;
  const minimum = Number(input.min) || 1;
  const maximum = Number(input.max) || 52;
  const nextValue = Math.min(maximum, Math.max(minimum, currentValue + amount));

  input.value = String(nextValue);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function adjustStudyLogRequiredHours(amount) {
  const input = document.getElementById("study-log-required-hours");
  if (!input) return;

  const currentValue = Number(input.value) || 0;
  const minimum = Number(input.min) || 0;
  const maximum = Number(input.max) || 5000;
  const nextValue = Math.min(maximum, Math.max(minimum, currentValue + amount));

  input.value = String(nextValue);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function handleStudyLogSetupSubmit(event) {
  event.preventDefault();

  const startDate = getValue("study-log-start-date");
  const numberOfWeeks = Math.max(1, Number(getValue("study-log-weeks")) || 1);
  const requiredHours = Math.max(0, Number(getValue("study-log-required-hours")) || 0);

  if (!startDate) {
    setStudyLogMessage("Choose a start date.");
    return;
  }

  studyLog = {
    ...studyLog,
    configured: true,
    studentName: getValue("study-log-student-name"),
    school: getValue("study-log-school"),
    subject: getValue("study-log-subject"),
    startDate,
    numberOfWeeks,
    requiredHours,
    otherLabel: getValue("study-log-other-label") || "Other",
    entries: Array.isArray(studyLog.entries) ? studyLog.entries : []
  };

  populateStudyLogActivityDropdown();
  saveData();
  renderAll();
  renderStudyLogPreviewFromForm();
  setStudyLogMessage("");
}

function editStudyLogSetup() {
  fillStudyLogSetupForm();
  const panel = document.getElementById("study-log-setup-panel");
  if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetStudyLog() {
  if (!studyLog.configured && studyLog.entries.length === 0) return;

  const confirmed = window.confirm(
    "Reset the entire Study Log? This will permanently remove its setup and all time entries."
  );

  if (!confirmed) return;

  studyLog = createEmptyStudyLog();
  saveData();
  fillStudyLogSetupForm();
  renderAll();
}

function fillStudyLogSetupForm() {
  setFormValue("study-log-student-name", studyLog.studentName);
  setFormValue("study-log-school", studyLog.school);
  setFormValue("study-log-subject", studyLog.subject);

  const startDateInput = document.getElementById("study-log-start-date");
  if (startDateInput && !startDateInput.value) {
    startDateInput.value = studyLog.startDate || todayString();
  } else if (studyLog.startDate) {
    setFormValue("study-log-start-date", studyLog.startDate);
  }

  setFormValue("study-log-weeks", studyLog.numberOfWeeks || 18);
  setFormValue("study-log-required-hours", studyLog.requiredHours || 299);
  setFormValue("study-log-other-label", studyLog.otherLabel || "Other");
}

function setDefaultStudyLogEntryDate() {
  const input = document.getElementById("study-log-entry-date");
  if (!input || input.value) return;

  const today = todayString();

  if (!studyLog.configured) {
    input.value = today;
    return;
  }

  const endDate = addDays(studyLog.startDate, studyLog.numberOfWeeks * 7 - 1);

  if (today >= studyLog.startDate && today <= endDate) {
    input.value = today;
  } else {
    input.value = studyLog.startDate;
  }
}

function handleStudyLogCellFocus(event) {
  const input = event.target.closest(".bcc-study-time-input");
  if (!input || input.disabled) return;

  if (input.value === "0:00") {
    input.select();
  }
}

function handleStudyLogCellKeydown(event) {
  const input = event.target.closest(".bcc-study-time-input");
  if (!input || input.disabled) return;

  if (event.key === "Enter") {
    event.preventDefault();
    input.blur();
  }

  if (event.key === "Escape") {
    input.value = input.dataset.originalValue || "0:00";
    input.blur();
  }
}

function handleStudyLogCellChange(event) {
  const input = event.target.closest(".bcc-study-time-input");
  if (!input || input.disabled || !studyLog.configured) return;

  const date = input.dataset.date;
  const activity = input.dataset.activity;
  const parsedMinutes = parseStudyTimeInput(input.value);

  if (parsedMinutes === null) {
    input.value = input.dataset.originalValue || "0:00";
    setStudyLogMessage("Use H:MM, such as 2:30.");
    return;
  }

  setStudyLogCellMinutes(date, activity, parsedMinutes);
  input.value = formatMinutes(parsedMinutes);
  input.dataset.originalValue = input.value;

  saveData();
  renderAll();
  setStudyLogMessage("Study time saved.");
}

function parseStudyTimeInput(value) {
  const text = String(value || "").trim();

  if (text === "") return 0;

  if (/^\d+$/.test(text)) {
    return Number(text) * 60;
  }

  const match = text.match(/^(\d+)\s*:\s*(\d{1,2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

function setStudyLogCellMinutes(date, activity, minutes) {
  studyLog.entries = studyLog.entries.filter((entry) => {
    return !(entry.date === date && entry.activity === activity);
  });

  if (minutes > 0) {
    studyLog.entries.push({
      id: createId("study_log"),
      date,
      activity,
      minutes,
      notes: "",
      createdAt: new Date().toISOString(),
      editedAt: ""
    });
  }

  studyLog.entries.sort((a, b) => {
    return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
  });
}

function renderStudyLog() {
  const setupPanel = document.getElementById("study-log-setup-panel");
  const activeArea = document.getElementById("study-log-active-area");

  if (!setupPanel || !activeArea) return;

  setupPanel.hidden = false;
  activeArea.hidden = !studyLog.configured;

  if (studyLog.configured) {
    fillStudyLogSetupForm();

    const totals = calculateStudyLogTotals();
    const range = getStudyLogOverallRange();

    setText("study-log-required-hours-summary", Number(studyLog.requiredHours).toFixed(2));
    setText("study-log-total-hours", formatDecimalHours(totals.totalMinutes));
    setText("study-log-hours-remaining", Math.max(0, studyLog.requiredHours - totals.totalHours).toFixed(2));
    setText("study-log-completion-percent", `${totals.percentage.toFixed(2)}%`);
    setText("study-log-progress-label", `${totals.percentage.toFixed(2)}%`);
    const studyProgressBar = document.getElementById("study-log-progress-bar");
    if (studyProgressBar) studyProgressBar.style.width = `${Math.min(100, Math.max(0, totals.percentage))}%`;
    setText("study-log-needed-per-week", totals.neededPerRemainingWeek.toFixed(2));

    setText("study-log-heading", `${studyLog.subject || "Study Log"} · ${studyLog.studentName || "Student"}`);
    setText(
      "study-log-period-meta",
      `${studyLog.school ? `${studyLog.school} · ` : ""}${studyLog.numberOfWeeks} weeks · ${formatDate(range.start)}–${formatDate(range.end)} · ${Number(studyLog.requiredHours).toFixed(2)} required hours`
    );

    populateStudyLogActivityDropdown();
    renderStudyLogWeeklyTotals();
    renderStudyLogActivityTotals();
    setDefaultStudyLogEntryDate();
  }

  renderStudyLogPreviewFromForm();
}

function renderStudyLogPreviewFromForm() {
  const container = document.getElementById("study-log-full-grid");
  if (!container) return;

  const preview = getStudyLogPreviewSettings();
  const previousStudyLog = studyLog;

  const previewStudyLog = {
    ...studyLog,
    studentName: preview.studentName,
    school: preview.school,
    subject: preview.subject,
    startDate: preview.startDate,
    numberOfWeeks: preview.numberOfWeeks,
    requiredHours: preview.requiredHours,
    otherLabel: preview.otherLabel,
    entries: studyLog.configured ? studyLog.entries : []
  };

  studyLog = previewStudyLog;
  populateStudyLogActivityDropdown();
  renderStudyLogFullGrid();
  studyLog = previousStudyLog;
  populateStudyLogActivityDropdown();
}

function getStudyLogPreviewSettings() {
  const startDate = getValue("study-log-start-date") || todayString();
  const numberOfWeeks = Math.max(1, Number(getValue("study-log-weeks")) || 18);
  const requiredHours = Math.max(0, Number(getValue("study-log-required-hours")) || 299);

  return {
    studentName: getValue("study-log-student-name"),
    school: getValue("study-log-school"),
    subject: getValue("study-log-subject") || "Subject",
    startDate,
    numberOfWeeks,
    requiredHours,
    otherLabel: getValue("study-log-other-label") || "Other"
  };
}

function renderStudyLogEntries() {
  const list = document.getElementById("study-log-entry-list");
  if (!list) return;

  if (studyLog.entries.length === 0) {
    list.className = "bcc-list-empty";
    list.textContent = "No study time entered yet.";
    return;
  }

  list.className = "";
  list.innerHTML = studyLog.entries.slice(0, 40).map((entry) => {
    const weekNumber = getStudyLogWeekNumber(entry.date);

    return `
      <div class="bcc-item">
        <div class="bcc-item-title">
          ${escapeHtml(formatDate(entry.date))} · ${escapeHtml(getStudyLogActivityLabel(entry.activity))} · ${escapeHtml(formatMinutes(entry.minutes))}
        </div>
        <div class="bcc-item-meta">
          Week ${escapeHtml(weekNumber)}
          ${entry.notes ? ` · ${escapeHtml(entry.notes)}` : ""}
        </div>
        <div class="bcc-entry-button-row">
          <button type="button" class="bcc-small-button" onclick="startStudyLogEntryEdit('${escapeHtml(entry.id)}')">Edit</button>
          <button type="button" class="bcc-small-button" onclick="deleteStudyLogEntry('${escapeHtml(entry.id)}')">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}


function renderStudyLogFullGrid() {
  const container = document.getElementById("study-log-full-grid");
  if (!container) return;

  const weeks = calculateStudyLogWeeks();
  const isEditable = Boolean(studyLog.configured);

  container.innerHTML = weeks.map((week) => {
    const dates = Array.from({ length: 7 }, (_, dayIndex) => addDays(week.startDate, dayIndex));

    const rows = studyLogActivityIds.map((activityId) => {
      const dailyCells = dates.map((date) => {
        const minutes = studyLog.entries
          .filter((entry) => entry.date === date && entry.activity === activityId)
          .reduce((sum, entry) => sum + Number(entry.minutes || 0), 0);

        const formatted = formatMinutes(minutes);

        return `
          <td>
            <input
              class="bcc-study-time-input"
              type="text"
              inputmode="numeric"
              value="${escapeHtml(formatted)}"
              data-original-value="${escapeHtml(formatted)}"
              data-date="${escapeHtml(date)}"
              data-activity="${escapeHtml(activityId)}"
              aria-label="${escapeHtml(getStudyLogActivityLabel(activityId))}, ${escapeHtml(formatDate(date))}"
              ${isEditable ? "" : "disabled"}
            />
          </td>
        `;
      }).join("");

      const rowMinutes = studyLog.entries
        .filter((entry) =>
          entry.date >= week.startDate &&
          entry.date <= week.endDate &&
          entry.activity === activityId
        )
        .reduce((sum, entry) => sum + Number(entry.minutes || 0), 0);

      return `
        <tr>
          <th>${escapeHtml(getStudyLogActivityLabel(activityId))}</th>
          ${dailyCells}
          <td class="bcc-study-row-total">${formatDecimalHours(rowMinutes)}</td>
        </tr>
      `;
    }).join("");

    return `
      <div class="bcc-study-log-week-card">
        <div class="bcc-study-log-week-summary">
          <div><strong>Week ${week.weekNumber}</strong></div>
          <div>${escapeHtml(formatDateShort(week.startDate))}–${escapeHtml(formatDateShort(week.endDate))}</div>
          <div><span>Total Hrs / Wk</span><strong>${week.weekHours.toFixed(2)}</strong></div>
          <div><span>Total Hours</span><strong>${week.cumulativeHours.toFixed(2)}</strong></div>
          <div><span>Total %</span><strong>${week.percentage.toFixed(2)}%</strong></div>
        </div>

        <div class="bcc-study-log-table-wrap">
          <table class="bcc-study-log-matrix">
            <thead>
              <tr>
                <th>Activity</th>
                <th>Sun</th>
                <th>Mon</th>
                <th>Tue</th>
                <th>Wed</th>
                <th>Thu</th>
                <th>Fri</th>
                <th>Sat</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }).join("");
}

function renderStudyLogWeeklyTotals() {
  const body = document.getElementById("study-log-weekly-body");
  if (!body) return;

  const weeks = calculateStudyLogWeeks();

  body.innerHTML = weeks.map((week) => `
    <tr>
      <td>Week ${week.weekNumber}</td>
      <td>${escapeHtml(formatDateShort(week.startDate))}–${escapeHtml(formatDateShort(week.endDate))}</td>
      <td>${week.weekHours.toFixed(2)}</td>
      <td>${week.cumulativeHours.toFixed(2)}</td>
      <td>${week.percentage.toFixed(2)}%</td>
    </tr>
  `).join("");
}

function renderStudyLogActivityTotals() {
  const container = document.getElementById("study-log-activity-totals");
  if (!container) return;

  const activityTotals = calculateStudyLogActivityTotals();

  container.innerHTML = studyLogActivityIds.map((activityId) => `
    <div class="bcc-card">
      <div class="bcc-card-label">${escapeHtml(getStudyLogActivityLabel(activityId))}</div>
      <div class="bcc-study-log-activity-number">${activityTotals[activityId].toFixed(2)}</div>
    </div>
  `).join("");
}

function calculateStudyLogTotals() {
  const totalMinutes = studyLog.entries.reduce((total, entry) => total + Number(entry.minutes || 0), 0);
  const totalHours = totalMinutes / 60;
  const percentage = studyLog.requiredHours > 0
    ? (totalHours / studyLog.requiredHours) * 100
    : 0;

  const currentWeek = getCurrentStudyLogWeek();
  const remainingWeeks = Math.max(0, studyLog.numberOfWeeks - currentWeek + 1);
  const remainingHours = Math.max(0, studyLog.requiredHours - totalHours);
  const neededPerRemainingWeek = remainingWeeks > 0 ? remainingHours / remainingWeeks : 0;

  return {
    totalMinutes,
    totalHours,
    percentage,
    remainingWeeks,
    neededPerRemainingWeek
  };
}

function calculateStudyLogWeeks() {
  let cumulativeMinutes = 0;

  return Array.from({ length: studyLog.numberOfWeeks }, (_, index) => {
    const weekNumber = index + 1;
    const startDate = addDays(studyLog.startDate, index * 7);
    const endDate = addDays(startDate, 6);

    const weekMinutes = studyLog.entries
      .filter((entry) => entry.date >= startDate && entry.date <= endDate)
      .reduce((total, entry) => total + Number(entry.minutes || 0), 0);

    cumulativeMinutes += weekMinutes;

    const cumulativeHours = cumulativeMinutes / 60;
    const percentage = studyLog.requiredHours > 0
      ? (cumulativeHours / studyLog.requiredHours) * 100
      : 0;

    return {
      weekNumber,
      startDate,
      endDate,
      weekMinutes,
      weekHours: weekMinutes / 60,
      cumulativeMinutes,
      cumulativeHours,
      percentage
    };
  });
}

function calculateStudyLogActivityTotals() {
  const result = Object.fromEntries(studyLogActivityIds.map((id) => [id, 0]));

  studyLog.entries.forEach((entry) => {
    if (result[entry.activity] === undefined) result[entry.activity] = 0;
    result[entry.activity] += Number(entry.minutes || 0) / 60;
  });

  return result;
}

function getStudyLogActivityLabel(activityId) {
  const labels = {
    live_lectures: "Live Lectures",
    archived_lectures: "Archived Lectures",
    chat_sessions: "Chat Sessions",
    study_groups: "Study Groups",
    case_readings: "Case Readings",
    outline_prep: "Outline Prep",
    essay_prep: "Essay Prep",
    other: studyLog.otherLabel || "Other"
  };

  return labels[activityId] || activityId;
}

function getStudyLogOverallRange() {
  const start = studyLog.startDate;
  const end = start ? addDays(start, studyLog.numberOfWeeks * 7 - 1) : "";

  return { start, end };
}

function isDateInsideStudyLog(date) {
  const range = getStudyLogOverallRange();
  return Boolean(range.start && range.end && date >= range.start && date <= range.end);
}

function getStudyLogWeekNumber(date) {
  if (!studyLog.startDate || !date) return "";

  const start = new Date(`${studyLog.startDate}T00:00:00`);
  const target = new Date(`${date}T00:00:00`);
  const difference = Math.floor((target - start) / 86400000);

  return Math.floor(difference / 7) + 1;
}

function getCurrentStudyLogWeek() {
  if (!studyLog.configured) return 1;

  const today = todayString();

  if (today <= studyLog.startDate) return 1;

  const range = getStudyLogOverallRange();

  if (today > range.end) return studyLog.numberOfWeeks;

  return Math.min(studyLog.numberOfWeeks, Math.max(1, getStudyLogWeekNumber(today)));
}

function setStudyLogMessage(message) {
  const element = document.getElementById("study-log-entry-message");
  if (!element) return;
  element.textContent = message || "";
}

function formatMinutes(minutes) {
  const safeMinutes = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;

  return `${hours}:${String(remainder).padStart(2, "0")}`;
}

function formatDecimalHours(minutes) {
  return (Math.max(0, Number(minutes) || 0) / 60).toFixed(2);
}

function formatDateShort(dateString) {
  if (!dateString) return "";

  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString(undefined, {
    month: "2-digit",
    day: "2-digit",
    year: "2-digit"
  });
}

async function downloadStudyLogXlsx() {
  if (!studyLog.configured) return;

  if (!window.ExcelJS) {
    setStudyLogMessage("Excel export library did not load. Refresh the page and try again.");
    return;
  }

  setStudyLogMessage("Creating editable Excel study log…");

  try {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Drew's BarOS";
    workbook.created = new Date();

    const worksheet = workbook.addWorksheet("Study Log", {
      pageSetup: {
        paperSize: 1,
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.25,
          right: 0.25,
          top: 0.35,
          bottom: 0.35,
          header: 0.15,
          footer: 0.15
        }
      },
      views: [{ state: "frozen", ySplit: 5 }]
    });

    worksheet.properties.defaultRowHeight = 16;
    worksheet.columns = [
      { key: "activity", width: 24 },
      { key: "sun", width: 10 },
      { key: "mon", width: 10 },
      { key: "tue", width: 10 },
      { key: "wed", width: 10 },
      { key: "thu", width: 10 },
      { key: "fri", width: 10 },
      { key: "sat", width: 10 },
      { key: "total", width: 12 }
    ];

    const thinBorder = {
      top: { style: "thin", color: { argb: "FF222222" } },
      left: { style: "thin", color: { argb: "FF222222" } },
      bottom: { style: "thin", color: { argb: "FF222222" } },
      right: { style: "thin", color: { argb: "FF222222" } }
    };

    const blueFill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF9FD4E4" }
    };

    const lightFill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF2F2F2" }
    };

    worksheet.mergeCells("A1:I1");
    worksheet.getCell("A1").value = "Student Study Log";
    worksheet.getCell("A1").font = { name: "Arial", size: 18, bold: true };
    worksheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    worksheet.getRow(1).height = 28;

    worksheet.mergeCells("A2:C2");
    worksheet.getCell("A2").value = studyLog.studentName || "Student Name";
    worksheet.getCell("A2").font = { name: "Arial", size: 12, bold: true };

    worksheet.mergeCells("D2:F2");
    worksheet.getCell("D2").value = studyLog.school || "School";
    worksheet.getCell("D2").font = { name: "Arial", size: 11, bold: true };

    worksheet.mergeCells("G2:H2");
    worksheet.getCell("G2").value = studyLog.subject || "Subject";
    worksheet.getCell("E2").font = { name: "Arial", size: 12, bold: true };

    worksheet.getCell("I2").value = Number(studyLog.requiredHours);
    worksheet.getCell("I2").numFmt = '0.00';
    worksheet.getCell("I2").font = { name: "Arial", size: 11, bold: true };
    worksheet.getCell("I2").alignment = { horizontal: "right" };

    worksheet.mergeCells("A3:D3");
    worksheet.getCell("A3").value = "Hours Completed";
    worksheet.mergeCells("E3:F3");
    worksheet.getCell("E3").value = "Hours Remaining";
    worksheet.mergeCells("G3:I3");
    worksheet.getCell("G3").value = "Completion";

    ["A3", "E3", "G3"].forEach((address) => {
      const cell = worksheet.getCell(address);
      cell.fill = blueFill;
      cell.font = { name: "Arial", size: 10, bold: true };
      cell.alignment = { horizontal: "center" };
      cell.border = thinBorder;
    });

    worksheet.mergeCells("A4:D4");
    worksheet.mergeCells("E4:F4");
    worksheet.mergeCells("G4:I4");

    const weeks = calculateStudyLogWeeks();
    const weekRowRefs = [];
    let row = 6;

    weeks.forEach((week, weekIndex) => {
      const summaryRow = row;
      const valuesRow = row + 1;
      const headerRow = row + 2;
      const firstActivityRow = row + 3;
      const lastActivityRow = row + 10;

      worksheet.mergeCells(`A${summaryRow}:B${summaryRow}`);
      worksheet.getCell(`A${summaryRow}`).value = `Week ${week.weekNumber}`;

      worksheet.mergeCells(`C${summaryRow}:E${summaryRow}`);
      worksheet.getCell(`C${summaryRow}`).value =
        `${formatDateShort(week.startDate)} - ${formatDateShort(week.endDate)}`;

      worksheet.getCell(`F${summaryRow}`).value = "Total Hrs / Wk";
      worksheet.getCell(`G${summaryRow}`).value = "Total Hours";
      worksheet.mergeCells(`H${summaryRow}:I${summaryRow}`);
      worksheet.getCell(`H${summaryRow}`).value = "Total %";

      for (let col = 1; col <= 9; col += 1) {
        const cell = worksheet.getCell(summaryRow, col);
        cell.fill = blueFill;
        cell.font = { name: "Arial", size: 10, bold: true };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = thinBorder;
      }

      worksheet.getCell(`F${valuesRow}`).value = {
        formula: `SUM(I${firstActivityRow}:I${lastActivityRow})`,
        result: week.weekHours
      };

      const previousCumulativeCell = weekIndex === 0
        ? `F${valuesRow}`
        : weekRowRefs[weekIndex - 1].cumulative;

      worksheet.getCell(`G${valuesRow}`).value = {
        formula: weekIndex === 0
          ? `F${valuesRow}`
          : `${previousCumulativeCell}+F${valuesRow}`,
        result: week.cumulativeHours
      };

      worksheet.mergeCells(`H${valuesRow}:I${valuesRow}`);
      worksheet.getCell(`H${valuesRow}`).value = {
        formula: studyLog.requiredHours > 0
          ? `G${valuesRow}/$I$2`
          : "0",
        result: studyLog.requiredHours > 0 ? week.cumulativeHours / studyLog.requiredHours : 0
      };

      worksheet.getCell("I2").value = Number(studyLog.requiredHours);

      [`F${valuesRow}`, `G${valuesRow}`].forEach((address) => {
        const cell = worksheet.getCell(address);
        cell.numFmt = "0.00";
        cell.font = { bold: true };
        cell.alignment = { horizontal: "center" };
        cell.border = thinBorder;
      });

      worksheet.getCell(`H${valuesRow}`).numFmt = "0.00%";
      worksheet.getCell(`H${valuesRow}`).font = { bold: true };
      worksheet.getCell(`H${valuesRow}`).alignment = { horizontal: "center" };
      worksheet.getCell(`H${valuesRow}`).border = thinBorder;

      for (let col = 1; col <= 5; col += 1) {
        worksheet.getCell(valuesRow, col).border = thinBorder;
      }

      const dayHeaders = ["Activity", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Total"];
      dayHeaders.forEach((label, index) => {
        const cell = worksheet.getCell(headerRow, index + 1);
        cell.value = label;
        cell.fill = lightFill;
        cell.font = { name: "Arial", size: 10, bold: true };
        cell.alignment = { horizontal: "center" };
        cell.border = thinBorder;
      });

      const dates = Array.from({ length: 7 }, (_, dayIndex) =>
        addDays(week.startDate, dayIndex)
      );

      studyLogActivityIds.forEach((activityId, activityIndex) => {
        const activityRow = firstActivityRow + activityIndex;
        const activityCell = worksheet.getCell(activityRow, 1);

        activityCell.value = getStudyLogActivityLabel(activityId);
        activityCell.font = { name: "Arial", size: 10, bold: true };
        activityCell.alignment = { horizontal: "right" };
        activityCell.border = thinBorder;

        dates.forEach((date, dayIndex) => {
          const minutes = studyLog.entries
            .filter((entry) => entry.date === date && entry.activity === activityId)
            .reduce((sum, entry) => sum + Number(entry.minutes || 0), 0);

          const cell = worksheet.getCell(activityRow, dayIndex + 2);
          cell.value = minutes > 0 ? minutes / 1440 : 0;
          cell.numFmt = "[h]:mm";
          cell.alignment = { horizontal: "center" };
          cell.border = thinBorder;

          if (activityIndex % 2 === 0) {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: "FFF7F7F7" }
            };
          }
        });

        const totalCell = worksheet.getCell(activityRow, 9);
        totalCell.value = {
          formula: `SUM(B${activityRow}:H${activityRow})*24`,
          result: studyLog.entries
            .filter((entry) =>
              entry.date >= week.startDate &&
              entry.date <= week.endDate &&
              entry.activity === activityId
            )
            .reduce((sum, entry) => sum + Number(entry.minutes || 0), 0) / 60
        };
        totalCell.numFmt = "0.00";
        totalCell.alignment = { horizontal: "center" };
        totalCell.border = thinBorder;
      });

      weekRowRefs.push({
        weekly: `F${valuesRow}`,
        cumulative: `G${valuesRow}`,
        percentage: `H${valuesRow}`
      });

      row += 12;
    });

    const lastWeek = weekRowRefs[weekRowRefs.length - 1];

    worksheet.getCell("A4").value = {
      formula: lastWeek ? lastWeek.cumulative : "0",
      result: calculateStudyLogTotals().totalHours
    };
    worksheet.getCell("A4").numFmt = "0.00";

    worksheet.getCell("E4").value = {
      formula: `MAX(0,$I$2-${lastWeek ? lastWeek.cumulative : "0"})`,
      result: Math.max(0, studyLog.requiredHours - calculateStudyLogTotals().totalHours)
    };
    worksheet.getCell("E4").numFmt = "0.00";

    worksheet.getCell("G4").value = {
      formula: studyLog.requiredHours > 0
        ? `${lastWeek ? lastWeek.cumulative : "0"}/$I$2`
        : "0",
      result: studyLog.requiredHours > 0
        ? calculateStudyLogTotals().totalHours / studyLog.requiredHours
        : 0
    };
    worksheet.getCell("G4").numFmt = "0.00%";

    ["A4", "E4", "G4"].forEach((address) => {
      const cell = worksheet.getCell(address);
      cell.font = { name: "Arial", size: 13, bold: true };
      cell.alignment = { horizontal: "center" };
      cell.border = thinBorder;
    });

    const certificationStart = row + 1;

    worksheet.mergeCells(`A${certificationStart}:I${certificationStart}`);
    worksheet.getCell(`A${certificationStart}`).value =
      "Electronic Signature Agreement and Certification";
    worksheet.getCell(`A${certificationStart}`).font = {
      name: "Arial",
      size: 12,
      bold: true
    };
    worksheet.getCell(`A${certificationStart}`).fill = lightFill;
    worksheet.getCell(`A${certificationStart}`).border = thinBorder;

    worksheet.mergeCells(`A${certificationStart + 1}:I${certificationStart + 4}`);
    worksheet.getCell(`A${certificationStart + 1}`).value =
      "By signing this Study Log electronically, the student certifies under penalty of perjury that the information provided is true and correct and is an accurate representation and accounting of all law school study activities for the course period.";
    worksheet.getCell(`A${certificationStart + 1}`).alignment = {
      wrapText: true,
      vertical: "top"
    };
    worksheet.getCell(`A${certificationStart + 1}`).border = thinBorder;

    worksheet.mergeCells(`A${certificationStart + 6}:F${certificationStart + 6}`);
    worksheet.getCell(`A${certificationStart + 6}`).value = "Signature:";
    worksheet.mergeCells(`G${certificationStart + 6}:I${certificationStart + 6}`);
    worksheet.getCell(`G${certificationStart + 6}`).value = "Date:";

    worksheet.getCell(`A${certificationStart + 6}`).border = {
      bottom: { style: "thin", color: { argb: "FF222222" } }
    };
    worksheet.getCell(`G${certificationStart + 6}`).border = {
      bottom: { style: "thin", color: { argb: "FF222222" } }
    };

    worksheet.autoFilter = {
      from: "A5",
      to: "I5"
    };

    worksheet.headerFooter.oddFooter =
      `&L${studyLog.studentName || "Student"}${studyLog.school ? ` · ${studyLog.school}` : ""}&C${studyLog.subject || "Study Log"}&RPage &P of &N`;

    const safeSubject = (studyLog.subject || "study-log")
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase();

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob(
      [buffer],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${safeSubject || "study-log"}-${studyLog.startDate || todayString()}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setStudyLogMessage("Editable Excel study log downloaded.");
  } catch (error) {
    console.error("Excel export failed:", error);
    setStudyLogMessage("Could not create the Excel study log.");
  }
}

function getSubjectName(subjectId) {
  const subject = subjects.find((item) => item.id === subjectId);
  return subject ? subject.name : subjectId || "";
}

function getValue(id) {
  const element = document.getElementById(id);
  return element ? element.value.trim() : "";
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (!element) return;
  element.textContent = value;
}

function createId(prefix) {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
}

function todayString() {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function addDays(dateString, days) {
  const date = new Date(dateString + "T00:00:00");
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatDate(dateString) {
  if (!dateString) return "";

  const date = new Date(dateString + "T00:00:00");

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function capitalize(text) {
  if (!text) return "";
  return String(text).charAt(0).toUpperCase() + String(text).slice(1);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
const essayGridSubjects = [
  ["k", "K"],
  ["con", "Con"],
  ["rem", "Rem"],
  ["t", "T"],
  ["ba", "BA"],
  ["cr", "Crim"],
  ["evi", "Evi"]
];

function normalizeEssayGrid(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const clean = {};

  Object.entries(value).forEach(([key, checked]) => {
    if (checked === true) clean[key] = true;
  });

  return clean;
}

function clearEssayGrid() {
  const confirmed = window.confirm(
    "Clear all Essay Grid check marks? This will not delete anything from your Essays tracker or Reviews."
  );

  if (!confirmed) return;

  essayGrid = {};
  saveData();
  renderEssayGrid();
}

window.clearEssayGrid = clearEssayGrid;

function renderEssayGrid() {
  const container = document.getElementById("essay-grid-container");
  if (!container) return;

  container.innerHTML = "";

  const controls = document.createElement("div");
  controls.className = "bcc-essay-grid-controls";

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "bcc-small-button bcc-essay-grid-clear-button";
  clearButton.textContent = "Clear Grid";
  clearButton.addEventListener("click", clearEssayGrid);

  controls.appendChild(clearButton);
  container.appendChild(controls);

  const columns = document.createElement("div");
  columns.className = "bcc-essay-grid-columns";

  for (let n = 1; n <= 6; n++) {
    const column = document.createElement("section");
    column.className = "bcc-essay-grid-column";

    essayGridSubjects.forEach(([subjectId, label]) => {
      const row = document.createElement("label");
      row.className = "bcc-essay-grid-row";

      const text = document.createElement("span");
      text.className = "bcc-essay-grid-row-label";
      text.textContent = label;

      const number = document.createElement("span");
      number.className = "bcc-essay-grid-row-number";
      number.textContent = String(n);

      const checkbox = document.createElement("input");
      const key = `${n}:${subjectId}:done`;

      checkbox.type = "checkbox";
      checkbox.className = "bcc-essay-grid-check";
      checkbox.checked = essayGrid[key] === true;
      checkbox.setAttribute("aria-label", `${label}${n}`);

      checkbox.addEventListener("change", () => {
        if (checkbox.checked) {
          essayGrid[key] = true;
        } else {
          delete essayGrid[key];
        }

        saveData();
      });

      row.appendChild(text);
      row.appendChild(number);
      row.appendChild(checkbox);
      column.appendChild(row);
    });

    columns.appendChild(column);
  }

  container.appendChild(columns);
}


document.addEventListener('DOMContentLoaded',()=>{
 const a=document.getElementById('show-answer-btn');
 const r=document.getElementById('show-rule-btn');
 const n=document.getElementById('show-notes-btn');
 if(a){
  a.onclick=()=>{document.getElementById('study-answer').style.display='block';a.style.display='none';r.style.display='inline-block';};
  r.onclick=()=>{document.getElementById('study-rule').style.display='block';r.style.display='none';n.style.display='inline-block';};
  n.onclick=()=>{document.getElementById('study-notes').style.display='block';n.style.display='none';document.getElementById('study-rating').style.display='block';};
 }
});
/* ========================================
   BAR CYCLE — 26-WEEK SUBJECT ROTATION
   Saved through BarOS data -> Supabase
   ======================================== */

function normalizeBarCycleRotation(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};

    const clean = {};

    Object.entries(value).forEach(([key, checked]) => {
        if (checked === true) clean[key] = true;
    });

    return clean;
}

function setupBarCycleRotation() {
    const checkboxes = document.querySelectorAll('[data-bar-cycle-check]');

    checkboxes.forEach((checkbox) => {
        checkbox.addEventListener('change', () => {
            const key = checkbox.dataset.barCycleCheck;

            if (checkbox.checked) {
                barCycleRotation[key] = true;
            } else {
                delete barCycleRotation[key];
            }

            saveData();
            renderModelEssayCycleCounter();
        });
    });

    const modelEssayCycleSelect = document.getElementById('model-essay-cycle-count');

    if (modelEssayCycleSelect) {
        modelEssayCycleSelect.addEventListener('change', () => {
            Object.keys(barCycleRotation).forEach((key) => {
                if (key.startsWith('essay-grid-cycle-manual-')) {
                    delete barCycleRotation[key];
                }
            });

            const count = Math.max(0, Math.min(999, Number(modelEssayCycleSelect.value) || 0));

            if (count > 0) {
                barCycleRotation[`essay-grid-cycle-manual-${count}`] = true;
            }

            saveData();
        });
    }

    const clearButton = document.getElementById('bar-cycle-clear');

    if (clearButton) {
        clearButton.addEventListener('click', () => {
            Object.keys(barCycleRotation).forEach((key) => {
                if (!key.startsWith('essay-model-')) {
                    delete barCycleRotation[key];
                }
            });
            saveData();
            renderBarCycleRotation();
        });
    }

    const today = todayString();
    document.querySelectorAll('[data-cycle-date]').forEach((row) => {
        row.classList.toggle('today', row.dataset.cycleDate === today);
    });
}

function getModelEssayCycleCount() {
    const key = Object.keys(barCycleRotation).find((item) =>
        item.startsWith('essay-grid-cycle-manual-') && barCycleRotation[item] === true
    );

    if (!key) return 0;

    const count = Number(key.replace('essay-grid-cycle-manual-', ''));
    return Number.isFinite(count) ? Math.max(0, Math.min(999, count)) : 0;
}

function renderModelEssayCycleCounter() {
    const select = document.getElementById('model-essay-cycle-count');
    if (select) select.value = String(getModelEssayCycleCount());
}

/* User-added model essay answers: persisted alongside the existing BarOS checklist. */
function manualEssayKey(year, month, question, answer) {
    return `essay-model-manual-${year}-${month.toLowerCase()}-q${question}-${answer.toLowerCase()}`;
}
function renderManualModelEssays() {
    const host = document.getElementById('manual-model-essay-rows');
    if (!host) return;
    const entries = Object.keys(barCycleRotation).filter(key => key.startsWith('essay-model-manual-entry-'))
        .map(key => ({ key, id: key.slice('essay-model-manual-entry-'.length) }))
        .sort((a,b) => a.id.localeCompare(b.id));
    host.replaceChildren();
    for (const entry of entries) {
        const match = entry.id.match(/^(\d{4})-(february|july)-q([1-6])-([ab])$/);
        if (!match) continue;
        const [,year,month,question,answer] = match;
        const label = document.createElement('label');
        label.className = 'model-essay-list-row';
        const caption = document.createElement('span');
        caption.textContent = `${year} ${month[0].toUpperCase()+month.slice(1)} · Question ${question} · Answer ${answer.toUpperCase()}`;
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.dataset.barCycleCheck = 'essay-model-archive-' + entry.id;
        checkbox.checked = barCycleRotation[checkbox.dataset.barCycleCheck] === true;
        checkbox.setAttribute('aria-label', 'Complete ' + caption.textContent);
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) barCycleRotation[checkbox.dataset.barCycleCheck] = true;
            else delete barCycleRotation[checkbox.dataset.barCycleCheck];
            saveData(); updateModelEssayProgress();
        });
        const remove = document.createElement('button');
        remove.type = 'button'; remove.textContent = 'Delete';
        remove.setAttribute('aria-label', 'Delete ' + caption.textContent);
        remove.addEventListener('click', () => {
            delete modelEssayTitles[checkbox.dataset.barCycleCheck];
            delete barCycleRotation[entry.key];
            delete barCycleRotation[checkbox.dataset.barCycleCheck];
            saveData(); renderManualModelEssays(); updateModelEssayProgress();
        });
        label.append(caption, checkbox, remove); host.append(label);
        enhanceModelEssayRow(label);
    }
}
function openChecklistEssayGuide(key, caption) {
    const guidePaths = {
        'historical-essay-1987-february-q4-a': 'study-guides/february-1987-torts-q4.html',
        'historical-essay-1987-february-q4-b': 'study-guides/february-1987-torts-q4.html',
        'essay-model-archive-1987-february-q4-a': 'study-guides/february-1987-torts-q4.html',
        'essay-model-archive-1987-february-q4-b': 'study-guides/february-1987-torts-q4.html',
        'historical-essay-1996-february-q1-a': 'study-guides/february-1996-contracts-q1.html',
        'historical-essay-1996-february-q1-b': 'study-guides/february-1996-contracts-q1.html',
        'essay-model-archive-1996-february-q1-a': 'study-guides/february-1996-contracts-q1.html',
        'essay-model-archive-1996-february-q1-b': 'study-guides/february-1996-contracts-q1.html',
        'historical-essay-2005-february-q1-a': 'study-guides/february-2005-constitutional-law-q1.html',
        'historical-essay-2005-february-q1-b': 'study-guides/february-2005-constitutional-law-q1.html',
        'essay-model-archive-2005-february-q1-a': 'study-guides/february-2005-constitutional-law-q1.html',
        'essay-model-archive-2005-february-q1-b': 'study-guides/february-2005-constitutional-law-q1.html',
        'historical-essay-2000-july-q3-a': 'study-guides/july-2000-wills-trusts-q3.html',
        'historical-essay-2000-july-q3-b': 'study-guides/july-2000-wills-trusts-q3.html',
        'essay-model-archive-2000-july-q3-a': 'study-guides/july-2000-wills-trusts-q3.html',
        'essay-model-archive-2000-july-q3-b': 'study-guides/july-2000-wills-trusts-q3.html',

        'historical-essay-1992-february-q5-a': 'study-guides/february-1992-civil-procedure-q5.html',
        'historical-essay-1992-february-q5-b': 'study-guides/february-1992-civil-procedure-q5.html',
        'essay-model-archive-1992-february-q5-a': 'study-guides/february-1992-civil-procedure-q5.html',
        'essay-model-archive-1992-february-q5-b': 'study-guides/february-1992-civil-procedure-q5.html',

        'historical-essay-2009-july-q3-a': 'study-guides/july-2009-evidence-q3.html',
        'historical-essay-2009-july-q3-b': 'study-guides/july-2009-evidence-q3.html',
        'essay-model-archive-2009-july-q3-a': 'study-guides/july-2009-evidence-q3.html',
        'essay-model-archive-2009-july-q3-b': 'study-guides/july-2009-evidence-q3.html',
        'historical-essay-2001-february-q1-a': 'study-guides/february-2001-community-property-q1.html',
        'historical-essay-2001-february-q1-b': 'study-guides/february-2001-community-property-q1.html',
        'essay-model-archive-2001-february-q1-a': 'study-guides/february-2001-community-property-q1.html',
        'essay-model-archive-2001-february-q1-b': 'study-guides/february-2001-community-property-q1.html',
        'historical-essay-2011-july-q4-a': 'study-guides/july-2011-professional-responsibility-q4.html',
        'historical-essay-2011-july-q4-b': 'study-guides/july-2011-professional-responsibility-q4.html',
        'essay-model-archive-2011-july-q4-a': 'study-guides/july-2011-professional-responsibility-q4.html',
        'essay-model-archive-2011-july-q4-b': 'study-guides/july-2011-professional-responsibility-q4.html',
        'historical-essay-2000-february-q2-a': 'study-guides/february-2000-remedies-q2.html',
        'historical-essay-2000-february-q2-b': 'study-guides/february-2000-remedies-q2.html',
        'essay-model-archive-2000-february-q2-a': 'study-guides/february-2000-remedies-q2.html',
        'essay-model-archive-2000-february-q2-b': 'study-guides/february-2000-remedies-q2.html',
        'essay-model-archive-2010-july-q4-a': 'study-guides/business-associations-2.html',
        'essay-model-archive-2010-july-q4-b': 'study-guides/business-associations-2.html',
        'historical-essay-2009-july-q6-a': 'study-guides/july-2009-criminal-law-q6.html',
        'historical-essay-2009-july-q6-b': 'study-guides/july-2009-criminal-law-q6.html',
        'essay-model-archive-2009-july-q6-a': 'study-guides/july-2009-criminal-law-q6.html',
        'essay-model-archive-2009-july-q6-b': 'study-guides/july-2009-criminal-law-q6.html',
        'historical-essay-1996-february-q5-a': 'study-guides/february-1996-criminal-law-q5.html',
        'historical-essay-1996-february-q5-b': 'study-guides/february-1996-criminal-law-q5.html',
        'essay-model-archive-1996-february-q5-a': 'study-guides/february-1996-criminal-law-q5.html',
        'essay-model-archive-1996-february-q5-b': 'study-guides/february-1996-criminal-law-q5.html',
        'historical-essay-2007-february-q4-a': 'study-guides/february-2007-wills-q4.html',
        'historical-essay-2007-february-q4-b': 'study-guides/february-2007-wills-q4.html',
        'essay-model-archive-2007-february-q4-a': 'study-guides/february-2007-wills-q4.html',
        'essay-model-archive-2007-february-q4-b': 'study-guides/february-2007-wills-q4.html',
        'essay-model-archive-2012-february-q1-a': 'study-guides/february-2012-trusts-q1.html',
        'essay-model-archive-2012-february-q1-b': 'study-guides/february-2012-trusts-q1.html',
        'essay-model-archive-2012-february-q2-a': 'study-guides/february-2012-constitutional-law-q2.html',
        'essay-model-archive-2012-february-q2-b': 'study-guides/february-2012-constitutional-law-q2.html',
        'essay-model-archive-1987-july-q2-a': 'study-guides/civil-procedure-1.html',
        'essay-model-archive-1987-july-q2-b': 'study-guides/civil-procedure-1.html',
        'essay-model-archive-2004-july-q3-a': 'study-guides/wills-trusts-1.html',
        'essay-model-archive-2004-july-q3-b': 'study-guides/wills-trusts-1.html',
        'historical-essay-1987-july-q2-a': 'study-guides/civil-procedure-1.html',
        'historical-essay-1987-july-q2-b': 'study-guides/civil-procedure-1.html',
        'historical-essay-2004-july-q3-a': 'study-guides/wills-trusts-1.html',
        'historical-essay-2004-july-q3-b': 'study-guides/wills-trusts-1.html',
        'essay-model-archive-2011-july-q3-a': 'study-guides/july-2011-contracts-q3.html',
        'essay-model-archive-2011-july-q3-b': 'study-guides/july-2011-contracts-q3.html',
        'historical-essay-2011-july-q3-a': 'study-guides/july-2011-contracts-q3.html',
        'historical-essay-2011-july-q3-b': 'study-guides/july-2011-contracts-q3.html',
        'historical-essay-2010-july-q4-a': 'study-guides/business-associations-2.html',
        'historical-essay-2010-july-q4-b': 'study-guides/business-associations-2.html',
        'historical-essay-1994-february-q3-a': 'study-guides/february-1994-real-property-q3.html',
        'historical-essay-1994-february-q3-b': 'study-guides/february-1994-real-property-q3.html',
        'essay-model-archive-1994-february-q3-a': 'study-guides/february-1994-real-property-q3.html',
        'essay-model-archive-1994-february-q3-b': 'study-guides/february-1994-real-property-q3.html',
        'historical-essay-2005-july-q2-a': 'study-guides/july-2005-real-property-q2.html',
        'historical-essay-2005-july-q2-b': 'study-guides/july-2005-real-property-q2.html',
        'essay-model-archive-2005-july-q2-a': 'study-guides/july-2005-real-property-q2.html',
        'essay-model-archive-2005-july-q2-b': 'study-guides/july-2005-real-property-q2.html',
        'historical-essay-2003-july-q4-a': 'study-guides/july-2003-torts-q4.html',
        'historical-essay-2003-july-q4-b': 'study-guides/july-2003-torts-q4.html',
        'essay-model-archive-2003-july-q4-a': 'study-guides/july-2003-torts-q4.html',
        'essay-model-archive-2003-july-q4-b': 'study-guides/july-2003-torts-q4.html',
        'historical-essay-2005-february-q2-a': 'study-guides/february-2005-contracts-q2.html',
        'historical-essay-2005-february-q2-b': 'study-guides/february-2005-contracts-q2.html',
        'essay-model-archive-2005-february-q2-a': 'study-guides/february-2005-contracts-q2.html',
        'essay-model-archive-2005-february-q2-b': 'study-guides/february-2005-contracts-q2.html',
        'historical-essay-1995-july-q3-a': 'study-guides/july-1995-torts-q3.html',
        'historical-essay-1995-july-q3-b': 'study-guides/july-1995-torts-q3.html',
        'essay-model-archive-1995-july-q3-a': 'study-guides/july-1995-torts-q3.html',
        'essay-model-archive-1995-july-q3-b': 'study-guides/july-1995-torts-q3.html',
        'historical-essay-1985-july-q2-a': 'study-guides/july-1985-constitutional-law-q2.html',
        'historical-essay-1985-july-q2-b': 'study-guides/july-1985-constitutional-law-q2.html',
        'essay-model-archive-1985-july-q2-a': 'study-guides/july-1985-constitutional-law-q2.html',
        'essay-model-archive-1985-july-q2-b': 'study-guides/july-1985-constitutional-law-q2.html',
        'historical-essay-2001-july-q4-a': 'study-guides/july-2001-constitutional-law-q4.html',
        'historical-essay-2001-july-q4-b': 'study-guides/july-2001-constitutional-law-q4.html',
        'essay-model-archive-2001-july-q4-a': 'study-guides/july-2001-constitutional-law-q4.html',
        'essay-model-archive-2001-july-q4-b': 'study-guides/july-2001-constitutional-law-q4.html'
    };
    const modal = document.getElementById('model-essay-guide-modal');
    const frame = document.getElementById('model-essay-guide-frame');
    const empty = document.getElementById('model-essay-guide-empty');
    if (!modal || !frame || !empty) return;
    document.getElementById('model-essay-guide-title').textContent = caption;
    const path = guidePaths[key];
    frame.hidden = !path; empty.hidden = !!path;
    if (path) frame.src = path; else frame.removeAttribute('src');
    modal.hidden = false;
    document.body.classList.add('model-essay-modal-open');
    document.getElementById('model-essay-guide-close').focus();
}

const AVAILABLE_ESSAY_GUIDE_KEYS = new Set(["historical-essay-1987-february-q4-a","historical-essay-1987-february-q4-b","essay-model-archive-1987-february-q4-a","essay-model-archive-1987-february-q4-b","historical-essay-1996-february-q1-a","historical-essay-1996-february-q1-b","essay-model-archive-1996-february-q1-a","essay-model-archive-1996-february-q1-b","historical-essay-2001-february-q1-a","historical-essay-2001-february-q1-b","essay-model-archive-2001-february-q1-a","essay-model-archive-2001-february-q1-b","historical-essay-1994-february-q3-a","historical-essay-1994-february-q3-b","essay-model-archive-1994-february-q3-a","essay-model-archive-1994-february-q3-b","historical-essay-2009-july-q3-a","historical-essay-2009-july-q3-b","essay-model-archive-2009-july-q3-a","essay-model-archive-2009-july-q3-b","historical-essay-2000-february-q2-a","historical-essay-2000-february-q2-b","essay-model-archive-2000-february-q2-a","essay-model-archive-2000-february-q2-b","essay-model-archive-2010-july-q4-a","essay-model-archive-2010-july-q4-b","historical-essay-2009-july-q6-a", "historical-essay-2009-july-q6-b", "essay-model-archive-2009-july-q6-a", "essay-model-archive-2009-july-q6-b", "historical-essay-1996-february-q5-a", "historical-essay-1996-february-q5-b", "essay-model-archive-1996-february-q5-a", "essay-model-archive-1996-february-q5-b", "historical-essay-2007-february-q4-a", "historical-essay-2007-february-q4-b", "essay-model-archive-2007-february-q4-a", "essay-model-archive-2007-february-q4-b", "essay-model-archive-2012-february-q1-a", "essay-model-archive-2012-february-q1-b", "essay-model-archive-2012-february-q2-a", "essay-model-archive-2012-february-q2-b", "essay-model-archive-1987-july-q2-a", "essay-model-archive-1987-july-q2-b", "essay-model-archive-2004-july-q3-a", "essay-model-archive-2004-july-q3-b", "historical-essay-1987-july-q2-a", "historical-essay-1987-july-q2-b", "historical-essay-2004-july-q3-a", "historical-essay-2004-july-q3-b", "essay-model-archive-2011-july-q3-a", "essay-model-archive-2011-july-q3-b", "historical-essay-2011-july-q3-a", "historical-essay-2011-july-q3-b", "historical-essay-2010-july-q4-a", "historical-essay-2010-july-q4-b", "historical-essay-2005-july-q2-a", "historical-essay-2005-july-q2-b", "essay-model-archive-2005-july-q2-a", "essay-model-archive-2005-july-q2-b", "historical-essay-2003-july-q4-a", "historical-essay-2003-july-q4-b", "essay-model-archive-2003-july-q4-a", "essay-model-archive-2003-july-q4-b", "historical-essay-2001-july-q4-a", "historical-essay-2001-july-q4-b", "essay-model-archive-2001-july-q4-a", "essay-model-archive-2001-july-q4-b"]);
function markEssayGuideAvailable(button, key) {
  if (AVAILABLE_ESSAY_GUIDE_KEYS.has(key)) { button.classList.add("guide-available"); button.title = "Study guide available"; }
}
function enhanceModelEssayRow(row) {
    if (row.dataset.enhanced === 'yes') return;
    row.dataset.enhanced = 'yes';
    const checkbox = row.querySelector('input[data-bar-cycle-check]');
    const caption = row.querySelector('span');
    if (!checkbox || !caption) return;
    const key = checkbox.dataset.barCycleCheck;
    const original = caption.textContent;
    const parts = original.match(/^(\d{4} (?:February|July|October) · Question [1-6])(?: · Answer ([AB]))$/);
    if (!parts) return;
    const base = parts[1], answer = parts[2];
    const renderTitle = () => {
        const subject = modelEssayTitles[key] || '';
        caption.textContent = base + (subject ? ' ' + subject : '') + ' · Answer ' + answer;
        checkbox.setAttribute('aria-label', 'Complete ' + caption.textContent);
    };
    renderTitle();
    const actions = document.createElement('span'); actions.className = 'model-essay-row-actions';
    const guide = document.createElement('button'); guide.type = 'button'; guide.textContent = 'Guide'; markEssayGuideAvailable(guide, key); if (['essay-model-archive-2012-february-q2-a','essay-model-archive-2012-february-q2-b','essay-model-archive-2012-february-q1-a','essay-model-archive-2012-february-q1-b','essay-model-archive-1987-july-q2-a','essay-model-archive-1987-july-q2-b','essay-model-archive-2004-july-q3-a','essay-model-archive-2004-july-q3-b'].includes(key)) { guide.classList.add('guide-available'); guide.title = 'Study guide available'; }
    if (/^(?:historical-essay|essay-model-archive)-2001-july-q4-[ab]$/.test(key)) { guide.classList.add('guide-available'); guide.title = 'Study guide available'; }
    if (/^(?:historical-essay|essay-model-archive)-2011-july-q3-[ab]$/.test(key)) { guide.classList.add('guide-available'); guide.title = 'Study guide available'; }
    if (/^(?:historical-essay|essay-model-archive)-2007-february-q4-[ab]$/.test(key)) { guide.classList.add('guide-available'); guide.title = 'Study guide available'; }
    guide.addEventListener('click', e => { e.preventDefault(); openChecklistEssayGuide(key, caption.textContent); });
    const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = 'Edit';
    edit.addEventListener('click', e => {
        e.preventDefault();
        const value = window.prompt('Subject or topic for ' + base + ' · Answer ' + answer, modelEssayTitles[key] || '');
        if (value === null) return;
        const clean = value.trim().slice(0, 120);
        if (clean) modelEssayTitles[key] = clean; else delete modelEssayTitles[key];
        renderTitle(); saveData();
    });
    actions.append(guide, edit);
    row.insertBefore(actions, checkbox);
}
function enhanceAllModelEssayRows() {
    document.querySelectorAll('.model-essay-list-row').forEach(enhanceModelEssayRow);
}
function updateAnswerAndQuestionProgress(selector, targetId, noun) {
    const checks = [...document.querySelectorAll(selector)];
    const groups = new Map();
    for (const check of checks) {
        const key = check.dataset.barCycleCheck || '';
        // The final suffix identifies a selected answer, not a distinct essay or PT.
        const questionKey = key.replace(/-[ab]$/i, '');
        if (!groups.has(questionKey)) groups.set(questionKey, []);
        groups.get(questionKey).push(check);
    }
    const answered = checks.filter(c => c.checked).length;
    const finished = [...groups.values()].filter(group => group.every(c => c.checked)).length;
    const progress = document.getElementById(targetId);
    if (progress) {
        progress.textContent = `${finished} of ${groups.size} ${noun} completed · ${answered} of ${checks.length} model answers studied`;
    }
}
function updateModelEssayProgress() {
    updateAnswerAndQuestionProgress('[data-bar-cycle-check^="essay-model-archive-"]', 'model-essay-progress', 'essays');
}

function initializeManualModelEssays() {
    const form = document.getElementById('manual-model-essay-form');
    if (!form) return;
    const year = document.getElementById('manual-essay-year');
    for (let y=2012; y<=2026; y++) {
        const option = document.createElement('option'); option.value=String(y); option.textContent=String(y); year.append(option);
    }
    form.addEventListener('submit', event => {
        event.preventDefault();
        const y=Number(year.value), month=document.getElementById('manual-essay-month').value;
        const q=Number(document.getElementById('manual-essay-question').value);
        const answer=document.getElementById('manual-essay-answer').value;
        const message=document.getElementById('manual-essay-message');
        if (y < 2012 || y > 2026 || (month==='October' && y!==2020)) {
            message.textContent='Choose a valid examination date (October is used for 2020).'; return;
        }
        const id=manualEssayKey(y,month,q,answer).slice('essay-model-manual-'.length);
        const existing=document.querySelector(`[data-bar-cycle-check="essay-model-archive-${id}"]`);
        if (existing) { message.textContent='That answer is already listed.'; return; }
        barCycleRotation['essay-model-manual-entry-'+id]=true;
        saveData(); renderManualModelEssays(); updateModelEssayProgress();
        message.textContent='Essay added.';
    });
    renderManualModelEssays(); enhanceAllModelEssayRows(); updateModelEssayProgress();
}
document.addEventListener('DOMContentLoaded', initializeManualModelEssays);

function renderBarCycleRotation() {
    const checkboxes = document.querySelectorAll('[data-bar-cycle-check]');

    checkboxes.forEach((checkbox) => {
        const key = checkbox.dataset.barCycleCheck;
        checkbox.checked = barCycleRotation[key] === true;
    });

    renderModelEssayCycleCounter();
    renderManualModelEssays();
    enhanceAllModelEssayRows();
    updateModelEssayProgress();
    enhancePerformanceTestRows();
    updatePerformanceTestProgress();
    enhanceHistoricalEssayRows();
    updateHistoricalEssayProgress();
    refreshBasickLinkedChecks();
}

/* ========================================
   BAR CYCLE — TWO-DAY MCQ CHECKLIST
   ======================================== */

function barMcqStorageKey(checkId) {
    return userStorageKey('baros-mcq-' + checkId);
}

function refreshBarMcqChecklistForCurrentUser() {
    document.querySelectorAll('[data-mcq-check]').forEach((checkbox) => {
        checkbox.checked = localStorage.getItem(
            barMcqStorageKey(checkbox.dataset.mcqCheck)
        ) === 'true';
    });
}

function initializeBarMcqChecklist() {
    const checkboxes = document.querySelectorAll('[data-mcq-check]');

    refreshBarMcqChecklistForCurrentUser();

    checkboxes.forEach((checkbox) => {
        checkbox.addEventListener('change', () => {
            localStorage.setItem(
                barMcqStorageKey(checkbox.dataset.mcqCheck),
                checkbox.checked
            );
        });
    });

    const clearButton = document.getElementById('bar-mcq-clear');

    if (clearButton) {
        clearButton.addEventListener('click', () => {
            checkboxes.forEach((checkbox) => {
                checkbox.checked = false;
                localStorage.removeItem(
                    barMcqStorageKey(checkbox.dataset.mcqCheck)
                );
            });
        });
    }
}

document.addEventListener(
    'DOMContentLoaded',
    initializeBarMcqChecklist
);
/* Performance Test checklist: independent completion and editable titles */
function enhancePerformanceTestRows() {
 document.querySelectorAll('.pt-checklist-row').forEach(row => {
  if(row.dataset.enhanced==='yes')return; row.dataset.enhanced='yes';
  const caption=row.querySelector('span'); const check=row.querySelector('input'); const key=check.dataset.barCycleCheck;
  const original=caption.textContent; const base=original.replace(/ · (?:Performance Test|Question 1) · Answer [AB]$/, ' · Question 1'); const answer=original.slice(-1);
  const render=()=>{caption.textContent=base+(modelEssayTitles[key]?' '+modelEssayTitles[key]:'')+' · Answer '+answer;check.setAttribute('aria-label','Complete '+caption.textContent);};
  render(); const actions=document.createElement('span');actions.className='model-essay-row-actions';
  const guide=document.createElement('button');guide.type='button';guide.textContent='Guide';markEssayGuideAvailable(guide,key);if (['essay-model-archive-1987-july-q2-a','essay-model-archive-1987-july-q2-b','essay-model-archive-2004-july-q3-a','essay-model-archive-2004-july-q3-b'].includes(key)) {guide.classList.add('guide-available');guide.title='Study guide available';}if (/^(?:historical-essay|essay-model-archive)-2001-july-q4-[ab]$/.test(key)) { guide.classList.add('guide-available'); guide.title = 'Study guide available'; }
    if (/^(?:historical-essay|essay-model-archive)-2001-july-q4-[ab]$/.test(key)){guide.classList.add('guide-available');guide.title='Study guide available';}if (/^(?:historical-essay|essay-model-archive)-2011-july-q3-[ab]$/.test(key)){guide.classList.add('guide-available');guide.title='Study guide available';}guide.addEventListener('click',e=>{e.preventDefault();openChecklistEssayGuide(key,caption.textContent);});
  const edit=document.createElement('button');edit.type='button';edit.textContent='Edit';edit.addEventListener('click',e=>{e.preventDefault();const value=window.prompt('Topic for '+base+' · Answer '+answer,modelEssayTitles[key]||'');if(value===null)return;const clean=value.trim().slice(0,120);if(clean)modelEssayTitles[key]=clean;else delete modelEssayTitles[key];render();saveData();});
  actions.append(guide,edit);row.insertBefore(actions,check);
 });
}
function updatePerformanceTestProgress(){updateAnswerAndQuestionProgress('.pt-checklist-row input[data-bar-cycle-check]', 'performance-test-progress', 'performance tests');}
document.addEventListener('DOMContentLoaded',()=>{enhancePerformanceTestRows();updatePerformanceTestProgress();document.querySelectorAll('.pt-checklist-row input').forEach(c=>c.addEventListener('change',updatePerformanceTestProgress));});

/* Independent historical essay checklist, retaining existing BarOS storage and guide system. */
function enhanceHistoricalEssayRows() {
 document.querySelectorAll('.historical-essay-row').forEach(row => {
  if (row.dataset.enhanced === 'yes') return; row.dataset.enhanced='yes';
  const caption=row.querySelector('span'), check=row.querySelector('input');
  const key=check.dataset.barCycleCheck, original=caption.textContent;
  const parts=original.match(/^(.* · Question [1-5]) · Answer ([AB])$/);
  if(!parts)return;const base=parts[1],answer=parts[2];
  const render=()=>{caption.textContent=base+(modelEssayTitles[key]?' '+modelEssayTitles[key]:'')+' · Answer '+answer;check.setAttribute('aria-label','Complete '+caption.textContent);};
  render();const actions=document.createElement('span');actions.className='model-essay-row-actions';
  const guide=document.createElement('button');guide.type='button';guide.textContent='Guide';markEssayGuideAvailable(guide,key);if (['historical-essay-1987-july-q2-a','historical-essay-1987-july-q2-b','historical-essay-2004-july-q3-a','historical-essay-2004-july-q3-b','historical-essay-2010-july-q4-a','historical-essay-2010-july-q4-b'].includes(key)){guide.classList.add('guide-available');guide.title='Study guide available';}if (/^(?:historical-essay|essay-model-archive)-2001-july-q4-[ab]$/.test(key)) { guide.classList.add('guide-available'); guide.title = 'Study guide available'; }
    if (/^(?:historical-essay|essay-model-archive)-2001-july-q4-[ab]$/.test(key)){guide.classList.add('guide-available');guide.title='Study guide available';}if (/^(?:historical-essay|essay-model-archive)-2011-july-q3-[ab]$/.test(key)){guide.classList.add('guide-available');guide.title='Study guide available';}guide.addEventListener('click',e=>{e.preventDefault();openChecklistEssayGuide(key,caption.textContent);});
  const edit=document.createElement('button');edit.type='button';edit.textContent='Edit';edit.addEventListener('click',e=>{e.preventDefault();const value=window.prompt('Subject or topic for '+base+' · Answer '+answer,modelEssayTitles[key]||'');if(value===null)return;const clean=value.trim().slice(0,120);if(clean)modelEssayTitles[key]=clean;else delete modelEssayTitles[key];render();saveData();});
  actions.append(guide,edit);row.insertBefore(actions,check);
 });
}
function updateHistoricalEssayProgress(){updateAnswerAndQuestionProgress('.historical-essay-row input[data-bar-cycle-check]', 'historical-essay-progress', 'essays');}
document.addEventListener('DOMContentLoaded',()=>{enhanceHistoricalEssayRows();updateHistoricalEssayProgress();document.querySelectorAll('.historical-essay-row input').forEach(c=>c.addEventListener('change',updateHistoricalEssayProgress));});


// Basick 12-subject x 6-essay tracker. Keep stable saved keys for existing checkmarks.
const BASICK_DATES = [["Feb 1996", "Jul 2009", "Feb 2003", "Jul 1993", "Jul 1999", "Jul 1994"], ["Feb 1993", "Jul 2009", "Jul 2005", "Jul 1999", "Feb 2002", "Feb 1998"], ["Jul 1998", "Jul 2010", "Feb 1997", "Feb 2002", "Feb 1999", "Jul 2005"], ["Jul 2008", "Feb 2000", "Feb 2002", "Jul 1986", "Jul 2007", "Feb 1998"], ["Jul 1987", "Feb 1992", "Feb 1994", "Feb 2002", "Jul 1999", "Feb 2004"], ["Jul 2005", "Feb 1994", "Jul 2008", "Jul 2001", "Jul 2007", "Feb 2005"], ["Jul 2006", "Jul 2011", "Jul 1993", "Feb 1990", "Feb 2005", "Feb 2001"], ["Feb 2008", "Feb 2001", "Jul 1990", "Jul 1992", "Feb 1997", "Feb 2000"], ["Jul 2004", "Jul 2000", "Jul 2003", "Feb 2008", "Feb 2010", "Feb 2007"], ["Jul 1985", "Feb 2005", "Feb 2002", "Jul 2006", "Jul 2009", "Jul 2001"], ["Feb 2005", "Feb 1996", "Feb 2006", "Jul 2005", "Feb 2000", "Jul 2011"], ["Jul 1995", "Feb 1987", "Jul 1993", "Jul 2007", "Feb 2009", "Jul 2003"]];
const BASICK_SUBJECTS = ["Criminal Law & Procedure","Evidence","Business Associations","Remedies","Civil Procedure","Real Property","Professional Responsibility","Community Property","Wills & Trusts","Constitutional Law","Contracts","Torts"];
// Basick's selected question numbers, in the same subject order as BASICK_DATES.
const BASICK_QUESTIONS = [[5,6,3,2,1,3],[3,3,4,4,6,3],[5,4,1,3,4,3],[4,2,2,5,5,1],[2,5,6,1,2,6],[2,3,5,2,1,5],[5,4,4,3,4,5],[5,1,3,1,6,1],[3,3,6,4,3,4],[2,1,5,2,4,4],[2,1,5,5,5,3],[3,4,1,2,4,4]];
function basickLinkedInput(si, essay, answer) {
  const date=BASICK_DATES[si]?.[essay-1];
  const question=BASICK_QUESTIONS[si]?.[essay-1];
  if (!date || !question) return null;
  const [month,year]=date.split(" ");
  const prefix=`historical-essay-${year}-${month==='Feb'?'february':'july'}-q${question}`;
  return document.querySelector(`input[data-bar-cycle-check="${prefix}-${answer}"]`)
    || document.querySelector(`input[data-bar-cycle-check="essay-model-archive-${year}-${month==='Feb'?'february':'july'}-q${question}-${answer}"]`);
}
// Each essay has 18 independent cycle slots. Do not derive them from A/B or SR.
const BASICK_CYCLE_COUNT = 18;
function normalizeBasickCycleChecks(raw) {
  const valid = {};
  if (!raw || typeof raw !== "object") return valid;
  for (const [key, entry] of Object.entries(raw)) {
    if (!/^(?:[0-9]|1[01])-[1-6]-(?:[1-9]|1[0-8])$/.test(key)) continue;
    if (typeof entry?.checked !== "boolean" || !Number.isFinite(entry.updatedAt) || entry.updatedAt < 0) continue;
    valid[key] = {checked:entry.checked, updatedAt:entry.updatedAt};
  }
  return valid;
}
function mergeBasickCycleChecks(local, remote) {
  const merged = normalizeBasickCycleChecks(local);
  for (const [key, entry] of Object.entries(normalizeBasickCycleChecks(remote))) {
    if (!merged[key] || entry.updatedAt > merged[key].updatedAt) merged[key] = entry;
  }
  return merged;
}
function updateBasickCount() {
  const el=document.getElementById("basick-answer-count");
  if (!el) return;
  const count=Object.values(basickCycleChecks).filter(entry=>entry.checked).length;
  const total=BASICK_DATES.reduce((sum,row)=>sum+row.length,0)*BASICK_CYCLE_COUNT;
  el.textContent=`${count.toLocaleString("en-US")} / ${total.toLocaleString("en-US")} reviews`;
}
function refreshBasickLinkedChecks() {
  // Kept as the archive renderer's compatibility hook, but the new review
  // checkboxes must never inherit archive A/B checks.
  document.querySelectorAll("[data-basick-cycle-key]").forEach(box=>{
    box.checked=basickCycleChecks[box.dataset.basickCycleKey]?.checked===true;
  });
  updateBasickCount();
}
// Basick guide links are derived from the essay's actual date/question, not its grid position.
// Only link to guide files confirmed present in this repository.
const BASICK_GUIDE_PATHS = Object.freeze({
  "1987-february-q4": "study-guides/february-1987-torts-q4.html",
  "1996-february-q1": "study-guides/february-1996-contracts-q1.html",
  "1992-february-q5": "study-guides/february-1992-civil-procedure-q5.html",
  "1994-february-q3": "study-guides/february-1994-real-property-q3.html",
  "2000-february-q2": "study-guides/february-2000-remedies-q2.html",
  "2009-july-q3": "study-guides/july-2009-evidence-q3.html",
  "2009-july-q6": "study-guides/july-2009-criminal-law-q6.html",
  "2005-february-q2": "study-guides/february-2005-contracts-q2.html",
  "1995-july-q3": "study-guides/july-1995-torts-q3.html",
  "1985-july-q2": "study-guides/july-1985-constitutional-law-q2.html",
  "1996-february-q5": "study-guides/february-1996-criminal-law-q5.html",
  "1993-february-q3": "study-guides/february-1993-evidence-q3.html",
  "1998-july-q5": "study-guides/july-1998-business-associations-q5.html",
  "2008-july-q4": "study-guides/july-2008-remedies-q4.html",
  "2010-july-q4": "study-guides/business-associations-2.html",
  "1987-july-q2": "study-guides/civil-procedure-1.html",
  "2004-july-q3": "study-guides/wills-trusts-1.html",
  "2007-february-q4": "study-guides/february-2007-wills-q4.html",
  "2012-february-q1": "study-guides/february-2012-trusts-q1.html",
  "2012-february-q2": "study-guides/february-2012-constitutional-law-q2.html",
  "2011-july-q3": "study-guides/july-2011-contracts-q3.html",
  "2005-july-q2": "study-guides/july-2005-real-property-q2.html",
  "2008-february-q5": "study-guides/february-2008-community-property-q5.html",
  "2005-february-q1": "study-guides/february-2005-constitutional-law-q1.html",
  "2000-july-q3": "study-guides/july-2000-wills-trusts-q3.html",
  "2001-february-q1": "study-guides/february-2001-community-property-q1.html",
  "2011-july-q4": "study-guides/july-2011-professional-responsibility-q4.html",
  "2006-july-q5": "study-guides/july-2006-professional-responsibility-q5.html",
  "2003-july-q4": "study-guides/july-2003-torts-q4.html",
  "2001-july-q4": "study-guides/july-2001-constitutional-law-q4.html"
});
function basickGuidePath(date, question) {
  const [month,year]=date.split(" ");
  return BASICK_GUIDE_PATHS[`${year}-${month==='Feb'?'february':'july'}-q${question}`] || null;
}
function openBasickGuide(path, caption) {
  const modal=document.getElementById('model-essay-guide-modal');
  const frame=document.getElementById('model-essay-guide-frame');
  const empty=document.getElementById('model-essay-guide-empty');
  const title=document.getElementById('model-essay-guide-title');
  const close=document.getElementById('model-essay-guide-close');
  if (!modal || !frame || !empty || !title || !close) return;
  title.textContent=caption;
  frame.hidden=false;
  empty.hidden=true;
  frame.src=path;
  modal.hidden=false;
  document.body.classList.add('model-essay-modal-open');
  close.focus();
}
function renderBasickTracker() {
  const root=document.getElementById("basick-answer-grid");
  if (!root) return;
  root.replaceChildren();
  const table=document.createElement("table"); table.className="basick-mini-table";
  const head=document.createElement("thead"), hr=document.createElement("tr");
  ["Subject","1","2","3","4","5","6"].forEach(t=>{const th=document.createElement("th");th.textContent=t;hr.appendChild(th);});
  head.appendChild(hr);table.appendChild(head);
  const body=document.createElement("tbody");
  BASICK_SUBJECTS.forEach((subject,si)=>{
    const tr=document.createElement("tr"),name=document.createElement("td");
    name.textContent=subject;tr.appendChild(name);
    BASICK_DATES[si].forEach((date,ei)=>{
      const essay=ei+1, cell=document.createElement("td");
      cell.style.cssText="vertical-align:top;text-align:center;padding-top:5px;padding-bottom:5px";
      const stack=document.createElement("div"); stack.className="basick-cycle-stack";
      const dateEl=document.createElement("div");dateEl.className="basick-mini-date";dateEl.textContent=`${date} · Q${BASICK_QUESTIONS[si][ei]}`;
      const cycles=document.createElement("div"); cycles.className="basick-cycle-checks";
      cycles.setAttribute("role","group");
      cycles.setAttribute("aria-label",`${subject} · ${date} Q${BASICK_QUESTIONS[si][ei]} · 18 review cycles`);
      for (let cycle=1;cycle<=BASICK_CYCLE_COUNT;cycle++) {
        const key=`${si}-${essay}-${cycle}`;
        const box=document.createElement("input"); box.type="checkbox"; box.dataset.basickCycleKey=key;
        const label=`${subject} · ${date} Q${BASICK_QUESTIONS[si][ei]} · Cycle ${cycle}, week ${essay} · Answers A & B reviewed`;
        box.title=label; box.setAttribute("aria-label",label);
        box.checked=basickCycleChecks[key]?.checked===true;
        box.addEventListener("change",()=>{
          // Retain explicit unchecked values to prevent an older cloud save
          // from restoring a check the user has removed.
          basickCycleChecks[key]={checked:box.checked,updatedAt:Math.max(Date.now(),(basickCycleChecks[key]?.updatedAt||0)+1)};
          saveData(); updateBasickCount();
        });
        cycles.appendChild(box);
      }
      const guidePath=basickGuidePath(date,BASICK_QUESTIONS[si][ei]);
      const controls=document.createElement("div"); controls.className="basick-cycle-actions";
      if (guidePath) {
        const guide=document.createElement("button");
        guide.type="button";
        guide.textContent="Guide";
        guide.className="guide-available";
        guide.title="Open existing combined Answers A and B study guide";
        guide.addEventListener("click",()=>openBasickGuide(guidePath,`${subject} · ${date} · Q${BASICK_QUESTIONS[si][ei]} · Answers A & B`));
        controls.appendChild(guide);
        window.barosEssaySRButton?.(controls,subject,date,BASICK_QUESTIONS[si][ei]);
      }
      stack.append(dateEl,cycles,controls);
      cell.appendChild(stack);
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  });
  table.appendChild(body);root.appendChild(table);
  refreshBasickLinkedChecks();
}
function renderBasickColumnRotation() {
  const root = document.getElementById("basick-column-rotation");
  if (!root) return;
  root.replaceChildren();
  const startDate = new Date(Date.UTC(2026, 10, 1));
  const formatDate = date => date.toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});
  for (let i = 0; i < 10; i++) {
    const from = new Date(startDate.getTime() + i * 42 * 86400000);
    const to = new Date(from.getTime() + 41 * 86400000);
    const row = document.createElement("div");
    row.className = "basick-rotation-row";
    const heading = document.createElement("strong");
    heading.textContent = `Period ${i + 1}`;
    const dates = document.createElement("span");
    dates.className = "basick-rotation-dates";
    dates.textContent = `${formatDate(from)} – ${formatDate(to)}`;
    const label = document.createElement("label");
    label.className = "basick-rotation-option";
    const box = document.createElement("input");
    box.type = "checkbox";
    const key = `six-week-2026-27-${i + 1}`;
    box.checked = !!basickColumnRotation[key];
    box.setAttribute("aria-label", `Period ${i + 1}, ${formatDate(from)} to ${formatDate(to)}, complete`);
    box.addEventListener("change", () => {
      if (box.checked) basickColumnRotation[key] = true;
      else delete basickColumnRotation[key];
      saveData();
    });
    label.append(box, document.createTextNode("Complete"));
    row.append(heading, dates, label);
    root.appendChild(row);
  }
  const note = document.createElement("p");
  note.className = "basick-rotation-note";
  note.textContent = "Dec 26–31, 2027: final review / catch-up (6 days after the ten six-week periods).";
  root.appendChild(note);
}
document.addEventListener("DOMContentLoaded",()=>{
  renderBasickColumnRotation();
  renderBasickTracker();
  document.addEventListener("change",e=>{
    if(e.target.matches('input[data-bar-cycle-check]')) refreshBasickLinkedChecks();
  });
});



/* Numbered MCQ checklist. Old session records remain untouched for history and statistics. */
const mcqChecklistColumns = [
  { id: 'constitution', title: 'Constitution', start: 1, end: 48 },
  { id: 'criminal', title: 'Crim & Pro', start: 1, end: 65 },
  { id: 'evidence', title: 'Evidence', start: 1, end: 58 },
  { id: 'property', title: 'Real Prop', start: 1, end: 54 },
  { id: 'torts', title: 'Torts', start: 1, end: 59 },
  { id: 'mbe1', title: 'MBE 1–50', start: 1, end: 50 },
  { id: 'mbe2', title: 'MBE 51–100', start: 51, end: 100 },
  { id: 'mbe3', title: 'MBE 101–150', start: 101, end: 150 },
  { id: 'mbe4', title: 'MBE 151–200', start: 151, end: 200 }
];
function normalizeMcqChecklist(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const valid = {};
  const definitions = [
    ['constitution',1,48],['criminal',1,65],['evidence',1,58],
    ['property',1,54],['torts',1,59],['mbe1',1,50],
    ['mbe2',51,100],['mbe3',101,150],['mbe4',151,200]
  ];
  for (const [id,start,end] of definitions) {
    const checked = value[id];
    if (!Array.isArray(checked)) continue;
    valid[id] = [...new Set(checked.filter(n => Number.isInteger(n) && n >= start && n <= end))];
  }
  return valid;
}
function normalizeMcqRatings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = {};
  for (const col of mcqChecklistColumns) {
    const ratings = value[col.id];
    if (!ratings || typeof ratings !== 'object' || Array.isArray(ratings)) continue;
    result[col.id] = {};
    for (const [question, rating] of Object.entries(ratings)) {
      const n = Number(question);
      if (Number.isInteger(n) && n >= col.start && n <= col.end && [1,2,3].includes(rating)) {
        result[col.id][n] = rating;
      }
    }
  }
  return result;
}
function renderNumberedMcqChecklist() {
  const root = document.getElementById('mcq-numbered-grid');
  if (!root) return;
  root.replaceChildren();
  for (const col of mcqChecklistColumns) {
    const section = document.createElement('div');
    section.className = 'mcq-numbered-column';
    const title = document.createElement('div');
    title.className = 'mcq-numbered-title';
    const name = document.createElement('strong');
    name.textContent = col.title;
    const progress = document.createElement('span');
    progress.className = 'mcq-numbered-progress';
    const updateProgress = () => {
      progress.textContent = `${(mcqChecklist[col.id] || []).length}/${col.end-col.start+1}`;
    };
    title.append(name, progress);
    section.append(title);
    for (let n = col.start; n <= col.end; n++) {
      const label = document.createElement('label');
      label.className = 'mcq-numbered-row';
      const number = document.createElement('span');
      number.textContent = String(n);
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = (mcqChecklist[col.id] || []).includes(n);
      checkbox.setAttribute('aria-label', `${col.title}, question ${n} completed`);
      checkbox.addEventListener('change', () => {
        const values = new Set(mcqChecklist[col.id] || []);
        if (checkbox.checked) values.add(n); else values.delete(n);
        mcqChecklist[col.id] = [...values].sort((a,b) => a-b);
        updateProgress();
        saveData();
      });
      const stars = document.createElement('span');
      stars.className = 'mcq-rating-stars';
      stars.setAttribute('role', 'group');
      stars.setAttribute('aria-label', `${col.title}, question ${n} rating`);
      const ratingButtons = [];
      const refreshRating = () => {
        const rating = mcqRatings[col.id]?.[n] || 0;
        ratingButtons.forEach((button, i) => {
          button.classList.toggle('is-rated', i < rating);
          button.setAttribute('aria-pressed', String(i + 1 === rating));
        });
      };
      for (let r = 1; r <= 3; r++) {
        const star = document.createElement('button');
        star.type = 'button';
        star.className = 'mcq-rating-star';
        star.textContent = '★';
        star.title = ['Incorrect or guessed', 'Correct but uncertain', 'Correct and understood'][r-1];
        star.setAttribute('aria-label', `${r} of 3 stars: ${star.title}`);
        star.addEventListener('click', () => {
          if (!mcqRatings[col.id]) mcqRatings[col.id] = {};
          // A second click on the selected rating clears it.
          const next = mcqRatings[col.id][n] === r ? 0 : r;
          if (next) mcqRatings[col.id][n] = next;
          else delete mcqRatings[col.id][n];
          refreshRating();
          saveData();
        });
        ratingButtons.push(star);
        stars.append(star);
      }
      refreshRating();
      label.append(number, checkbox, stars);
      section.append(label);
    }
    updateProgress();
    root.append(section);
  }
}
document.addEventListener('DOMContentLoaded', () => {
  // Render after the application's asynchronous initial data load.
  const root = document.getElementById('mcq-numbered-grid');
  if (!root) return;
  renderNumberedMcqChecklist();
});
