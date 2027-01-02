// ===============================
// ACCOUNTS AND SAVED WORK (Supabase)
// ===============================
// Both values are public by design. Row Level Security, set up in
// supabase/schema.sql, is what keeps each student's work private.
// Never put a secret key (sb_secret_...) in this file.

const SUPABASE_URL = "https://hosyzaefvbchwrsmbwbe.supabase.co";
const SUPABASE_KEY = "sb_publishable_0aR89LpvD6I-HtU_g7YynQ_CNfV-4wr";

// The app keeps working without accounts if the library can't load
const db = typeof supabase === "undefined"
    ? null
    : supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let account = null;

const accountDialog = document.getElementById("accountDialog");
const accountForm = document.getElementById("accountForm");
const accountWork = document.getElementById("accountWork");
const accountEmail = document.getElementById("accountEmail");
const accountPassword = document.getElementById("accountPassword");
const accountMessage = document.getElementById("accountMessage");
const accountSubmit = document.getElementById("accountSubmit");
const accountSwitch = document.getElementById("accountSwitch");
const accountForgot = document.getElementById("accountForgot");
const accountGoogle = document.getElementById("accountGoogle");
const saveStatus = document.getElementById("saveStatus");

// Runs a query and returns its rows, or throws
async function run(query) {
    const { data, error } = await query;

    if (error) {
        throw error;
    }
    return data;
}

// Saving happens behind the scenes, so a failure is shown but never stops
// the student from studying.
async function save(task) {
    try {
        await task();
        saveStatus.textContent = "";
    } catch (error) {
        console.error("Save error:", error);
        saveStatus.textContent = "Not saved";
        saveStatus.title = error.message;
    }
}


// Lets the server tell a logged-in student from a guest
async function accountHeaders() {

    if (!db || !account) {
        return {};
    }

    try {
        const { data } = await db.auth.getSession();
        return data.session
            ? { Authorization: `Bearer ${data.session.access_token}` }
            : {};
    } catch (error) {
        return {};
    }
}


// ===============================
// SAVING
// ===============================

// Each conversation list belongs to one saved chat. Saves for a chat run one
// after another, so messages stay in order.
const savedChats = new WeakMap();

function saveMessages(chat, newMessages) {

    if (!account || newMessages.length === 0) {
        return;
    }

    const saved = savedChats.get(chat) ?? { id: null, unsaved: [], queue: Promise.resolve() };
    savedChats.set(chat, saved);
    saved.unsaved.push(...newMessages);

    const owner = account.id;

    saved.queue = saved.queue.then(() => save(async () => {

        if (account?.id !== owner || saved.unsaved.length === 0) {
            return;
        }

        if (!saved.id) {
            const first = saved.unsaved.find(message => message.role === "user");
            const row = await run(db.from("chats")
                .insert({ title: (first?.content ?? "New chat").slice(0, 80) })
                .select("id")
                .single());
            saved.id = row.id;
        }

        // Anything that failed to save before is tried again here
        const batch = [...saved.unsaved];
        await Promise.all(batch.map(message => message.note?.saving));

        await run(db.from("messages").insert(batch.map(message => ({
            chat_id: saved.id,
            role: message.role,
            content: message.content.slice(0, 50000),
            pages: message.pages ?? [],
            note_id: message.note?.id ?? null
        }))));
        saved.unsaved.splice(0, batch.length);
    }));
}

let quizSaving = Promise.resolve();

function saveQuiz() {

    if (!account || !quizFinished || currentQuiz.length === 0) {
        return;
    }

    const quiz = {
        title: currentQuiz[0].question.slice(0, 80),
        questions: currentQuiz,
        answers: [...userAnswers],
        score: currentQuiz.filter((question, index) => userAnswers[index] === question.answer).length,
        total: currentQuiz.length
    };

    const note = quizNote;

    quizSaving = save(async () => {
        await note?.saving;

        // Each question remembers its PDF, so its topic can be practised later
        quiz.questions = quiz.questions.map(question =>
            ({ ...question, note: question.note ?? note?.id ?? null }));
        await run(db.from("quizzes").insert(quiz));

        quizTopics = [...new Set([
            ...quizTopics,
            ...quiz.questions.map(question => question.topic).filter(Boolean)
        ])];
    });
}

