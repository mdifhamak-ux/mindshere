/**
 * MindSphere AI — Stress Check Module (PSS-10)
 *
 * Implements the 10-question Perceived Stress Scale (PSS-10):
 *  - Scale: 0 (Never) to 4 (Very Often)
 *  - Positively stated items (Q4, Q5, Q7, Q8 -> indices 3, 4, 6, 7) are reverse-scored: 4 - value
 *  - Score bands: 0-13 (Low), 14-26 (Moderate), 27-40 (High)
 */

import { getCurrentUser } from "./auth.js";
import { saveStressResult } from "./storage.js";

const PSS_QUESTIONS = [
  {
    text: "In the last month, how often have you been upset because of something that happened unexpectedly?",
    reverse: false,
  },
  {
    text: "In the last month, how often have you felt that you were unable to control the important things in your life?",
    reverse: false,
  },
  {
    text: "In the last month, how often have you felt nervous and stressed?",
    reverse: false,
  },
  {
    text: "In the last month, how often have you felt confident about your ability to handle your personal problems?",
    reverse: true,
  },
  {
    text: "In the last month, how often have you felt that things were going your way?",
    reverse: true,
  },
  {
    text: "In the last month, how often have you found that you could not cope with all the things that you had to do?",
    reverse: false,
  },
  {
    text: "In the last month, how often have you been able to control irritations in your life?",
    reverse: true,
  },
  {
    text: "In the last month, how often have you felt that you were on top of things?",
    reverse: true,
  },
  {
    text: "In the last month, how often have you been angered because of things that happened that were outside of your control?",
    reverse: false,
  },
  {
    text: "In the last month, how often have you felt difficulties were piling up so high that you could not overcome them?",
    reverse: false,
  },
];

const SCALE_OPTIONS = [
  { value: 0, label: "Never" },
  { value: 1, label: "Almost Never" },
  { value: 2, label: "Sometimes" },
  { value: 3, label: "Fairly Often" },
  { value: 4, label: "Very Often" },
];

const TIPS_BY_LEVEL = {
  Low: [
    {
      title: "🌬️ 4-4-4 Box Breathing",
      desc: "Keep your calm baseline strong with 2 minutes of slow box breathing before studying or sleeping.",
    },
    {
      title: "😴 Protect Your Sleep Window",
      desc: "Aim for a consistent bedtime and wind down screens 30 minutes before sleep.",
    },
    {
      title: "🚶 Joyful Daily Movement",
      desc: "A brisk 20-minute walk or light stretching keeps stress hormones naturally balanced.",
    },
    {
      title: "💬 Stay Connected",
      desc: "Share good moments with friends or family—social connection builds long-term resilience.",
    },
  ],
  Moderate: [
    {
      title: "🌬️ 4-7-8 Calming Breath",
      desc: "Inhale for 4 seconds, hold for 7, and exhale slowly for 8 to quiet an overactive nervous system.",
    },
    {
      title: "😴 Evening Brain Dump & Sleep",
      desc: "Write tomorrow's top 3 tasks on paper before bed so your mind can rest deeply for 7–8 hours.",
    },
    {
      title: "🏃 Reset With Movement",
      desc: "Step away from your desk for a 15-minute walk or stretch break when tension starts building.",
    },
    {
      title: "🤝 Talk It Out Early",
      desc: "Share what's weighing on you with a trusted friend, mentor, or MindSphere AI before it piles up.",
    },
  ],
  High: [
    {
      title: "🌬️ Physiological Sigh (Immediate Relief)",
      desc: "Take two quick inhales through your nose, then one long slow exhale through your mouth. Repeat 5 times.",
    },
    {
      title: "😴 Gentle Rest Without Guilt",
      desc: "Simplify today's to-do list to just one essential thing and give your body extra rest tonight.",
    },
    {
      title: "🌿 Grounding Walk Outdoors",
      desc: "Take a slow 10-minute walk without headphones and notice 5 things you see and 4 things you feel.",
    },
    {
      title: "💛 Reach Out to Someone You Trust",
      desc: "Opening up to a friend, family member, counselor, or healthcare professional makes a real difference.",
    },
  ],
};

