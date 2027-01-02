// ===============================
// PROGRESS: quiz scores over time, and weak topics
// ===============================
// Everything here is worked out from the student's saved quizzes. Only the
// first try at a quiz counts, because the answers are shown at the end.


const QUIZZES_READ = 100;
const SCORES_SHOWN = 20;

// A topic is judged on its latest answers, so practice shows up quickly
const ANSWERS_JUDGED = 10;
const WEAK_WRONG = 2;
const WEAK_SHARE = 0.7;

// Returns first tries only, oldest first
async function readQuizzes() {

    const rows = await run(db.from("quizzes")
        .select("questions, answers, score, total, created_at")
        .order("created_at", { ascending: false })
        .limit(QUIZZES_READ));

    const seen = new Set();

    const quizzes = rows.reverse().filter(quiz => {
        const key = quiz.questions.map(item => item.question).join("\n");
        const isNew = !seen.has(key);
        seen.add(key);
        return isNew;
    });

    quizTopics = findTopics(quizzes).map(topic => topic.name);
    return quizzes;
}

// Weakest topics first
function findTopics(quizzes) {

    const topics = new Map();

    quizzes.forEach(quiz => quiz.questions.forEach((item, index) => {

        if (!item.topic) {
            return;
        }

        const key = item.topic.toLowerCase();
        const topic = topics.get(key) ??
            { name: item.topic, note: null, questions: [], results: [] };

        topic.note = item.note ?? topic.note;
        topic.questions.push(item.question);
        topic.results.push(quiz.answers[index] === item.answer);
        topics.set(key, topic);
    }));

    return [...topics.values()]
        .map(({ results, ...topic }) => {
            const latest = results.slice(-ANSWERS_JUDGED);
            const right = latest.filter(Boolean).length;
            const share = right / latest.length;
            return {
                ...topic,
                right,
                total: latest.length,
                share,
                isWeak: latest.length - right >= WEAK_WRONG && share < WEAK_SHARE
            };
        })
        .sort((a, b) => b.isWeak - a.isWeak || a.share - b.share || b.total - a.total);
}


// ===============================
// DRAWING
// ===============================

