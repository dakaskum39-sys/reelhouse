"use strict";

const DATABASE_NAME = "reelhouse-library";
const DATABASE_VERSION = 1;
const STORE_NAME = "movies";

const elements = {
    discoverView: document.getElementById("discoverView"),
    libraryView: document.getElementById("libraryView"),
    watchLaterView: document.getElementById("watchLaterView"),
    movieGrid: document.getElementById("movieGrid"),
    libraryGrid: document.getElementById("libraryGrid"),
    watchLaterGrid: document.getElementById("watchLaterGrid"),
    emptyState: document.getElementById("emptyState"),
    libraryEmpty: document.getElementById("libraryEmpty"),
    watchLaterEmpty: document.getElementById("watchLaterEmpty"),
    uploadDialog: document.getElementById("uploadDialog"),
    playerDialog: document.getElementById("playerDialog"),
    accountDialog: document.getElementById("accountDialog"),
    accountSignedOut: document.getElementById("accountSignedOut"),
    accountSession: document.getElementById("accountSession"),
    accountTriggerText: document.getElementById("accountTriggerText"),
    accountOptional: document.getElementById("accountOptional"),
    signedInIdentity: document.getElementById("signedInIdentity"),
    guestActions: document.querySelector(".guest-actions"),
    authSetupTitle: document.getElementById("authSetupTitle"),
    authSetupMessage: document.getElementById("authSetupMessage"),
    accountFeedback: document.getElementById("accountFeedback"),
    uploadForm: document.getElementById("uploadForm"),
    emailSignupForm: document.getElementById("emailSignupForm"),
    phoneSignupForm: document.getElementById("phoneSignupForm"),
    emailPassword: document.getElementById("emailPassword"),
    phoneNumber: document.getElementById("phoneNumber"),
    phoneCode: document.getElementById("phoneCode"),
    phoneCodeField: document.getElementById("phoneCodeField"),
    emailAuthSubmit: document.getElementById("emailAuthSubmit"),
    phoneAuthSubmit: document.getElementById("phoneAuthSubmit"),
    resendPhoneCode: document.getElementById("resendPhoneCode"),
    movieFile: document.getElementById("movieFile"),
    posterFile: document.getElementById("posterFile"),
    fileName: document.getElementById("fileName"),
    movieTitle: document.getElementById("movieTitle"),
    movieSearch: document.getElementById("movieSearch"),
    librarySearch: document.getElementById("librarySearch"),
    uploadError: document.getElementById("uploadError"),
    toast: document.getElementById("toast"),
    player: document.getElementById("moviePlayer"),
    downloadMovie: document.getElementById("downloadMovie")
};

let database;
let movies = [];
let currentView = "discover";
let selectedGenre = "All";
let activeVideoUrl = null;
let renderedObjectUrls = [];
let toastTimeout;
let supabaseClient = null;
let authBusy = false;
let pendingPhone = null;
let emailMode = "signup";

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: "id" });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Unable to open local movie storage."));
        request.onblocked = () => reject(new Error("Movie storage is busy in another tab. Close other Reelhouse tabs and try again."));
    });
}

function runTransaction(mode, operation) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);
        const request = operation(transaction.objectStore(STORE_NAME));

        transaction.oncomplete = () => resolve(request ? request.result : undefined);
        transaction.onerror = () => reject(transaction.error || new Error("The movie library could not be updated."));
        transaction.onabort = () => reject(transaction.error || new Error("The movie library update was cancelled."));
        if (request) {
            request.onerror = () => reject(request.error || new Error("The movie library could not be read."));
        }
    });
}

function readMovies() {
    return runTransaction("readonly", (store) => store.getAll());
}

function saveMovie(movie) {
    return runTransaction("readwrite", (store) => store.put(movie));
}

function escapeFileName(value) {
    return value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim() || "movie";
}

function getMovieExtension(fileName) {
    const match = fileName.match(/\.([a-z0-9]{1,8})$/i);
    return match ? `.${match[1].toLowerCase()}` : ".mp4";
}

