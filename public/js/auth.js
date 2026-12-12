/**
 * MindSphere AI — Supabase Authentication + Guest Mode Module
 *
 * Supports:
 *  - Email/Password Login & Sign-Up
 *  - Google OAuth Sign-In
 *  - Guest Mode (uses Supabase Anonymous Auth when enabled, with seamless
 *    browser-private Guest Session fallback so guests can use all features immediately)
 *  - Password Reset, Logout, form validation, and friendly error messages
 */

import { supabase } from "./supabase-config.js";
import { upsertUserProfile } from "./storage.js";

const LOCAL_GUEST_KEY = "mindsphere_local_guest_v1";

let currentUser = null;
let authMode = "login"; // "login" | "signup"
const authListeners = new Set();

function normalizeUser(sbUser) {
  if (!sbUser) return null;
  if (sbUser.isLocalGuest) return sbUser;

  const meta = sbUser.user_metadata || {};
  const isGuest = Boolean(sbUser.is_anonymous);
  return {
    uid: sbUser.id,
    id: sbUser.id,
    email: sbUser.email || "",
    displayName: isGuest
      ? "Guest"
      : meta.full_name || meta.name || sbUser.email?.split("@")[0] || "Friend",
    isGuest,
    isLocalGuest: false,
  };
}

function getSavedLocalGuest() {
  try {
    const raw = localStorage.getItem(LOCAL_GUEST_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function createLocalGuest() {
  const existing = getSavedLocalGuest();
  if (existing?.uid) return existing;

  const suffix =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 12)
      : Date.now().toString(36);
  const guest = {
    uid: `guest_${suffix}`,
    id: `guest_${suffix}`,
    email: "",
    displayName: "Guest",
    isGuest: true,
    isLocalGuest: true,
  };
  localStorage.setItem(LOCAL_GUEST_KEY, JSON.stringify(guest));
  return guest;
}

function notifyListeners(userLike) {
  currentUser = normalizeUser(userLike);
  authListeners.forEach((cb) => cb(currentUser));
}

export function getCurrentUser() {
  return currentUser;
}

export function onUserChanged(callback) {
  authListeners.add(callback);
  callback(currentUser);
  return () => authListeners.delete(callback);
}

/**
 * Translate Supabase Auth errors into calm, helpful messages.
 */
function friendlyAuthError(error) {
  const msg = (error?.message || "").toLowerCase();
  if (msg.includes("invalid login credentials")) {
    return "Incorrect email or password. Please check your details and try again.";
  }
  if (msg.includes("email not confirmed")) {
    return "Please confirm your email address using the link sent to your inbox before logging in.";
  }
  if (msg.includes("user already registered") || msg.includes("already exists")) {
    return "An account with this email already exists. Try logging in instead.";
  }
  if (msg.includes("password should be at least")) {
    return "Please choose a stronger password (at least 6 characters).";
  }
  if (msg.includes("provider is not enabled") || msg.includes("unsupported provider")) {
    return "Google Sign-In is not enabled yet in Supabase Auth Providers. You can sign up with Email & Password or Continue as Guest right away.";
  }
  if (msg.includes("rate limit") || msg.includes("too many requests")) {
    return "Too many attempts right now. Please take a breather and try again in a few minutes.";
  }
  return error?.message || "Something went wrong while signing in. Please try again.";
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function initAuth({ showToast }) {
  const modal = document.getElementById("auth-modal");
  const modalCloseBtn = document.getElementById("auth-modal-close");
  const authNavBtn = document.getElementById("auth-nav-btn");
  const userPill = document.getElementById("user-pill");
  const userAvatar = document.getElementById("user-avatar");
  const userDisplayName = document.getElementById("user-display-name");

  const tabLogin = document.getElementById("tab-login");
  const tabSignup = document.getElementById("tab-signup");
  const modalTitle = document.getElementById("auth-modal-title");
  const modalSubtitle = document.getElementById("auth-modal-subtitle");
  const signupNameGroup = document.getElementById("signup-name-group");
  const nameInput = document.getElementById("auth-name");
  const emailInput = document.getElementById("auth-email");
  const passwordInput = document.getElementById("auth-password");
  const submitBtn = document.getElementById("auth-submit-btn");
  const googleBtn = document.getElementById("google-signin-btn");
  const guestBtn = document.getElementById("guest-signin-btn");
  const forgotBtn = document.getElementById("forgot-password-btn");
  const authForm = document.getElementById("auth-form");
  const authError = document.getElementById("auth-error");
  const authInfo = document.getElementById("auth-info");

  function clearMessages() {
    authError.textContent = "";
    authError.classList.add("hidden");
    authInfo.textContent = "";
    authInfo.classList.add("hidden");
  }

  function showError(msg) {
    authError.textContent = msg;
    authError.classList.remove("hidden");
    authInfo.classList.add("hidden");
  }

  function showInfo(msg) {
    authInfo.textContent = msg;
    authInfo.classList.remove("hidden");
    authError.classList.add("hidden");
  }

  function setAuthMode(mode) {
    authMode = mode;
    clearMessages();

    const isSignup = mode === "signup";
    tabLogin.classList.toggle("active", !isSignup);
    tabLogin.setAttribute("aria-selected", String(!isSignup));
    tabSignup.classList.toggle("active", isSignup);
    tabSignup.setAttribute("aria-selected", String(isSignup));

    signupNameGroup.classList.toggle("hidden", !isSignup);
    modalTitle.textContent = isSignup
      ? "Create your MindSphere account"
      : "Welcome back to MindSphere AI";
    modalSubtitle.textContent = isSignup
      ? "Your stress checks, moods, and chats stay private to you."
      : "Sign in to keep your wellness data private and synced.";
    submitBtn.textContent = isSignup ? "Create Account" : "Login";
    passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
    forgotBtn.classList.toggle("hidden", isSignup);
  }

  function openModal(mode = "login") {
    setAuthMode(mode);
    modal.classList.remove("hidden");
    setTimeout(() => (mode === "signup" ? nameInput : emailInput).focus(), 50);
  }

  function closeModal() {
    modal.classList.add("hidden");
    clearMessages();
  }

  function updateNavbarAuthUI(user) {
    if (user) {
      const label = user.isGuest
        ? "Guest"
        : user.displayName || user.email?.split("@")[0] || "Friend";
      userDisplayName.textContent = label;
      userAvatar.textContent = label.charAt(0).toUpperCase();
      userPill.classList.remove("hidden");
      userPill.title = user.isGuest
        ? "Signed in as Guest — click Login to use an account"
        : label;
      authNavBtn.textContent = "Logout";
      authNavBtn.classList.remove("btn-primary");
      authNavBtn.classList.add("btn-ghost");
    } else {
      userPill.classList.add("hidden");
      authNavBtn.textContent = "Login";
      authNavBtn.classList.add("btn-primary");
      authNavBtn.classList.remove("btn-ghost");
    }
  }

  async function loginAsGuest() {
    clearMessages();
    if (guestBtn) {
      guestBtn.disabled = true;
    }

    try {
      const { data, error } = await supabase.auth.signInAnonymously({
        options: { data: { full_name: "Guest" } },
      });

      if (!error && data?.user) {
        const normalized = normalizeUser(data.user);
        await upsertUserProfile(normalized);
        closeModal();
        showToast("Continuing in Guest Mode!");
        return;
      }

      // Fallback when Supabase Anonymous Sign-Ins is disabled in dashboard
      const localGuest = createLocalGuest();
      await upsertUserProfile(localGuest);
      notifyListeners(localGuest);
      closeModal();
      showToast("Continuing in Guest Mode (saved privately in this browser).");
    } catch {
      const localGuest = createLocalGuest();
      await upsertUserProfile(localGuest);
      notifyListeners(localGuest);
      closeModal();
      showToast("Continuing in Guest Mode (saved privately in this browser).");
    } finally {
      if (guestBtn) {
        guestBtn.disabled = false;
      }
    }
  }

  tabLogin.addEventListener("click", () => setAuthMode("login"));
  tabSignup.addEventListener("click", () => setAuthMode("signup"));
  modalCloseBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) {
      closeModal();
    }
  });

  document.querySelectorAll(".auth-trigger-btn").forEach((btn) => {
    btn.addEventListener("click", () => openModal("login"));
  });

  document.querySelectorAll(".guest-trigger-btn").forEach((btn) => {
    btn.addEventListener("click", loginAsGuest);
  });

  guestBtn?.addEventListener("click", loginAsGuest);

  authNavBtn.addEventListener("click", async () => {
    if (currentUser) {
      try {
        const wasLocalGuest = Boolean(currentUser.isLocalGuest);
        localStorage.removeItem(LOCAL_GUEST_KEY);
        if (!wasLocalGuest) {
          const { error } = await supabase.auth.signOut();
          if (error) throw error;
        }
        notifyListeners(null);
        showToast("You have been logged out safely.");
      } catch (err) {
        showToast(friendlyAuthError(err), "error");
      }
    } else {
      openModal("login");
    }
  });

  // Email / Password Form Submission
  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearMessages();

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (authMode === "signup" && name.length < 2) {
      return showError("Please enter your name (at least 2 characters).");
    }
    if (!validateEmail(email)) {
      return showError("Please enter a valid email address.");
    }
    if (password.length < 6) {
      return showError("Password must be at least 6 characters long.");
    }

    submitBtn.disabled = true;
    const originalText = submitBtn.textContent;
    submitBtn.textContent = "Please wait...";

    try {
      if (authMode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: name },
            emailRedirectTo: window.location.origin,
          },
        });
        if (error) throw error;

        if (data?.user && !data?.session) {
          showInfo(
            "Account created! Please check your email inbox and click the confirmation link to sign in."
          );
          authForm.reset();
        } else if (data?.user) {
          localStorage.removeItem(LOCAL_GUEST_KEY);
          const normalized = normalizeUser(data.user);
          await upsertUserProfile(normalized);
          closeModal();
          authForm.reset();
          showToast(`Welcome to MindSphere AI, ${name}!`);
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;

        localStorage.removeItem(LOCAL_GUEST_KEY);
        if (data?.user) {
          await upsertUserProfile(normalizeUser(data.user));
        }
        closeModal();
        authForm.reset();
        showToast("Welcome back!");
      }
    } catch (err) {
      showError(friendlyAuthError(err));
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  // Google OAuth Sign-In
  googleBtn.addEventListener("click", async () => {
    clearMessages();
    googleBtn.disabled = true;

    try {
      localStorage.removeItem(LOCAL_GUEST_KEY);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) throw error;
    } catch (err) {
      showError(friendlyAuthError(err));
      googleBtn.disabled = false;
    }
  });

  // Password Reset
  forgotBtn.addEventListener("click", async () => {
    clearMessages();
    const email = emailInput.value.trim();
    if (!validateEmail(email)) {
      return showError("Enter your email above first, then click Forgot password.");
    }

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      showInfo("Password reset link sent! Please check your inbox (and spam folder).");
    } catch (err) {
      showError(friendlyAuthError(err));
    }
  });

  // Validate initial authenticated user (or restore active local guest session)
  supabase.auth
    .getUser()
    .then(async ({ data, error }) => {
      const validUser = !error ? data?.user ?? null : null;
      if (validUser) {
        localStorage.removeItem(LOCAL_GUEST_KEY);
        await upsertUserProfile(normalizeUser(validUser));
        notifyListeners(validUser);
        return;
      }
      const savedGuest = getSavedLocalGuest();
      notifyListeners(savedGuest || null);
    })
    .catch(() => {
      const savedGuest = getSavedLocalGuest();
      notifyListeners(savedGuest || null);
    });

  // Subscribe to Auth state changes
  supabase.auth.onAuthStateChange(async (_event, session) => {
    const sbUser = session?.user ?? null;
    if (sbUser) {
      localStorage.removeItem(LOCAL_GUEST_KEY);
      await upsertUserProfile(normalizeUser(sbUser));
      notifyListeners(sbUser);
    } else {
      const savedGuest = getSavedLocalGuest();
      notifyListeners(savedGuest || null);
    }
  });

  onUserChanged(updateNavbarAuthUI);

  return { openModal, loginAsGuest };
}