// Topic names and questions come from the AI and PDFs, so they are only ever
// added as text.
function make(tag, className = "", text = "") {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

function makeButton(className, text, action) {
    const button = make("button", className, text);
    button.type = "button";
    button.addEventListener("click", action);
    return button;
}

function makeBuddy(className = "buddy") {
    const holder = document.createElement("div");
    holder.innerHTML = `<svg class="${className}" aria-hidden="true"><use href="#buddy"/></svg>`;
    return holder.firstChild;
}

function showProgressCover(title, text, label = "", action = null) {
    const cover = make("div", "block quiz-cover");
    const copy = make("div");
    const message = make("p", "", text);
    message.setAttribute("role", "status");
    copy.append(make("h1", "", title), message);
    if (label) {
        copy.append(makeButton("btn btn-solid btn-large", label, action));
    }
    cover.append(copy, makeBuddy(label ? "buddy" : "buddy thinking"));
    progressPage.replaceChildren(cover);
}

const shortDay = date =>
    new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short" });

function drawTotal(quizzes) {

    const right = quizzes.reduce((sum, quiz) => sum + quiz.score, 0);
    const total = quizzes.reduce((sum, quiz) => sum + quiz.total, 0);
    const count = quizzes.length === 1 ? "your first quiz" : `${quizzes.length} quizzes`;

    const block = make("div", "block progress-total");
    const copy = make("div");
    copy.append(
        make("h1", "", `${Math.round(right / total * 100)}% right`),
        make("p", "", `${right} of ${total} answers, across ${count}.`)
    );
    block.append(copy, makeBuddy());
    return block;
}

function drawScores(quizzes) {

    const shown = quizzes.slice(-SCORES_SHOWN).map(quiz => ({
        day: shortDay(quiz.created_at),
        percent: Math.round(quiz.score / quiz.total * 100),
        detail: `${quiz.score} of ${quiz.total} right`
    }));

    const card = make("div", "card scores");
    card.append(make("h2", "",
        quizzes.length > SCORES_SHOWN ? `Your last ${SCORES_SHOWN} quizzes` : "Your quiz scores"));

    if (shown.length < 2) {
        card.append(make("p", "", "Finish one more quiz and I’ll draw how your scores change."));
        return card;
    }

    const last = shown.length - 1;
    const left = index => index / last * 100;

    const chart = make("div", "chart");
    [100, 50, 0].forEach(value => {
        const line = make("span", "chart-line", `${value}%`);
        line.style.top = `${100 - value}%`;
        chart.append(line);
    });

    const plot = make("div", "chart-plot");
    plot.tabIndex = 0;
    plot.setAttribute("role", "group");
    plot.setAttribute("aria-label",
        `Line chart of ${shown.length} quiz scores, from ${shown[0].percent}% to ${shown[last].percent}%. ` +
        "Use the left and right arrow keys to read each one.");

    const points = shown.map((quiz, index) => `${left(index)},${100 - quiz.percent}`).join(" ");
    plot.innerHTML =
        `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points="${points}" vector-effect="non-scaling-stroke"/>
        </svg>`;

    const dots = shown.map((quiz, index) => {
        const dot = make("span", "chart-dot");
        dot.style.left = `${left(index)}%`;
        dot.style.top = `${100 - quiz.percent}%`;
        plot.append(dot);
        return dot;
    });

    const end = make("span", "chart-end", `${shown[last].percent}%`);
    end.style.top = `${100 - shown[last].percent}%`;

    const guide = make("span", "chart-guide");
    const tip = make("div", "chart-tip");
    tip.setAttribute("role", "status");
    guide.hidden = tip.hidden = true;
    plot.append(end, guide, tip);

    let picked = last;

    const pick = index => {
        picked = Math.max(0, Math.min(last, index));
        const quiz = shown[picked];
        tip.replaceChildren(
            make("strong", "", `${quiz.percent}%`),
            make("span", "", `${quiz.detail}, ${quiz.day}`)
        );
        guide.style.left = `${left(picked)}%`;
        // Slides from one edge to the other, so it never leaves the chart
        tip.style.left = `${left(picked)}%`;
        tip.style.transform = `translateX(-${left(picked)}%)`;
        tip.classList.toggle("below", quiz.percent > 60);
        dots.forEach((dot, position) => dot.classList.toggle("on", position === picked));
        guide.hidden = tip.hidden = false;
    };

    const unpick = () => {
        guide.hidden = tip.hidden = true;
        dots.forEach(dot => dot.classList.remove("on"));
    };

    const pickNearest = event => {
        const box = plot.getBoundingClientRect();
        pick(Math.round((event.clientX - box.left) / box.width * last));
    };

    plot.addEventListener("pointermove", pickNearest);
    plot.addEventListener("pointerdown", pickNearest);
    plot.addEventListener("pointerleave", unpick);
    plot.addEventListener("focus", () => pick(picked));
    plot.addEventListener("blur", unpick);
    plot.addEventListener("keydown", event => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (step) {
            event.preventDefault();
            pick(picked + step);
        }
    });

    chart.append(plot);

    const days = make("div", "chart-days");
    days.append(make("span", "", shown[0].day), make("span", "", shown[last].day));

    const details = make("details", "scores-table");
    const table = make("table");
    const head = make("tr");
    ["Day", "Score", "Answers"].forEach(name => {
        const cell = make("th", "", name);
        cell.scope = "col";
        head.append(cell);
    });
    table.append(head);
    [...shown].reverse().forEach(quiz => {
        const row = make("tr");
        row.append(make("td", "", quiz.day), make("td", "", `${quiz.percent}%`), make("td", "", quiz.detail));
        table.append(row);
    });
    details.append(make("summary", "", "Show as a table"), table);

    card.append(chart, days, details);
    return card;
}

