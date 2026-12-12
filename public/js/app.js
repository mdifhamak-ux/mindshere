/**
 * MindSphere AI — Main Application Entry Point
 *
 * Coordinates SPA view navigation (starting at Login page when signed out),
 * light/dark theme switching, toast notifications, mobile menu, and modules.
 */

import { initAuth, onUserChanged, getCurrentUser, isAuthResolved } from "./auth.js";
import { initStressCheck } from "./stress.js";
import { initMoodTracker } from "./mood.js";
import { initChat } from "./chat.js";
import { init3DScene } from "./scene3d.js";

const THEME_STORAGE_KEY = "mindsphere_theme";
const VALID_VIEWS = ["login", "home", "stress", "mood", "chat", "about"];
const PUBLIC_VIEWS = ["login", "about"];

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast${type === "error" ? " error" : ""}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3600);
}

function initTheme(onThemeChanged) {
  const toggleBtn = document.getElementById("theme-toggle");
  const themeIcon = document.getElementById("theme-icon");

  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  const prefersDark =
    window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  let currentTheme = savedTheme || (prefersDark ? "dark" : "light");

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    const isDark = theme === "dark";
    themeIcon.textContent = isDark ? "☀️" : "🌙";
    toggleBtn.setAttribute(
      "aria-label",
      isDark ? "Switch to light mode" : "Switch to dark mode"
    );
    onThemeChanged?.(theme);
  }

  applyTheme(currentTheme);

  toggleBtn.addEventListener("click", () => {
    applyTheme(currentTheme === "dark" ? "light" : "dark");
  });
}

function initNavigation(onViewActivated) {
  const navLinks = document.querySelectorAll("[data-nav]");
  const navMenu = document.getElementById("nav-menu");
  const mobileToggle = document.getElementById("mobile-menu-toggle");
  let activeView = "login";

  function closeMobileMenu() {
    navMenu.classList.remove("open");
    mobileToggle.setAttribute("aria-expanded", "false");
  }

  mobileToggle.addEventListener("click", () => {
    const isOpen = navMenu.classList.toggle("open");
    mobileToggle.setAttribute("aria-expanded", String(isOpen));
  });

  function navigateTo(viewName, updateHash = true) {
    const user = getCurrentUser();
    let target = VALID_VIEWS.includes(viewName) ? viewName : user ? "home" : "login";

    // Gate private views behind the first Login page when signed out
    if (isAuthResolved() && !user && !PUBLIC_VIEWS.includes(target)) {
      target = "login";
    }
    // Redirect away from login page if already authenticated
    if (user && target === "login") {
      target = "home";
    }

    activeView = target;

    VALID_VIEWS.forEach((v) => {
      const section = document.getElementById(`view-${v}`);
      if (!section) return;
      const active = v === target;
      section.classList.toggle("hidden", !active);
      section.classList.toggle("active", active);
    });

    navLinks.forEach((link) => {
      const isCurrent = link.dataset.nav === target;
      link.classList.toggle("active", isCurrent);
      if (isCurrent) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });

    if (updateHash) {
      history.replaceState(null, "", `#${target}`);
    }

    closeMobileMenu();
    window.scrollTo({ top: 0, behavior: "smooth" });
    onViewActivated?.(target);
  }

  navLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      navigateTo(link.dataset.nav);
    });
  });

  document.querySelectorAll("[data-nav-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigateTo(btn.dataset.navBtn);
    });
  });

  document.getElementById("get-started-btn")?.addEventListener("click", () => {
    navigateTo("stress");
  });

  window.addEventListener("hashchange", () => {
    const hashView = window.location.hash.replace("#", "");
    navigateTo(hashView, false);
  });

  return {
    navigateTo,
    getActiveView: () => activeView,
  };
}

// Bootstrap Application
document.addEventListener("DOMContentLoaded", () => {
  let navController = null;

  init3DScene();

  initAuth({
    showToast,
    onNavigateToLogin: () => navController?.navigateTo("login"),
  });

  const moodModule = initMoodTracker({ showToast });
  const chatModule = initChat({ showToast });
  const stressModule = initStressCheck({
    showToast,
    onResultSaved: () => {
      const user = getCurrentUser();
      if (user) {
        moodModule.loadData(user);
        chatModule.refreshUserContext();
      }
    },
  });

  initTheme(() => {
    moodModule.refreshThemeCharts();
  });

  navController = initNavigation((view) => {
    const user = getCurrentUser();
    if (view === "mood" && user) {
      moodModule.loadData(user);
    } else if (view === "chat" && user) {
      chatModule.refreshUserContext();
    }
  });

  onUserChanged((user) => {
    stressModule.updateAuthNotice(user);
    moodModule.loadData(user);
    chatModule.loadChat(user);

    const hashView = window.location.hash.replace("#", "");
    if (user) {
      const target =
        hashView && hashView !== "login" && VALID_VIEWS.includes(hashView)
          ? hashView
          : "home";
      navController.navigateTo(target);
    } else {
      const target = hashView === "about" ? "about" : "login";
      navController.navigateTo(target);
    }
  });
});