// The plan on screen lives in localStorage. Its id is there only once the
// plan is saved to the account.
let planQueue = Promise.resolve();

function savePlan() {

    if (!account) {
        return;
    }

    const owner = account.id;

    planQueue = planQueue.then(() => save(async () => {

        const content = localStorage.getItem("studymate_plan");

        if (account?.id !== owner || !content) {
            return;
        }

        const id = localStorage.getItem("studymate_plan_id");

        if (id) {
            await run(db.from("plans").update({ progress: topicProgress }).eq("id", id));
            return;
        }

        const hours = Number(studyHoursInput.value);

        // A plan from before signing in whose form was emptied since
        if (!subjectInput.value.trim() || !examDateInput.value || !(hours > 0 && hours <= 24)) {
            return;
        }

        const row = await run(db.from("plans")
            .insert({
                course: subjectInput.value.trim().slice(0, 200),
                exam_date: examDateInput.value,
                topics: Object.keys(topicProgress),
                hours_per_day: hours,
                content,
                progress: topicProgress
            })
            .select("id")
            .single());

        // Skip if a newer plan replaced this one in the meantime
        if (localStorage.getItem("studymate_plan") === content) {
            localStorage.setItem("studymate_plan_id", row.id);
        }
    }));
}

// The search index is a list of 1,536 numbers for each part of a PDF. Each
// number is stored as one byte, which hardly changes the search results.
function packVectors(vectors) {
    return vectors.map(vector => {
        const peak = vector.reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;
        return btoa(String.fromCharCode(
            ...vector.map(value => Math.round(value / peak * 127) & 255)
        ));
    }).join(",");
}

function unpackVectors(text) {
    return text
        ? text.split(",").map(part =>
            Array.from(atob(part), letter => letter.charCodeAt(0) << 24 >> 24))
        : [];
}

// Saves the loaded PDF's text. Adding the same PDF again reuses the saved one.
function saveNotes() {

    const note = currentNote;

    if (!account || !note || note.id || pdfText.trim() === "") {
        return;
    }

    // The database can't hold these two kinds of broken character
    const pages = pdfPages.map(page => {
        const text = page.text.replaceAll("\u0000", "");
        return { page: page.page, text: text.toWellFormed?.() ?? text };
    });

    note.saving = (async () => {
        try {
            const data = new TextEncoder().encode(JSON.stringify(pages));
            const digest = await crypto.subtle.digest("SHA-256", data);
            const hash = Array.from(new Uint8Array(digest), byte =>
                byte.toString(16).padStart(2, "0")).join("");

            const existing = await run(db.from("notes")
                .select("id")
                .eq("hash", hash)
                .maybeSingle());

            note.id = (existing ?? await run(db.from("notes")
                .insert({
                    name: note.name.slice(0, 200),
                    hash,
                    pages,
                    page_count: pages.length
                })
                .select("id")
                .single())).id;

            if (note === currentNote) {
                describeNotes();
                saveIndex();
            }
        } catch (error) {
            console.error("Save PDF error:", error);
            if (note === currentNote) {
                fileName.textContent += `. Not saved: ${error.message}`;
            }
        }
    })();
}

// The index arrives after the text, so it is added to the saved PDF later
function saveIndex() {

    if (!account || !currentNote?.id || pdfEmbeddings.length === 0) {
        return;
    }

    run(db.from("notes")
        .update({ vectors: packVectors(pdfEmbeddings) })
        .eq("id", currentNote.id)
    ).catch(error => console.error("Save index error:", error));
}

// script.js announces finished work with these events
document.addEventListener("studymate:notes", saveNotes);
document.addEventListener("studymate:index", saveIndex);
document.addEventListener("studymate:messages", event =>
    saveMessages(event.detail.chat, event.detail.messages));
document.addEventListener("studymate:quiz", saveQuiz);
document.addEventListener("studymate:plan", () => {
    localStorage.removeItem("studymate_plan_id");
    savePlan();
});
document.addEventListener("studymate:progress", savePlan);