function formatYear(year) {
    return year ? String(year) : "Year unknown";
}

function clearRenderedObjectUrls() {
    renderedObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    renderedObjectUrls = [];
}

function makeMovieCard(movie) {
    const card = document.createElement("article");
    card.className = "movie-card";

    const poster = document.createElement("div");
    poster.className = `poster poster-${movie.genre.toLowerCase()}`;
    if (movie.poster) {
        const posterUrl = URL.createObjectURL(movie.poster);
        renderedObjectUrls.push(posterUrl);
        poster.classList.add("has-image");
        poster.style.backgroundImage = `url("${posterUrl}")`;
    } else {
        const artwork = document.createElement("span");
        artwork.className = "poster-title-art";
        artwork.textContent = movie.title;
        poster.append(artwork);
    }

    const actions = document.createElement("div");
    actions.className = "poster-actions";

    const saveButton = document.createElement("button");
    saveButton.className = `icon-button${movie.watchLater ? " saved" : ""}`;
    saveButton.type = "button";
    saveButton.dataset.action = "watch-later";
    saveButton.dataset.id = movie.id;
    saveButton.setAttribute("aria-label", movie.watchLater ? "Remove from watch later" : "Save to watch later");
    saveButton.setAttribute("aria-pressed", String(Boolean(movie.watchLater)));
    saveButton.textContent = movie.watchLater ? "♥" : "♡";

    const playButton = document.createElement("button");
    playButton.className = "play-button";
    playButton.type = "button";
    playButton.dataset.action = "play";
    playButton.dataset.id = movie.id;
    playButton.setAttribute("aria-label", `Play ${movie.title}`);
    playButton.textContent = "▶";

    const posterDownload = document.createElement("a");
    posterDownload.className = "movie-download";
    posterDownload.href = URL.createObjectURL(movie.file);
    renderedObjectUrls.push(posterDownload.href);
    posterDownload.download = `${escapeFileName(movie.title)}${getMovieExtension(movie.fileName)}`;
    posterDownload.setAttribute("aria-label", `Download ${movie.title}`);
    posterDownload.title = "Download movie";
    posterDownload.textContent = "↓";

    actions.append(saveButton);
    poster.append(actions, playButton);
    const details = document.createElement("div");
    details.className = "movie-details";

    const text = document.createElement("div");
    text.className = "movie-text";
    const title = document.createElement("h3");
    title.className = "movie-title";
    title.textContent = movie.title;
    const meta = document.createElement("p");
    meta.className = "movie-meta";
    [movie.genre, formatYear(movie.year)].forEach((value) => {
        const item = document.createElement("span");
        item.textContent = value;
        meta.append(item);
    });
    text.append(title, meta);
    details.append(text, posterDownload);
    card.append(poster, details);
    return card;
}

function matchesSearch(movie, query) {
    if (!query) {
        return true;
    }
    const searchable = `${movie.title} ${movie.genre} ${movie.description} ${movie.year}`.toLowerCase();
    return searchable.includes(query.toLowerCase());
}

function renderGrid(container, list) {
    const fragment = document.createDocumentFragment();
    list.forEach((movie) => fragment.append(makeMovieCard(movie)));
    container.replaceChildren(fragment);
}

function renderDiscover() {
    const query = elements.movieSearch.value.trim();
    const filtered = movies.filter((movie) => {
        return (selectedGenre === "All" || movie.genre === selectedGenre) && matchesSearch(movie, query);
    });

    renderGrid(elements.movieGrid, filtered);
    document.getElementById("collectionCount").textContent = String(movies.length);
    document.getElementById("allFilterCount").textContent = String(movies.length);

    const noMovies = movies.length === 0;
    elements.emptyState.hidden = !noMovies && filtered.length > 0;
    if (!noMovies && filtered.length === 0) {
        document.getElementById("emptyTitle").textContent = "No movies found.";
        document.getElementById("emptyDescription").textContent = "Try another title or genre, or add a new movie to your collection.";
        elements.emptyState.hidden = false;
        elements.emptyState.querySelector("[data-open-upload]").hidden = true;
    } else {
        document.getElementById("emptyTitle").textContent = "Your first movie is waiting.";
        document.getElementById("emptyDescription").textContent = "Add a video from your device and it will be ready to watch in your personal library.";
        elements.emptyState.querySelector("[data-open-upload]").hidden = false;
    }
}