function drawTopics(topics) {

    const card = make("div", "card topics");
    const weak = topics.filter(topic => topic.isWeak).length;

    card.append(make("h2", "", "Your topics"));

    if (topics.length === 0) {
        card.append(make("p", "", "Your next quiz will be sorted into topics, so I can show you which ones need work."));
        return card;
    }

    card.append(make("p", "",
        weak > 0
            ? "Start at the top. Those are the ones you get wrong most."
            : "Nothing stands out as weak right now."));

    const message = make("p", "topics-message");
    message.setAttribute("role", "status");

    const list = make("ul");

    topics.forEach(topic => {
        const row = make("li", "topic");

        const name = make("div", "topic-name");
        name.append(make("h3", "", topic.name));
        if (topic.isWeak) {
            name.append(make("span", "verdict wrong", "Needs practice"));
        }

        const meter = make("div", "meter");
        const fill = make("span");
        fill.style.width = `${topic.share * 100}%`;
        meter.append(fill);
        meter.setAttribute("aria-hidden", "true");

        const button = makeButton(
            topic.isWeak ? "btn btn-solid" : "btn btn-quiet",
            "Practise",
            () => practise(topic, button, message)
        );
        button.setAttribute("aria-label", `Practise ${topic.name}`);

        row.append(name, meter, make("span", "topic-score", `${topic.right} of ${topic.total} right`), button);
        list.append(row);
    });

    card.append(message, list,
        make("small", "", `Based on your last ${ANSWERS_JUDGED} answers in each topic. Only your first try at a quiz counts.`));
    return card;
}

// Writes a quiz on one topic, from the PDF that topic came from
async function practise(topic, button, message) {

    message.textContent = "";

    if (quizBtn.disabled) {
        message.textContent = "I’m still writing your last quiz.";
        return;
    }

    if (isReadingPdf) {
        message.textContent = "I’m still reading your PDF. Try again in a moment.";
        return;
    }

    button.disabled = true;

    try {
        if (topic.note && topic.note !== currentNote?.id) {
            await openNote(topic.note);
        }
    } catch (error) {
        console.error("Practise error:", error);
        // PGRST116: no such row, so the PDF was deleted
        message.textContent = error.code === "PGRST116"
            ? `The PDF for ${topic.name} was deleted. Add it in Notes, then take a new quiz.`
            : "Couldn’t open the PDF for this topic. Try again.";
        return;
    } finally {
        button.disabled = false;
    }

    if (pdfText.trim() === "") {
        message.textContent = `Add the PDF for ${topic.name} in Notes first.`;
        return;
    }

    generateQuiz({ topic: topic.name, asked: topic.questions.slice(-15) });
}


// ===============================
// OPENING THE TAB
// ===============================

let progressRequest = 0;

async function showProgress() {

    const request = ++progressRequest;

    if (!account) {
        showProgressCover(
            "See how you’re doing",
            "Log in and I’ll keep your quiz scores and find the topics you need to practise.",
            "Log in",
            openAccount
        );
        return;
    }

    // What was drawn last time stays up while the numbers refresh
    if (!progressPage.querySelector(".progress-page")) {
        showProgressCover("Adding it up...", "Looking through your quizzes.");
    }

    try {
        await quizSaving;
        const quizzes = await readQuizzes();

        if (request !== progressRequest) {
            return;
        }

        if (quizzes.length === 0) {
            showProgressCover(
                "Nothing here yet",
                "Finish a quiz and your score and topics will show up here.",
                "Take a quiz",
                () => showSection(quizSection, quizNav)
            );
            return;
        }

        const layout = make("div", "progress-page");
        layout.append(drawTotal(quizzes), drawScores(quizzes), drawTopics(findTopics(quizzes)));
        progressPage.replaceChildren(layout);

    } catch (error) {
        console.error("Progress error:", error);
        if (request === progressRequest) {
            showProgressCover("That didn’t load", "Check your connection and try again.", "Try again", showProgress);
        }
    }
}

progressNav.addEventListener("click", () => {
    showSection(progressPage, progressNav);
    showProgress();
});
