(() => {
  "use strict";

  let client = null;
  let session = null;
  let mode = "local";
  let readyResolver = null;
  let readyPromise = null;

  const localHost = ["localhost", "127.0.0.1"].includes(location.hostname);

  function addStyles() {
    if (document.getElementById("antema-auth-styles")) return;

    const style = document.createElement("style");
    style.id = "antema-auth-styles";
    style.textContent = `
      .antema-auth-overlay {
        position:fixed;inset:0;z-index:99999;background:#09090d;
        display:flex;align-items:center;justify-content:center;
        padding:24px;font-family:inherit;color:#f5f5f7;
      }
      .antema-auth-card {
        width:100%;max-width:440px;padding:34px;
        background:#121219;border:1px solid #292932;border-radius:18px;
        box-shadow:0 24px 80px #0009;
      }
      .antema-auth-brand {font-size:12px;letter-spacing:3px;color:#f0445f;font-weight:700}
      .antema-auth-card h1 {font-size:27px;margin:12px 0 8px}
      .antema-auth-card p {color:#9999a6;font-size:14px;line-height:1.6}
      .antema-auth-tabs {display:flex;gap:8px;margin:24px 0}
      .antema-auth-tabs button {
        flex:1;padding:11px;border:1px solid #33333d;border-radius:9px;
        color:#aaa;background:#191920;cursor:pointer
      }
      .antema-auth-tabs button.active {background:#3a1721;color:#fff;border-color:#f0445f}
      .antema-auth-card label {display:block;font-size:13px;margin:15px 0;color:#c8c8d0}
      .antema-auth-card input {
        display:block;width:100%;box-sizing:border-box;margin-top:7px;
        padding:13px;background:#09090d;border:1px solid #353540;
        border-radius:8px;color:#fff;font:inherit;outline:none
      }
      .antema-auth-card input:focus {border-color:#f0445f}
      .antema-auth-submit {
        width:100%;padding:13px;margin-top:18px;border:0;border-radius:9px;
        background:#f0445f;color:white;font-weight:700;cursor:pointer
      }
      .antema-auth-submit:disabled {opacity:.55;cursor:wait}
      .antema-auth-error {min-height:20px;color:#ff8292;font-size:13px;margin-top:12px}
      .antema-auth-note {font-size:12px!important;margin-top:18px}
      .antema-cloud-user {
        display:flex;align-items:center;gap:10px;color:#aaa;font-size:12px;
        padding:0 8px
      }
      .antema-cloud-user button {
        background:transparent;border:1px solid #444;border-radius:7px;
        color:#ddd;padding:7px 10px;cursor:pointer
      }
      .antema-mode-tag {font-size:10px;letter-spacing:1px;color:#38c995}
      @media(max-width:520px) {
        .antema-auth-card {padding:24px}
        .antema-cloud-user {display:none}
      }
    `;
    document.head.appendChild(style);
  }

  function createOverlay() {
    addStyles();

    let overlay = document.getElementById("antemaAuthOverlay");
    if (overlay) return overlay;

    overlay = document.createElement("div");
    overlay.id = "antemaAuthOverlay";
    overlay.className = "antema-auth-overlay";

    overlay.innerHTML = `
      <section class="antema-auth-card">
        <div class="antema-auth-brand">ANTEMA FINANCE</div>
        <h1 id="antemaAuthTitle">Welcome back.</h1>
        <p id="antemaAuthDescription">Sign in to securely access your cloud financial workspace.</p>

        <div class="antema-auth-tabs">
          <button type="button" class="active" id="antemaLoginTab">Sign in</button>
          <button type="button" id="antemaRegisterTab">Create account</button>
        </div>

        <form id="antemaAuthForm">
          <label id="antemaNameLabel" hidden>
            Full name
            <input id="antemaFullName" maxlength="100" autocomplete="name">
          </label>

          <label>
            Email address
            <input id="antemaEmail" type="email" required maxlength="254" autocomplete="email">
          </label>

          <label>
            Password
            <input id="antemaPassword" type="password" required minlength="8" autocomplete="current-password">
          </label>

          <div class="antema-auth-error" id="antemaAuthError" role="alert"></div>
          <button class="antema-auth-submit" id="antemaAuthSubmit" type="submit">Sign in securely</button>
        </form>

        <p class="antema-auth-note">
          Your cloud finance records are protected by Supabase authentication
          and database row-level security.
        </p>
      </section>
    `;

    document.body.appendChild(overlay);

    let registering = false;

    const loginTab = document.getElementById("antemaLoginTab");
    const registerTab = document.getElementById("antemaRegisterTab");
    const form = document.getElementById("antemaAuthForm");
    const errorBox = document.getElementById("antemaAuthError");
    const submit = document.getElementById("antemaAuthSubmit");

    function setMode(register) {
      registering = register;
      loginTab.classList.toggle("active", !register);
      registerTab.classList.toggle("active", register);
      document.getElementById("antemaNameLabel").hidden = !register;
      document.getElementById("antemaFullName").required = register;
      document.getElementById("antemaPassword").autocomplete =
        register ? "new-password" : "current-password";
      document.getElementById("antemaAuthTitle").textContent =
        register ? "Create your account." : "Welcome back.";
      document.getElementById("antemaAuthDescription").textContent =
        register ? "Create a secure account for your financial workspace."
          : "Sign in to securely access your cloud financial workspace.";
      submit.textContent = register ? "Create secure account" : "Sign in securely";
      errorBox.textContent = "";
    }

    loginTab.addEventListener("click", () => setMode(false));
    registerTab.addEventListener("click", () => setMode(true));

    form.addEventListener("submit", async event => {
      event.preventDefault();
      errorBox.textContent = "";
      submit.disabled = true;

      const email = document.getElementById("antemaEmail").value.trim();
      const password = document.getElementById("antemaPassword").value;
      const fullName = document.getElementById("antemaFullName").value.trim();

      try {
        let result;

        if (registering) {
          if (!fullName) throw new Error("Please enter your full name.");

          result = await client.auth.signUp({
            email,
            password,
            options: { data: { full_name: fullName } }
          });

          if (result.error) throw result.error;

          if (!result.data.session) {
            errorBox.textContent =
              "Account created. Check your email to confirm your address, then sign in.";
          } else {
            session = result.data.session;
            finishAuthentication();
          }
        } else {
          result = await client.auth.signInWithPassword({ email, password });
          if (result.error) throw result.error;

          session = result.data.session;
          if (session) finishAuthentication();
        }
      } catch (error) {
        errorBox.textContent = error.message || "Authentication failed.";
      } finally {
        submit.disabled = false;
      }
    });

    return overlay;
  }

  function finishAuthentication() {
    const overlay = document.getElementById("antemaAuthOverlay");
    if (overlay) overlay.remove();

    updateCloudUser();

    if (readyResolver) {
      const resolve = readyResolver;
      readyResolver = null;
      resolve(true);
    }
  }

  function updateCloudUser() {
    if (mode !== "cloud") return;

    const topbar = document.querySelector(".topbar-right");
    if (!topbar) return;

    let userArea = document.getElementById("antemaCloudUser");
    if (!userArea) {
      userArea = document.createElement("div");
      userArea.id = "antemaCloudUser";
      userArea.className = "antema-cloud-user";
      topbar.insertBefore(userArea, topbar.firstChild);
    }

    const email = session?.user?.email || "Signed in";
    userArea.innerHTML = `
      <span class="antema-mode-tag">CLOUD</span>
      <span></span>
      <button type="button" id="antemaSignOut">Sign out</button>
    `;

    userArea.querySelector("span:nth-child(2)").textContent = email;

    document.getElementById("antemaSignOut").addEventListener("click", async () => {
      const button = document.getElementById("antemaSignOut");
      button.disabled = true;

      const { error } = await client.auth.signOut();

      if (error) {
        button.disabled = false;
        alert(error.message);
      }
    });
  }

  async function init() {
    if (localHost) {
      mode = "local";
      return true;
    }

    mode = "cloud";

    try {
      const response = await fetch("/api/config", { cache: "no-store" });
      if (!response.ok) throw new Error("Cloud configuration endpoint is unavailable.");

      const config = await response.json();

      if (!config.supabaseConfigured ||
          !config.supabaseUrl ||
          !config.supabasePublishableKey) {
        throw new Error("Supabase is not configured on this deployment.");
      }

      if (!window.supabase?.createClient) {
        throw new Error("Supabase browser SDK could not be loaded.");
      }

      client = window.supabase.createClient(
        config.supabaseUrl,
        config.supabasePublishableKey,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        }
      );

      const { data, error } = await client.auth.getSession();
      if (error) throw error;

      session = data.session;

      client.auth.onAuthStateChange((event, nextSession) => {
        session = nextSession;

        if (nextSession) {
          finishAuthentication();
        } else if (event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
          const overlay = createOverlay();
          if (!overlay.isConnected) document.body.appendChild(overlay);
        }
      });

      if (session) {
        updateCloudUser();
        return true;
      }

      createOverlay();

      readyPromise = new Promise(resolve => {
        readyResolver = resolve;
      });

      return await readyPromise;

    } catch (error) {
      const overlay = createOverlay();
      overlay.querySelector("#antemaAuthTitle").textContent = "Cloud setup required.";
      overlay.querySelector("#antemaAuthDescription").textContent =
        error.message || "Unable to initialize cloud authentication.";
      overlay.querySelector("#antemaAuthForm").hidden = true;
      overlay.querySelector("#antemaAuthError").textContent =
        "Please check the Vercel environment variables and deployment configuration.";
      return new Promise(() => {});
    }
  }

  window.ANTEMA_AUTH = {
    init,
    getAccessToken: () => mode === "cloud" ? session?.access_token || null : null,
    getMode: () => mode,
    isCloud: () => mode === "cloud"
  };
})();