// ===============================
// BRINGING WORK BACK
// ===============================

// Opens a saved PDF, unless another one was added while it was loading
async function openNote(id) {

    const before = uploadId;
    const row = await run(db.from("notes")
        .select("id, name, pages, vectors")
        .eq("id", id)
        .single());

    if (before !== uploadId) {
        throw new Error("another PDF was opened.");
    }
    showSavedNotes({ id: row.id, name: row.name }, row.pages, unpackVectors(row.vectors));
}

// Shows a chat and returns the id of the PDF it used last, if any
async function openChat(id) {

    const rows = await run(db.from("messages")
        .select("role, content, pages, note_id")
        .eq("chat_id", id)
        .order("id", { ascending: false })
        .limit(200));

    const chat = showSavedChat(rows.reverse().map(({ note_id, ...message }) => ({
        ...message,
        note: note_id ? { id: note_id } : null
    })));
    savedChats.set(chat, { id, unsaved: [], queue: Promise.resolve() });

    return rows.findLast(row => row.note_id)?.note_id ?? null;
}

async function openQuiz(id) {
    const quiz = await run(db.from("quizzes")
        .select("questions, answers")
        .eq("id", id)
        .single());
    showSavedQuiz(quiz.questions, quiz.answers);
}

async function openPlan(id) {

    const plan = await run(db.from("plans").select("*").eq("id", id).single());

    localStorage.setItem("studymate_plan_id", plan.id);
    showSavedPlan(plan);
}

// After signing in: keep what was made before, then show the latest work
async function restoreWork() {

    const owner = account.id;

    saveNotes();
    if (conversation.length > 1) {
        saveMessages(conversation, conversation.slice(1));
    }
    saveQuiz();
    savePlan();
    await planQueue;

    const latest = table => run(db.from(table)
        .select("id")
        .order("created_at", { ascending: false })
        .limit(1));

    const [chats, quizzes, plans, notes] = await Promise.all(
        ["chats", "quizzes", "plans", "notes"].map(latest)
    );

    // Never replace something the student has started in the meantime
    const isSame = () => account?.id === owner;
    const tasks = [];

    const restoreNote = async id => {
        if (id && isSame() && !currentNote && !isReadingPdf) {
            await openNote(id).catch(error => console.error("Open PDF error:", error));
        }
    };

    if (isSame() && chats[0] && conversation.length === 1 && !isAnswering) {
        tasks.push(openChat(chats[0].id).then(used => restoreNote(used ?? notes[0]?.id)));
    } else {
        tasks.push(restoreNote(notes[0]?.id));
    }
    if (isSame() && quizzes[0] && currentQuiz.length === 0 && !quizBtn.disabled) {
        tasks.push(openQuiz(quizzes[0].id));
    }
    if (isSame() && plans[0] && !generatePlanBtn.disabled) {
        tasks.push(openPlan(plans[0].id));
    }
    if (isSame()) {
        tasks.push(readQuizzes().catch(error => console.error("Read quizzes error:", error)));
    }
    await Promise.all(tasks);
}

// Leaves nothing behind for the next person on this computer
function forgetWork() {
    ["plan", "plan_id", "course", "exam", "topics", "hours"].forEach(key =>
        localStorage.removeItem(`studymate_${key}`));
    localStorage.removeItem("studyProgress");
    location.reload();
}


// ===============================
// SAVED WORK LIST
// ===============================

function savedRow(title, detail, open, remove) {

    const row = document.createElement("li");
    row.className = "saved-row";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "row";

    const name = document.createElement("span");
    name.textContent = title;
    const note = document.createElement("span");
    note.textContent = detail;
    button.append(name, note);

    button.addEventListener("click", async () => {
        try {
            await open();
            accountDialog.close();
        } catch (error) {
            showAccountMessage("Couldn’t open that: " + error.message);
        }
    });

    const bin = document.createElement("button");
    bin.type = "button";
    bin.className = "text-btn";
    bin.textContent = "Delete";
    bin.setAttribute("aria-label", `Delete ${title}`);
    bin.addEventListener("click", async () => {

        // The first click asks, the second deletes
        if (bin.textContent === "Delete") {
            bin.textContent = "Sure?";
            setTimeout(() => { bin.textContent = "Delete"; }, 4000);
            return;
        }

        try {
            await remove();
            row.remove();
        } catch (error) {
            showAccountMessage("Couldn’t delete that: " + error.message);
        }
    });

    row.append(button, bin);
    return row;
}