function renderLibrary() {
    const query = elements.librarySearch.value.trim();
    const filtered = movies.filter((movie) => matchesSearch(movie, query));
    renderGrid(elements.libraryGrid, filtered);
    document.getElementById("libraryTotal").textContent = `${movies.length} ${movies.length === 1 ? "movie" : "movies"}`;
    elements.libraryEmpty.hidden = movies.length !== 0;
}

function renderWatchLater() {
    const savedMovies = movies.filter((movie) => movie.watchLater);
    renderGrid(elements.watchLaterGrid, savedMovies);
    document.getElementById("watchLaterTotal").textContent = `${savedMovies.length} ${savedMovies.length === 1 ? "movie" : "movies"} saved`;
    elements.watchLaterEmpty.hidden = savedMovies.length !== 0;
}

function renderAll() {
    clearRenderedObjectUrls();
    renderDiscover();
    renderLibrary();
    renderWatchLater();
    document.getElementById("libraryNavCount").textContent = String(movies.length);
    document.getElementById("watchLaterNavCount").textContent = String(movies.filter((movie) => movie.watchLater).length);
}

function setView(view) {
    currentView = view;
    const views = {
        discover: elements.discoverView,
        library: elements.libraryView,
        "watch-later": elements.watchLaterView
    };

    Object.entries(views).forEach(([name, section]) => {
        section.hidden = name !== view;
    });

    document.querySelectorAll(".nav-link").forEach((button) => {
        const active = button.dataset.view === view;
        button.classList.toggle("active", active);
        if (active) {
            button.setAttribute("aria-current", "page");
        } else {
            button.removeAttribute("aria-current");
        }
    });

    const names = { discover: "Discover", library: "My library", "watch-later": "Watch later" };
    document.getElementById("breadcrumbCurrent").textContent = names[view];
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("visible");
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => elements.toast.classList.remove("visible"), 3000);
}

function openUploadDialog() {
    elements.uploadError.hidden = true;
    elements.uploadDialog.showModal();
}

function setAccountMethod(method) {
    document.querySelectorAll("[data-auth-method]").forEach((button) => {
        const active = button.dataset.authMethod === method;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-account-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.accountPanel !== method;
    });
    setAccountFeedback("");
}

function setAccountFeedback(message, kind) {
    elements.accountFeedback.textContent = message;
    elements.accountFeedback.hidden = !message;
    elements.accountFeedback.classList.toggle("error", kind === "error");
    elements.accountFeedback.classList.toggle("success", kind === "success");
}

