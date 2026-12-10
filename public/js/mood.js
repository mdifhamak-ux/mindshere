/**
 * MindSphere AI — Mood Tracker & Wellness Charts Module
 *
 * - Daily mood check-in (Happy, Calm, Neutral, Sad, Anxious, Angry) + optional note
 * - List & Calendar history views
 * - Chart.js visualizations for Mood Trends (7 / 30 days) and Stress Score History
 * - Scoped strictly to the signed-in user's records
 */

import { getCurrentUser } from "./auth.js";
import {
  saveMoodEntry,
  getMoodEntries,
  deleteMoodEntry,
  getStressResults,
} from "./storage.js";

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function formatDateTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function toDayKey(dateInput) {
  const d = new Date(dateInput);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function initMoodTracker({ showToast }) {
  let selectedMood = null;
  let moodEntries = [];
  let stressResults = [];
  let moodRangeDays = 7;
  let historyViewMode = "list"; // "list" | "calendar"
  let calendarCursor = new Date();
  calendarCursor.setDate(1);

  let moodChartInstance = null;
  let stressChartInstance = null;

  const authGate = document.getElementById("mood-auth-gate");
  const workspace = document.getElementById("mood-workspace");

  const moodForm = document.getElementById("mood-form");
  const moodOptionBtns = document.querySelectorAll(".mood-option");
  const moodNoteInput = document.getElementById("mood-note");
  const moodNoteCount = document.getElementById("mood-note-count");
  const moodFormError = document.getElementById("mood-form-error");
  const saveMoodBtn = document.getElementById("save-mood-btn");

  const snapLatestMood = document.getElementById("snap-latest-mood");
  const snapLatestStress = document.getElementById("snap-latest-stress");
  const snapTotalMoods = document.getElementById("snap-total-moods");

  const rangeButtons = document.querySelectorAll("[data-range]");
  const moodChartCanvas = document.getElementById("mood-trend-chart");
  const moodChartEmpty = document.getElementById("mood-chart-empty");
  const stressChartCanvas = document.getElementById("stress-history-chart");
  const stressChartEmpty = document.getElementById("stress-chart-empty");

  const listBtn = document.getElementById("history-list-btn");
  const calendarBtn = document.getElementById("history-calendar-btn");
  const listViewEl = document.getElementById("mood-list-view");
  const calendarViewEl = document.getElementById("mood-calendar-view");
  const calMonthLabel = document.getElementById("cal-month-label");
  const calGridEl = document.getElementById("mood-calendar-grid");
  const calPrevBtn = document.getElementById("cal-prev-btn");
  const calNextBtn = document.getElementById("cal-next-btn");

  // Mood Option Selection
  moodOptionBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      moodOptionBtns.forEach((b) => {
        b.classList.remove("selected");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("selected");
      btn.setAttribute("aria-pressed", "true");
      selectedMood = {
        mood: btn.dataset.mood,
        emoji: btn.dataset.emoji,
        moodScore: Number(btn.dataset.score),
      };
      moodFormError.classList.add("hidden");
    });
  });

  moodNoteInput.addEventListener("input", () => {
    moodNoteCount.textContent = String(moodNoteInput.value.length);
  });

  // Save Mood Entry
  moodForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    moodFormError.classList.add("hidden");

    const user = getCurrentUser();
    if (!user) {
      moodFormError.textContent = "Please sign in first to save your mood.";
      moodFormError.classList.remove("hidden");
      return;
    }

    if (!selectedMood) {
      moodFormError.textContent = "Please choose a mood emoji first.";
      moodFormError.classList.remove("hidden");
      return;
    }

    saveMoodBtn.disabled = true;
    saveMoodBtn.textContent = "Saving...";

    try {
      await saveMoodEntry(user.uid, {
        ...selectedMood,
        note: moodNoteInput.value,
      });

      // Reset form
      selectedMood = null;
      moodOptionBtns.forEach((b) => {
        b.classList.remove("selected");
        b.setAttribute("aria-pressed", "false");
      });
      moodNoteInput.value = "";
      moodNoteCount.textContent = "0";

      showToast("Mood entry saved!");
      await loadData(user);
    } catch (err) {
      moodFormError.textContent =
        "Could not save mood entry right now. Please try again.";
      moodFormError.classList.remove("hidden");
      showToast("Failed to save mood entry.", "error");
    } finally {
      saveMoodBtn.disabled = false;
      saveMoodBtn.textContent = "Save Mood Entry";
    }
  });

  // Time Range Toggle (7 Days / 30 Days)
  rangeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      rangeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      moodRangeDays = Number(btn.dataset.range);
      renderMoodChart();
    });
  });

  // History View Toggle (List / Calendar)
  listBtn.addEventListener("click", () => {
    historyViewMode = "list";
    listBtn.classList.add("active");
    calendarBtn.classList.remove("active");
    listViewEl.classList.remove("hidden");
    calendarViewEl.classList.add("hidden");
  });

  calendarBtn.addEventListener("click", () => {
    historyViewMode = "calendar";
    calendarBtn.classList.add("active");
    listBtn.classList.remove("active");
    calendarViewEl.classList.remove("hidden");
    listViewEl.classList.add("hidden");
    renderCalendarView();
  });

  calPrevBtn.addEventListener("click", () => {
    calendarCursor.setMonth(calendarCursor.getMonth() - 1);
    renderCalendarView();
  });

  calNextBtn.addEventListener("click", () => {
    calendarCursor.setMonth(calendarCursor.getMonth() + 1);
    renderCalendarView();
  });

  function renderSnapshot() {
    if (moodEntries.length > 0) {
      const latest = moodEntries[0];
      snapLatestMood.textContent = `${latest.emoji} ${latest.mood}`;
    } else {
      snapLatestMood.textContent = "Not logged yet";
    }

    if (stressResults.length > 0) {
      const latestStress = stressResults[0];
      snapLatestStress.textContent = `${latestStress.score}/40 (${latestStress.level})`;
    } else {
      snapLatestStress.textContent = "No check yet";
    }

    snapTotalMoods.textContent = String(moodEntries.length);
  }

  function renderListView() {
    if (moodEntries.length === 0) {
      listViewEl.innerHTML =
        '<p class="muted">No mood entries yet. Log how you feel above to begin your journal.</p>';
      return;
    }

    listViewEl.innerHTML = "";
    moodEntries.forEach((entry) => {
      const item = document.createElement("div");
      item.className = "mood-history-item";
      const safeNote = entry.note
        ? `<p class="mood-history-note">${escapeHtml(entry.note)}</p>`
        : "";

      item.innerHTML = `
        <div class="mood-history-left">
          <span class="mood-history-emoji" aria-hidden="true">${entry.emoji}</span>
          <div>
            <div class="mood-history-title">${escapeHtml(entry.mood)}</div>
            <div class="mood-history-date">${formatDateTime(entry.createdAt)}</div>
            ${safeNote}
          </div>
        </div>
        <button type="button" class="delete-entry-btn" aria-label="Delete ${escapeHtml(entry.mood)} entry">
          Delete
        </button>
      `;

      item.querySelector(".delete-entry-btn").addEventListener("click", async () => {
        const user = getCurrentUser();
        if (!user) return;
        try {
          await deleteMoodEntry(user.uid, entry.id);
          showToast("Mood entry removed.");
          await loadData(user);
        } catch {
          showToast("Could not delete entry.", "error");
        }
      });

      listViewEl.appendChild(item);
    });
  }

  function renderCalendarView() {
    const year = calendarCursor.getFullYear();
    const month = calendarCursor.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayKey = toDayKey(new Date());

    calMonthLabel.textContent = calendarCursor.toLocaleString(undefined, {
      month: "long",
      year: "numeric",
    });

    // Map latest mood per calendar day
    const moodByDay = new Map();
    moodEntries.forEach((entry) => {
      const key = toDayKey(entry.createdAt);
      if (!moodByDay.has(key)) {
        moodByDay.set(key, entry);
      }
    });

    calGridEl.innerHTML = "";

    for (let i = 0; i < firstDayIndex; i++) {
      const emptyCell = document.createElement("div");
      emptyCell.className = "calendar-cell empty";
      calGridEl.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const cellDate = new Date(year, month, day);
      const key = toDayKey(cellDate);
      const entry = moodByDay.get(key);

      const cell = document.createElement("div");
      cell.className = `calendar-cell${entry ? " has-mood" : ""}${
        key === todayKey ? " today" : ""
      }`;
      if (entry) {
        cell.title = `${entry.mood}${entry.note ? `: ${entry.note}` : ""}`;
      }

      cell.innerHTML = `
        <span class="calendar-day-num">${day}</span>
        <span class="calendar-day-emoji" aria-hidden="true">${entry ? entry.emoji : ""}</span>
      `;
      calGridEl.appendChild(cell);
    }
  }

  function getChartColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
      text: styles.getPropertyValue("--text-muted").trim() || "#526277",
      grid: styles.getPropertyValue("--border-subtle").trim() || "rgba(110,138,170,0.18)",
      primary: styles.getPropertyValue("--accent-primary").trim() || "#5b8ec9",
      secondary: styles.getPropertyValue("--accent-secondary").trim() || "#8575c7",
      mint: styles.getPropertyValue("--accent-mint").trim() || "#42a386",
    };
  }

  function renderMoodChart() {
    if (typeof window.Chart === "undefined") return;

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - moodRangeDays);

    const filtered = moodEntries
      .filter((e) => new Date(e.createdAt) >= cutoff)
      .slice()
      .reverse(); // chronological order

    if (moodChartInstance) {
      moodChartInstance.destroy();
      moodChartInstance = null;
    }

    if (filtered.length === 0) {
      moodChartEmpty.classList.remove("hidden");
      return;
    }

    moodChartEmpty.classList.add("hidden");
    const colors = getChartColors();

    const labels = filtered.map((e) =>
      new Date(e.createdAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })
    );
    const dataPoints = filtered.map((e) => e.moodScore);

    moodChartInstance = new window.Chart(moodChartCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Mood Level",
            data: dataPoints,
            borderColor: colors.secondary,
            backgroundColor: "rgba(133, 117, 199, 0.18)",
            borderWidth: 3,
            tension: 0.35,
            fill: true,
            pointRadius: 5,
            pointHoverRadius: 7,
            pointBackgroundColor: colors.secondary,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const entry = filtered[ctx.dataIndex];
                return `${entry.emoji} ${entry.mood} (${entry.moodScore}/5)`;
              },
            },
          },
        },
        scales: {
          y: {
            min: 0.5,
            max: 5.5,
            ticks: {
              stepSize: 1,
              color: colors.text,
              callback: (val) => {
                const map = {
                  1: "Angry/Tense",
                  2: "Sad/Anxious",
                  3: "Neutral",
                  4: "Calm",
                  5: "Happy",
                };
                return map[val] || "";
              },
            },
            grid: { color: colors.grid },
          },
          x: {
            ticks: { color: colors.text },
            grid: { display: false },
          },
        },
      },
    });
  }

  function renderStressChart() {
    if (typeof window.Chart === "undefined") return;

    const ordered = stressResults.slice(0, 15).reverse();

    if (stressChartInstance) {
      stressChartInstance.destroy();
      stressChartInstance = null;
    }

    if (ordered.length === 0) {
      stressChartEmpty.classList.remove("hidden");
      return;
    }

    stressChartEmpty.classList.add("hidden");
    const colors = getChartColors();

    const labels = ordered.map((r) =>
      new Date(r.createdAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })
    );
    const scores = ordered.map((r) => r.score);
    const pointColors = ordered.map((r) =>
      r.score <= 13 ? "#37967a" : r.score <= 26 ? "#d98a2b" : "#cf4d4d"
    );

    stressChartInstance = new window.Chart(stressChartCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "PSS-10 Stress Score",
            data: scores,
            borderColor: colors.primary,
            backgroundColor: "rgba(91, 142, 201, 0.16)",
            borderWidth: 3,
            tension: 0.3,
            fill: true,
            pointRadius: 6,
            pointHoverRadius: 8,
            pointBackgroundColor: pointColors,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const r = ordered[ctx.dataIndex];
                return `Score: ${r.score}/40 (${r.level} stress)`;
              },
            },
          },
        },
        scales: {
          y: {
            min: 0,
            max: 40,
            ticks: { color: colors.text, stepSize: 10 },
            grid: { color: colors.grid },
          },
          x: {
            ticks: { color: colors.text },
            grid: { display: false },
          },
        },
      },
    });
  }

  async function loadData(user) {
    if (!user) {
      authGate.classList.remove("hidden");
      workspace.classList.add("hidden");
      moodEntries = [];
      stressResults = [];
      return;
    }

    authGate.classList.add("hidden");
    workspace.classList.remove("hidden");

    try {
      const [moods, stresses] = await Promise.all([
        getMoodEntries(user.uid),
        getStressResults(user.uid),
      ]);
      moodEntries = moods;
      stressResults = stresses;

      renderSnapshot();
      renderListView();
      if (historyViewMode === "calendar") renderCalendarView();
      renderMoodChart();
      renderStressChart();
    } catch (err) {
      showToast("Unable to load your tracker history right now.", "error");
    }
  }

  function refreshThemeCharts() {
    if (getCurrentUser()) {
      renderMoodChart();
      renderStressChart();
    }
  }

  return {
    loadData,
    refreshThemeCharts,
  };
}