async function listWork() {

    const day = date => new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    const newest = (table, columns) => run(db.from(table)
        .select(columns)
        .order("created_at", { ascending: false })
        .limit(30));
    const remove = (table, id) => run(db.from(table).delete().eq("id", id));

    const [notes, chats, quizzes, plans] = await Promise.all([
        newest("notes", "id, name, page_count, created_at"),
        newest("chats", "id, title, created_at"),
        newest("quizzes", "id, title, score, total, created_at"),
        newest("plans", "id, course, exam_date, created_at")
    ]);

    const fill = (id, rows, emptyText) => {
        const list = document.getElementById(id);
        if (rows.length === 0) {
            const empty = document.createElement("li");
            empty.textContent = emptyText;
            rows = [empty];
        }
        list.replaceChildren(...rows);
    };

    fill("savedNotes", notes.map(note => savedRow(
        note.name,
        `${note.page_count} ${note.page_count === 1 ? "page" : "pages"}`,
        async () => {
            await openNote(note.id);
            showSection(notesSection, notesNav);
        },
        async () => {
            await remove("notes", note.id);
            if (currentNote?.id === note.id) {
                clearNotes();
            }
        }
    )), "Add a PDF in Notes to keep it here.");

    fill("savedChats", chats.map(chat => savedRow(
        chat.title,
        day(chat.created_at),
        async () => {
            if (isAnswering) {
                throw new Error("wait for the answer to finish first.");
            }
            const used = await openChat(chat.id);
            showSection(chatSection, chatNav);
            if (used && used !== currentNote?.id && !isReadingPdf) {
                await openNote(used);
            }
        },
        async () => {
            await remove("chats", chat.id);
            if (savedChats.get(conversation)?.id === chat.id) {
                clearChatButton.click();
            }
        }
    )), "Your chats will be kept here.");

    fill("savedQuizzes", quizzes.map(quiz => savedRow(
        quiz.title,
        `${quiz.score} out of ${quiz.total}`,
        async () => {
            if (quizBtn.disabled) {
                throw new Error("wait for the new quiz first.");
            }
            await openQuiz(quiz.id);
            showSection(quizSection, quizNav);
        },
        () => remove("quizzes", quiz.id)
    )), "Finish a quiz to see your score here.");

    fill("savedPlans", plans.map(plan => savedRow(
        plan.course,
        `Exam ${day(`${plan.exam_date}T12:00`)}`,
        async () => {
            if (generatePlanBtn.disabled) {
                throw new Error("wait for the new plan first.");
            }
            await openPlan(plan.id);
            showSection(plannerSection, plannerNav);
        },
        async () => {
            await remove("plans", plan.id);
            if (localStorage.getItem("studymate_plan_id") === plan.id) {
                clearSavedPlan();
            }
        }
    )), "Make a plan to keep it here.");
}


// ===============================
// LOG IN, SIGN UP, RESET PASSWORD
// ===============================

const accountModes = {
    login: { title: "Log in", button: "Log in", switchTo: "signup", switchText: "New here? Make an account" },
    signup: { title: "Make an account", button: "Sign up", switchTo: "login", switchText: "Have an account? Log in" },
    forgot: { title: "Reset your password", button: "Email me a link", switchTo: "login", switchText: "Back to log in" },
    password: { title: "Choose a new password", button: "Save password", switchTo: null, switchText: "" }
};

let accountMode = "login";
let googleReady = false;