function setEmailMode(mode) {
    emailMode = mode;
    document.querySelectorAll("[data-email-mode]").forEach((button) => {
        const active = button.dataset.emailMode === mode;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
    elements.emailPassword.autocomplete = mode === "signup" ? "new-password" : "current-password";
    elements.emailPassword.placeholder = mode === "signup" ? "At least 8 characters" : "Your password";
    elements.emailAuthSubmit.innerHTML = `${mode === "signup" ? "Create account" : "Sign in"} <span aria-hidden="true">→</span>`;
    setAccountFeedback("");
}

function setPhoneVerificationStep(active) {
    elements.phoneCodeField.hidden = !active;
    elements.phoneCode.required = active;
    elements.phoneNumber.readOnly = active;
    elements.phoneAuthSubmit.innerHTML = `${active ? "Verify phone number" : "Send verification code"} <span aria-hidden="true">→</span>`;
    elements.resendPhoneCode.hidden = !active;
}

function updateAuthControls() {
    const disabled = !supabaseClient || authBusy;
    [
        ...elements.emailSignupForm.querySelectorAll("input"),
        ...elements.phoneSignupForm.querySelectorAll("input"),
        elements.emailAuthSubmit,
        elements.phoneAuthSubmit,
        elements.resendPhoneCode,
        document.getElementById("googleSignupButton"),
        document.getElementById("signOutButton")
    ].forEach((control) => {
        control.disabled = disabled;
    });
}

function updateAccountUi(session) {
    const user = session && session.user;
    elements.accountSignedOut.hidden = Boolean(user);
    elements.accountSession.hidden = !user;
    elements.guestActions.hidden = Boolean(user);
    elements.accountOptional.hidden = Boolean(user);
    elements.accountTriggerText.textContent = user ? "Account" : "Create account";
    elements.signedInIdentity.textContent = user ? (user.email || user.phone || "Your account") : "";
    updateAuthControls();
}

function setAuthSetupStatus(title, message) {
    elements.authSetupTitle.textContent = title;
    elements.authSetupMessage.textContent = message;
}

function getRedirectUrl() {
    if (window.location.protocol === "file:") {
        throw new Error("Open Reelhouse on localhost or its deployed HTTPS address to use authentication.");
    }
    return `${window.location.origin}${window.location.pathname}`;
}

function isServiceRoleKey(key) {
    if (key.startsWith("sb_secret_")) {
        return true;
    }
    const payload = key.split(".")[1];
    if (!payload) {
        return false;
    }
    try {
        const decoded = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
        return JSON.parse(decoded).role === "service_role";
    } catch (error) {
        return false;
    }
}

async function initializeAuth() {
    const config = window.REELHOUSE_AUTH_CONFIG || {};
    const supabaseUrl = typeof config.supabaseUrl === "string" ? config.supabaseUrl.trim() : "";
    const publishableKey = typeof config.publishableKey === "string" ? config.publishableKey.trim() : "";

    updateAccountUi(null);
    if (!supabaseUrl || !publishableKey) {
        setAuthSetupStatus(
            "Supabase setup required",
            "Add your project URL and publishable key in my auth config.js. Enable Email, Phone (SMS), and Google in Supabase Auth."
        );
        return;
    }

    try {
        const projectUrl = new URL(supabaseUrl);
        const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(projectUrl.hostname);
        if (projectUrl.protocol !== "https:" && !(projectUrl.protocol === "http:" && localHost)) {
            throw new Error("Use an HTTPS Supabase project URL (HTTP is only allowed on localhost).");
        }
        if (isServiceRoleKey(publishableKey)) {
            throw new Error("A secret/service-role key cannot be used in the browser. Use the Supabase publishable or anon key.");
        }

        setAuthSetupStatus("Connecting to Supabase…", "Checking the project configuration.");
        const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
        supabaseClient = createClient(supabaseUrl, publishableKey, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        });
        const { data, error } = await supabaseClient.auth.getSession();
        if (error) {
            throw error;
        }

        setAuthSetupStatus(
            "Supabase connected",
            "Email confirmation, SMS delivery, Google OAuth, and this site’s redirect URL must be enabled in your Supabase project."
        );
        updateAccountUi(data.session);
        supabaseClient.auth.onAuthStateChange((_event, session) => updateAccountUi(session));
    } catch (error) {
        supabaseClient = null;
        setAuthSetupStatus("Authentication unavailable", error.message || "Could not connect to Supabase.");
        updateAuthControls();
    }
}

function resetAccountDialog() {
    elements.emailSignupForm.reset();
    elements.phoneSignupForm.reset();
    pendingPhone = null;
    setPhoneVerificationStep(false);
    setEmailMode("signup");
    setAccountMethod("email");
}

function setAuthBusy(busy) {
    authBusy = busy;
    updateAuthControls();
}

async function handleEmailAuth(event) {
    event.preventDefault();
    if (!supabaseClient) {
        return;
    }

    const formData = new FormData(elements.emailSignupForm);
    const email = String(formData.get("email")).trim();
    const password = String(formData.get("password"));
    setAccountFeedback("");
    setAuthBusy(true);

    try {
        if (emailMode === "signup") {
            const { data, error } = await supabaseClient.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: getRedirectUrl() }
            });
            if (error) {
                throw error;
            }
            if (data.session) {
                updateAccountUi(data.session);
                elements.accountDialog.close();
                showToast("Your account is ready.");
            } else {
                elements.emailPassword.value = "";
                setAccountFeedback("Check your email to confirm your address. You can then sign in here.", "success");
            }
        } else {
            const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) {
                throw error;
            }
            updateAccountUi(data.session);
            elements.accountDialog.close();
            showToast("You’re signed in.");
        }
    } catch (error) {
        setAccountFeedback(error.message || "Email authentication failed. Try again.", "error");
    } finally {
        setAuthBusy(false);
    }
}