export function initStressCheck({ onResultSaved, showToast }) {
  let currentStep = 0;
  const answers = new Array(PSS_QUESTIONS.length).fill(null);

  const authNotice = document.getElementById("stress-auth-notice");
  const quizCard = document.getElementById("stress-quiz-card");
  const resultCard = document.getElementById("stress-result-card");
  const progressLabel = document.getElementById("stress-progress-label");
  const progressPercent = document.getElementById("stress-progress-percent");
  const progressFill = document.getElementById("stress-progress-fill");
  const progressTrack = quizCard.querySelector(".progress-track");
  const questionText = document.getElementById("stress-question-text");
  const optionsContainer = document.getElementById("stress-options");
  const validationError = document.getElementById("stress-validation-error");
  const backBtn = document.getElementById("stress-back-btn");
  const nextBtn = document.getElementById("stress-next-btn");

  const resultBadge = document.getElementById("stress-result-badge");
  const scoreNumber = document.getElementById("stress-score-number");
  const resultTitle = document.getElementById("stress-result-title");
  const resultExplanation = document.getElementById("stress-result-explanation");
  const highStressAlert = document.getElementById("stress-high-alert");
  const tipsList = document.getElementById("stress-tips-list");
  const saveStatus = document.getElementById("stress-save-status");
  const retakeBtn = document.getElementById("stress-retake-btn");

  function renderQuestion() {
    const q = PSS_QUESTIONS[currentStep];
    const stepNum = currentStep + 1;
    const pct = Math.round((stepNum / PSS_QUESTIONS.length) * 100);

    progressLabel.textContent = `Question ${stepNum} of ${PSS_QUESTIONS.length}`;
    progressPercent.textContent = `${pct}%`;
    progressFill.style.width = `${pct}%`;
    progressTrack.setAttribute("aria-valuenow", String(pct));

    questionText.textContent = `${stepNum}. ${q.text}`;
    validationError.classList.add("hidden");
    validationError.textContent = "";

    optionsContainer.innerHTML = "";
    SCALE_OPTIONS.forEach((opt) => {
      const isSelected = answers[currentStep] === opt.value;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `option-btn${isSelected ? " selected" : ""}`;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(isSelected));
      btn.innerHTML = `
        <span>${opt.label}</span>
        <span class="option-value-badge">${opt.value}</span>
      `;
      btn.addEventListener("click", () => {
        answers[currentStep] = opt.value;
        validationError.classList.add("hidden");
        renderQuestion();
      });
      optionsContainer.appendChild(btn);
    });

    backBtn.disabled = currentStep === 0;
    nextBtn.textContent =
      currentStep === PSS_QUESTIONS.length - 1 ? "See My Result" : "Next →";
  }

  function calculateScore() {
    return answers.reduce((total, rawVal, idx) => {
      const val = Number(rawVal);
      const scored = PSS_QUESTIONS[idx].reverse ? 4 - val : val;
      return total + scored;
    }, 0);
  }

  function classifyScore(score) {
    if (score <= 13) {
      return {
        level: "Low",
        cssClass: "level-low",
        title: "Your stress level looks low right now",
        explanation:
          "You appear to be navigating recent challenges with steady coping capacity. Keep nurturing your healthy routines so you stay grounded.",
      };
    }
    if (score <= 26) {
      return {
        level: "Moderate",
        cssClass: "level-moderate",
        title: "You are experiencing moderate stress",
        explanation:
          "Several things may have felt demanding lately. Small daily resets—like breathing breaks, sleep hygiene, and talking things out—can help ease the pressure.",
      };
    }
    return {
      level: "High",
      cssClass: "level-high",
      title: "You are carrying high stress right now",
      explanation:
        "Your answers show that stress has felt heavy and frequent over the past month. Be gentle with yourself and prioritize rest and support.",
    };
  }

  async function showResult() {
    const score = calculateScore();
    const info = classifyScore(score);

    quizCard.classList.add("hidden");
    resultCard.classList.remove("hidden");

    resultBadge.textContent = `${info.level} Stress`;
    resultBadge.className = `result-badge ${info.cssClass}`;
    scoreNumber.textContent = String(score);
    resultTitle.textContent = info.title;
    resultExplanation.textContent = info.explanation;

    highStressAlert.classList.toggle("hidden", info.level !== "High");

    tipsList.innerHTML = "";
    TIPS_BY_LEVEL[info.level].forEach((tip) => {
      const li = document.createElement("li");
      li.className = "tip-item";
      li.innerHTML = `<strong>${tip.title}</strong><span>${tip.desc}</span>`;
      tipsList.appendChild(li);
    });

    const user = getCurrentUser();
    if (user) {
      saveStatus.textContent = "Saving result to your private history...";
      try {
        await saveStressResult(user.uid, {
          score,
          level: info.level,
          answers: [...answers],
        });
        saveStatus.textContent = "✓ Saved privately to your stress history.";
        showToast("Stress check saved to your history.");
        onResultSaved?.();
      } catch (err) {
        saveStatus.textContent =
          "Could not save right now. Check your connection or sign in again.";
        showToast("Could not save stress result.", "error");
      }
    } else {
      saveStatus.textContent =
        "Sign in to save this score and view your stress history graph.";
    }
  }

  backBtn.addEventListener("click", () => {
    if (currentStep > 0) {
      currentStep -= 1;
      renderQuestion();
    }
  });

  nextBtn.addEventListener("click", () => {
    if (answers[currentStep] === null) {
      validationError.textContent =
        "Please select an option before moving to the next question.";
      validationError.classList.remove("hidden");
      return;
    }

    if (currentStep < PSS_QUESTIONS.length - 1) {
      currentStep += 1;
      renderQuestion();
    } else {
      showResult();
    }
  });

  retakeBtn.addEventListener("click", () => {
    currentStep = 0;
    answers.fill(null);
    resultCard.classList.add("hidden");
    quizCard.classList.remove("hidden");
    renderQuestion();
  });

  function updateAuthNotice(user) {
    authNotice.classList.toggle("hidden", Boolean(user));
  }

  renderQuestion();

  return { updateAuthNotice };
}