// The Google button appears once Google is switched on in Supabase
async function checkGoogle() {

    if (googleReady) {
        return;
    }

    try {
        const response = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
            headers: { apikey: SUPABASE_KEY }
        });
        const settings = await response.json();
        googleReady = settings.external?.google === true;
        accountGoogle.hidden =
            !googleReady || (accountMode !== "login" && accountMode !== "signup");
    } catch (error) {
        console.error("Login settings error:", error);
    }
}

function showAccountMessage(text) {
    accountMessage.textContent = text;
}

function setAccountMode(mode) {

    const { title, button, switchTo, switchText } = accountModes[mode];
    accountMode = mode;

    accountForm.hidden = false;
    accountWork.hidden = true;
    document.getElementById("accountTitle").textContent = title;
    accountSubmit.textContent = button;
    accountSwitch.textContent = switchText;
    accountSwitch.hidden = !switchTo;
    accountForgot.hidden = mode !== "login";
    accountGoogle.hidden = !googleReady || (mode !== "login" && mode !== "signup");

    const needsEmail = mode !== "password";
    const needsPassword = mode !== "forgot";
    accountEmail.closest(".field").hidden = !needsEmail;
    accountEmail.required = needsEmail;
    accountPassword.closest(".field").hidden = !needsPassword;
    accountPassword.required = needsPassword;
    accountPassword.minLength = mode === "login" ? 1 : 8;
    accountPassword.autocomplete = mode === "login" ? "current-password" : "new-password";
    accountPassword.value = "";
    document.getElementById("passwordHint").hidden = mode === "login" || mode === "forgot";

    showAccountMessage("");
}

function openAccount() {

    if (!db) {
        alert("Accounts can’t load right now. Check your connection and refresh.");
        return;
    }

    if (account) {
        accountForm.hidden = true;
        accountWork.hidden = false;
        document.getElementById("accountTitle").textContent = "Saved work";
        document.getElementById("accountWho").textContent = account.email;
        showAccountMessage("");
        listWork().catch(error => showAccountMessage("Couldn’t load your work: " + error.message));
    } else {
        setAccountMode("login");
        checkGoogle();
    }

    if (!accountDialog.open) {
        accountDialog.showModal();
    }
}

function explainAuthError(error) {
    const friendly = {
        invalid_credentials: "That email and password don’t match.",
        email_not_confirmed: "Open the link we emailed you first, then log in.",
        user_already_exists: "You already have an account with this email. Log in instead.",
        email_address_not_authorized: "StudyMate can’t email this address yet.",
        over_email_send_rate_limit: "Too many emails were sent. Try again in an hour.",
        weak_password: "Choose a longer, harder to guess password.",
        same_password: "That’s already your password. Choose a new one."
    };
    return friendly[error.code] ?? error.message;
}

accountForm.addEventListener("submit", async event => {

    event.preventDefault();

    const email = accountEmail.value.trim();
    const password = accountPassword.value;
    const backHere = location.origin + location.pathname;

    accountSubmit.disabled = true;
    showAccountMessage("");

    try {
        if (accountMode === "login") {
            await run(db.auth.signInWithPassword({ email, password }));
            accountDialog.close();

        } else if (accountMode === "signup") {
            const { user, session } = await run(db.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: backHere }
            }));

            if (session) {
                accountDialog.close();
            } else if (user?.identities?.length === 0) {
                showAccountMessage("You already have an account with this email. Log in instead.");
            } else {
                accountPassword.value = "";
                showAccountMessage(`Almost done. Open the link we sent to ${email}.`);
            }

        } else if (accountMode === "forgot") {
            await run(db.auth.resetPasswordForEmail(email, { redirectTo: backHere }));
            showAccountMessage("If that email has an account, a link is on its way.");

        } else {
            await run(db.auth.updateUser({ password }));
            accountDialog.close();
        }
    } catch (error) {
        showAccountMessage(explainAuthError(error));
    } finally {
        accountSubmit.disabled = false;
    }
});