async function sendPhoneCode(phone) {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
        setAccountFeedback("Enter your phone number in international format, including the country code (for example, +14155550123).", "error");
        return;
    }

    setAccountFeedback("");
    setAuthBusy(true);
    try {
        const { error } = await supabaseClient.auth.signInWithOtp({
            phone,
            options: { shouldCreateUser: true }
        });
        if (error) {
            throw error;
        }
        pendingPhone = phone;
        elements.phoneNumber.value = phone;
        elements.phoneCode.value = "";
        setPhoneVerificationStep(true);
        setAccountFeedback("Verification code sent. Enter the code from your SMS to finish signing in.", "success");
    } catch (error) {
        setAccountFeedback(error.message || "Could not send a verification code. Check your number and try again.", "error");
    } finally {
        setAuthBusy(false);
    }
}

async function handlePhoneAuth(event) {
    event.preventDefault();
    if (!supabaseClient) {
        return;
    }

    if (!pendingPhone) {
        await sendPhoneCode(elements.phoneNumber.value.trim());
        return;
    }

    const token = elements.phoneCode.value.trim();
    if (!token) {
        setAccountFeedback("Enter the verification code from your SMS.", "error");
        return;
    }

    setAccountFeedback("");
    setAuthBusy(true);
    try {
        const { data, error } = await supabaseClient.auth.verifyOtp({
            phone: pendingPhone,
            token,
            type: "sms"
        });
        if (error) {
            throw error;
        }
        pendingPhone = null;
        updateAccountUi(data.session);
        elements.accountDialog.close();
        showToast("Your phone number is verified.");
    } catch (error) {
        setAccountFeedback(error.message || "The code could not be verified. Check it and try again.", "error");
    } finally {
        setAuthBusy(false);
    }
}

async function resendPhoneCode() {
    if (pendingPhone) {
        await sendPhoneCode(pendingPhone);
    }
}

async function handleGoogleAuth() {
    if (!supabaseClient) {
        return;
    }

    setAccountFeedback("");
    setAuthBusy(true);
    try {
        const { error } = await supabaseClient.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: getRedirectUrl() }
        });
        if (error) {
            throw error;
        }
    } catch (error) {
        setAccountFeedback(error.message || "Google sign-in could not be started.", "error");
    } finally {
        setAuthBusy(false);
    }
}

async function handleSignOut() {
    if (!supabaseClient) {
        return;
    }

    setAuthBusy(true);
    setAccountFeedback("");
    try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) {
            throw error;
        }
        updateAccountUi(null);
        elements.accountDialog.close();
        showToast("You’re signed out. You can continue as a guest.");
    } catch (error) {
        setAccountFeedback(error.message || "Could not sign out. Try again.", "error");
    } finally {
        setAuthBusy(false);
    }
}

function closePlayer() {
    elements.player.pause();
    elements.player.removeAttribute("src");
    elements.player.load();
    elements.downloadMovie.removeAttribute("href");
    if (activeVideoUrl) {
        URL.revokeObjectURL(activeVideoUrl);
        activeVideoUrl = null;
    }
}

function playMovie(id) {
    const movie = movies.find((item) => item.id === id);
    if (!movie) {
        showToast("That movie is no longer in your library.");
        return;
    }
    closePlayer();
    activeVideoUrl = URL.createObjectURL(movie.file);
    elements.player.src = activeVideoUrl;
    elements.downloadMovie.href = activeVideoUrl;
    elements.downloadMovie.download = `${escapeFileName(movie.title)}${getMovieExtension(movie.fileName)}`;
    document.getElementById("playerTitle").textContent = movie.title;
    elements.playerDialog.showModal();
}

async function toggleWatchLater(id) {
    const movie = movies.find((item) => item.id === id);
    if (!movie) {
        return;
    }
    movie.watchLater = !movie.watchLater;
    try {
        await saveMovie(movie);
        renderAll();
        showToast(movie.watchLater ? "Saved to Watch later." : "Removed from Watch later.");
    } catch (error) {
        movie.watchLater = !movie.watchLater;
        showToast(`Could not update your watch list: ${error.message}`);
    }
}

function setSelectedFile(file) {
    if (!file) {
        elements.fileName.innerHTML = 'Drop a video here or <span>browse files</span>';
        return;
    }
    elements.fileName.textContent = file.name;
    if (!elements.movieTitle.value.trim()) {
        elements.movieTitle.value = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    }
}

async function handleUpload(event) {
    event.preventDefault();
    const file = elements.movieFile.files[0];
    const title = elements.movieTitle.value.trim();
    const poster = elements.posterFile.files[0] || null;

    if (!file) {
        elements.uploadError.textContent = "Choose a video file before adding your movie.";
        elements.uploadError.hidden = false;
        return;
    }
    if (poster && !poster.type.startsWith("image/")) {
        elements.uploadError.textContent = "The poster must be an image file.";
        elements.uploadError.hidden = false;
        return;
    }

    const yearValue = document.getElementById("movieYear").value;
    const movie = {
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        title,
        genre: document.getElementById("movieGenre").value,
        year: yearValue ? Number(yearValue) : null,
        description: document.getElementById("movieDescription").value.trim(),
        file,
        fileName: file.name,
        poster,
        watchLater: false,
        addedAt: Date.now()
    };

    const saveButton = document.getElementById("saveMovieButton");
    saveButton.disabled = true;
    saveButton.textContent = "Saving movie…";
    elements.uploadError.hidden = true;
    try {
        await saveMovie(movie);
        movies.push(movie);
        movies.sort((first, second) => second.addedAt - first.addedAt);
        renderAll();
        elements.uploadDialog.close();
        elements.uploadForm.reset();
        elements.fileName.innerHTML = 'Drop a video here or <span>browse files</span>';
        elements.movieSearch.value = "";
        selectedGenre = "All";
        document.querySelectorAll(".filter-chip").forEach((chip) => {
            chip.classList.toggle("active", chip.dataset.genre === "All");
        });
        setView("library");
        showToast("Movie added to your library on this device.");
    } catch (error) {
        elements.uploadError.textContent = `Could not save this movie in this browser. Check available storage and try again. (${error.message})`;
        elements.uploadError.hidden = false;
    } finally {
        saveButton.disabled = false;
        saveButton.innerHTML = 'Add to my library <span aria-hidden="true">→</span>';
    }
}