// Google's page replaces this one, so unsaved work is set aside until the
// student comes back.
accountGoogle.addEventListener("click", async () => {

    if (isAnswering) {
        showAccountMessage("Wait for the answer to finish first.");
        return;
    }

    accountGoogle.disabled = true;
    showAccountMessage("");

    try {
        const away = {
            messages: conversation.slice(1).map(message => ({
                ...message,
                note: null,
                usesNotes: Boolean(message.note) && message.note === currentNote
            })),
            quiz: quizFinished ? currentQuiz : [],
            quizUsesNotes: Boolean(quizNote) && quizNote === currentNote,
            answers: userAnswers
        };

        try {
            sessionStorage.setItem("studymate_away", JSON.stringify({
                ...away,
                notes: currentNote && {
                    name: currentNote.name,
                    pages: pdfPages,
                    vectors: packVectors(pdfEmbeddings)
                }
            }));
        } catch (error) {
            // A very long PDF doesn't fit and has to be added again
            sessionStorage.setItem("studymate_away", JSON.stringify(away));
        }
        await run(db.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: location.origin + location.pathname }
        }));
    } catch (error) {
        showAccountMessage(explainAuthError(error));
    } finally {
        accountGoogle.disabled = false;
    }
});

function bringBackWork() {

    const away = sessionStorage.getItem("studymate_away");

    if (!away) {
        return;
    }
    sessionStorage.removeItem("studymate_away");

    const { messages: chat, quiz, quizUsesNotes, answers, notes } = JSON.parse(away);

    if (notes) {
        showSavedNotes({ id: null, name: notes.name }, notes.pages, unpackVectors(notes.vectors));
    }

    if (chat.length > 0) {
        showSavedChat(chat.map(message => ({
            ...message,
            note: message.usesNotes ? currentNote : null
        })));
    }
    if (quiz.length > 0) {
        showSavedQuiz(quiz, answers, quizUsesNotes ? currentNote : null);
    }
    setWorkspaceOpen(true);
}

accountSwitch.addEventListener("click", () => setAccountMode(accountModes[accountMode].switchTo));
accountForgot.addEventListener("click", () => setAccountMode("forgot"));
document.getElementById("accountClose").addEventListener("click", () => accountDialog.close());

document.getElementById("logOutBtn").addEventListener("click", async () => {
    await Promise.all([planQueue, quizSaving, currentNote?.saving, savedChats.get(conversation)?.queue]);

    if (saveStatus.textContent && !confirm("Some of your work isn’t saved yet and will be lost. Log out anyway?")) {
        return;
    }

    // "local" signs out this browser only, and works even when offline
    await db.auth.signOut({ scope: "local" });
});

document.querySelectorAll("[data-account]").forEach(button =>
    button.addEventListener("click", openAccount));


// ===============================
// SIGNED IN OR OUT
// ===============================

function showAccountState() {
    document.querySelectorAll("[data-account]").forEach(button => {
        button.textContent = account ? "Saved work" : "Log in";
    });
    clearChatButton.textContent = account ? "New chat" : "Clear chat";
}

if (db) {

    // An email link that has expired, or a Google login that was cancelled
    const linkError = [location.hash.slice(1), location.search]
        .map(part => new URLSearchParams(part))
        .find(part => part.has("error_description"));

    bringBackWork();

    db.auth.onAuthStateChange((event, session) => {

        const before = account;
        account = session?.user ?? null;
        showAccountState();

        // Supabase calls have to wait until this callback has returned
        setTimeout(() => {

            if (event === "PASSWORD_RECOVERY") {
                setAccountMode("password");
                if (!accountDialog.open) {
                    accountDialog.showModal();
                }
            }

            // Signed out here, or the login expired since the last visit
            if (!account && (before || localStorage.getItem("studymate_plan_id"))) {
                forgetWork();
            } else if (account && account.id !== before?.id) {
                save(restoreWork).then(() => {
                    if (!progressPage.hidden) {
                        showProgress();
                    }
                });
            }
        });
    });

    if (linkError) {
        history.replaceState(null, "", location.pathname);
        openAccount();
        showAccountMessage(
            linkError.get("error_code") === "otp_expired"
                ? "That link has expired or was already used. Ask for a new one."
                : `Login didn’t finish: ${linkError.get("error_description")}`
        );
    }
}