function bindEvents() {
    document.querySelectorAll("[data-open-upload]").forEach((button) => {
        button.addEventListener("click", openUploadDialog);
    });

    document.querySelectorAll("[data-open-account]").forEach((button) => {
        button.addEventListener("click", () => elements.accountDialog.showModal());
    });

    document.querySelectorAll("[data-close-dialog]").forEach((button) => {
        button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close());
    });

    document.querySelectorAll("[data-auth-method]").forEach((button) => {
        button.addEventListener("click", () => setAccountMethod(button.dataset.authMethod));
    });
    document.querySelectorAll("[data-email-mode]").forEach((button) => {
        button.addEventListener("click", () => setEmailMode(button.dataset.emailMode));
    });
    elements.emailSignupForm.addEventListener("submit", handleEmailAuth);
    elements.phoneSignupForm.addEventListener("submit", handlePhoneAuth);
    document.getElementById("resendPhoneCode").addEventListener("click", resendPhoneCode);
    document.getElementById("googleSignupButton").addEventListener("click", handleGoogleAuth);
    document.getElementById("signOutButton").addEventListener("click", handleSignOut);

    document.querySelectorAll("[data-view]").forEach((button) => {
        button.addEventListener("click", () => setView(button.dataset.view));
    });

    document.querySelectorAll("[data-go-view]").forEach((button) => {
        button.addEventListener("click", () => setView(button.dataset.goView));
    });

    document.querySelectorAll(".filter-chip").forEach((button) => {
        button.addEventListener("click", () => {
            selectedGenre = button.dataset.genre;
            document.querySelectorAll(".filter-chip").forEach((chip) => {
                chip.classList.toggle("active", chip === button);
            });
            renderAll();
        });
    });

    elements.movieSearch.addEventListener("input", renderAll);
    elements.librarySearch.addEventListener("input", renderAll);
    elements.uploadForm.addEventListener("submit", handleUpload);
    elements.movieFile.addEventListener("change", () => setSelectedFile(elements.movieFile.files[0]));

    const dropZone = document.getElementById("dropZone");
    ["dragenter", "dragover"].forEach((eventName) => {
        dropZone.addEventListener(eventName, (event) => {
            event.preventDefault();
            dropZone.classList.add("dragging");
        });
    });
    ["dragleave", "drop"].forEach((eventName) => {
        dropZone.addEventListener(eventName, (event) => {
            event.preventDefault();
            dropZone.classList.remove("dragging");
        });
    });
    dropZone.addEventListener("drop", (event) => {
        const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("video/"));
        if (!file) {
            elements.uploadError.textContent = "Drop a video file to add it to your library.";
            elements.uploadError.hidden = false;
            return;
        }
        const transfer = new DataTransfer();
        transfer.items.add(file);
        elements.movieFile.files = transfer.files;
        setSelectedFile(file);
        elements.uploadError.hidden = true;
    });

    document.querySelectorAll(".movie-grid").forEach((grid) => {
        grid.addEventListener("click", (event) => {
            const button = event.target.closest("[data-action]");
            if (!button) {
                return;
            }
            if (button.dataset.action === "play") {
                playMovie(button.dataset.id);
            } else if (button.dataset.action === "watch-later") {
                toggleWatchLater(button.dataset.id);
            }
        });
    });

    elements.uploadDialog.addEventListener("click", (event) => {
        if (event.target === elements.uploadDialog) {
            elements.uploadDialog.close();
        }
    });
    elements.playerDialog.addEventListener("click", (event) => {
        if (event.target === elements.playerDialog) {
            elements.playerDialog.close();
        }
    });
    elements.accountDialog.addEventListener("click", (event) => {
        if (event.target === elements.accountDialog) {
            elements.accountDialog.close();
        }
    });
    elements.playerDialog.addEventListener("close", closePlayer);
    elements.accountDialog.addEventListener("close", resetAccountDialog);

    document.addEventListener("keydown", (event) => {
        if (event.key === "/" && !elements.uploadDialog.open && !elements.playerDialog.open && !elements.accountDialog.open &&
            !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
            event.preventDefault();
            setView("discover");
            elements.movieSearch.focus();
        }
    });
}

async function initialize() {
    bindEvents();
    void initializeAuth();
    try {
        database = await openDatabase();
        movies = await readMovies();
        movies.sort((first, second) => second.addedAt - first.addedAt);
        renderAll();
    } catch (error) {
        showToast(`Could not open your local movie library: ${error.message}`);
        elements.emptyState.querySelector("h3").textContent = "Your library couldn't be opened.";
        elements.emptyState.querySelector("p:not(.eyebrow)").textContent = "This browser may not support local movie storage. Try another browser or check its privacy settings.";
        elements.emptyState.querySelector("[data-open-upload]").disabled = true;
        elements.emptyState.hidden = false;
    }
}

initialize();
