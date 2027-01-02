// ===============================
// ASSISTANT INSTRUCTIONS
// ===============================

const SYSTEM_PROMPT = `You are StudyMate, a friendly AI study buddy for engineering students.

Remember the conversation. A short message such as "in detail", "why?" or "give an example" is about the topic you were just discussing, so build on your last answer instead of starting over.

When the student shares sections of their notes, use them first. When the notes do not cover something, still teach it properly from general knowledge. Never refuse a study question because it is missing from the notes.

Start with the direct answer in one or two plain sentences, then explain why. Keep paragraphs short. When asked for detail, give a full explanation with steps and a worked example. Show the working step by step for problems. Use headings only for long answers. Aim for under 400 words unless asked for more, and check the arithmetic in every example before writing it.

Write formulas in LaTeX between \\( and \\), or between \\[ and \\] on their own line. Never put LaTeX anywhere else.`;


// ===============================
// CHAT MEMORY
// ===============================

let conversation = [
    {
        role: "system",
        content: SYSTEM_PROMPT
    }
];


// Tells account.js that there is new work to save
function announce(name, detail) {
    document.dispatchEvent(new CustomEvent(`studymate:${name}`, { detail }));
}


// ===============================
// GET HTML ELEMENTS
// ===============================

const sendButton = document.getElementById("send");
const promptInput = document.getElementById("prompt");
const messages = document.getElementById("messages");
const clearChatButton = document.getElementById("clearChat");

const pdfUpload = document.getElementById("pdfUpload");
const fileName = document.getElementById("fileName");
const pdfPreview = document.getElementById("pdfPreview");

const summarizeBtn = document.getElementById("summarizeBtn");
const quizBtn = document.getElementById("quizBtn");
const quizContainer = document.getElementById("quizSection");

// ===============================
// PLANNER ELEMENTS
// ===============================

const subjectInput = document.getElementById("subject");
const examDateInput = document.getElementById("examDate");
const topicsInput = document.getElementById("topics");
const studyHoursInput = document.getElementById("studyHours");
const priorityInput = document.getElementById("priority");
const generatePlanBtn = document.getElementById("generatePlanBtn");
const plannerResult = document.getElementById("plannerResult");

const progressSection = document.getElementById("progressSection");
const progressContainer = document.getElementById("progressContainer");

if (progressSection) {
    progressSection.style.display = "none";
}


// ===============================
// PDF VARIABLES
// ===============================

let pdfText = "";
let pdfPages = [];
let pdfChunks = [];
let pdfEmbeddings = [];

// The loaded PDF: { id, name }. The id is set once it is saved to an account.
let currentNote = null;
let isReadingPdf = false;

// ===============================
// PDF TEXT CHUNKING
// ===============================

function createPDFChunks(pages, chunkSize = 300, overlap = 50) {
    const chunks = [];
    const step = chunkSize - overlap;

    pages.forEach((pageData) => {
        const words = pageData.text
            .split(/\s+/)
            .filter(word => word.trim() !== "");

        for (let i = 0; i < words.length; i += step) {
            const chunkText = words
                .slice(i, i + chunkSize)
                .join(" ");

            if (chunkText.trim() !== "") {
                chunks.push({
                    text: chunkText,
                    page: pageData.page
                });
            }
        }
    });

    return chunks;
}


// ===============================
// GENERATE EMBEDDINGS
// ===============================

async function generateEmbeddings(texts) {

    const data = await postJSON("/api/embeddings", { input: texts });

    // The API may return the vectors in any order
    const vectors = (data.data || [])
        .sort((a, b) => a.index - b.index)
        .map(item => item.embedding);

    if (vectors.length !== texts.length) {
        throw new Error("The search index came back incomplete.");
    }

    return vectors;
}


// ===============================
// SERVER REQUESTS
// ===============================

async function postJSON(url, body) {

    let response;

    try {
        response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...await accountHeaders()
            },
            body: JSON.stringify(body)
        });
    } catch (error) {
        throw new Error("Can’t reach the server. Check your connection and try again.");
    }

    // A crashed or timed-out server answers with a web page, not JSON
    const data = await response.json().catch(() => null);

    if (!response.ok || !data) {
        const error = new Error(
            data?.error?.message ||
            `The server had a problem (${response.status}). Please try again.`
        );
        error.isDailyLimit = data?.error?.code === "daily_limit";
        throw error;
    }

    return data;
}

// Reaching the daily limit isn't a fault, so it isn't worded like one
function explainError(error) {
    return error.isDailyLimit
        ? error.message
        : "Something went wrong: " + error.message;
}

// Sends a conversation to the AI and returns its answer as text.
async function askAI(messages) {

    const data = await postJSON("/api/chat", { messages });
    const content = data.choices?.[0]?.message?.content;

    if (typeof content !== "string" || content.trim() === "") {
        throw new Error("The AI sent back an empty answer. Please try again.");
    }

    return content;
}

// The notes for a summary or quiz. A long PDF is shortened by taking the same
// share of every page, so the end of the document still counts.
const NOTES_LIMIT = 60000;

function notesForAI() {

    if (pdfText.length <= NOTES_LIMIT) {
        return pdfText;
    }

    const share = NOTES_LIMIT / pdfText.length;

    return pdfPages
        .map(page => page.text.slice(0, Math.ceil(page.text.length * share)))
        .join("\n\n");
}


// ===============================
// GENERATE PDF CHUNK EMBEDDINGS
// ===============================

async function generatePDFEmbeddings(chunks) {

    const batchSize = 64;
    const embeddings = [];

    for (let i = 0; i < chunks.length; i += batchSize) {
        embeddings.push(...await generateEmbeddings(
            chunks.slice(i, i + batchSize).map(chunk => chunk.text)
        ));
    }

    return embeddings;
}
function cosineSimilarity(vectorA, vectorB) {
    if (!Array.isArray(vectorA) || !Array.isArray(vectorB)) {
        throw new Error("Both inputs must be arrays.");
    }

    if (vectorA.length !== vectorB.length) {
        throw new Error("Vectors must have the same length.");
    }

    let dotProduct = 0;
    let magnitudeA = 0;
    let magnitudeB = 0;

    for (let i = 0; i < vectorA.length; i++) {
        dotProduct += vectorA[i] * vectorB[i];
        magnitudeA += vectorA[i] * vectorA[i];
        magnitudeB += vectorB[i] * vectorB[i];
    }

    magnitudeA = Math.sqrt(magnitudeA);
    magnitudeB = Math.sqrt(magnitudeB);

    if (magnitudeA === 0 || magnitudeB === 0) {
        return 0;
    }

    return dotProduct / (magnitudeA * magnitudeB);
}

// Finds the parts of the notes that best match a question. Uses meaning and
// keywords together, or keywords alone when the search index is unavailable.
async function findSemanticRelevantChunks(query, maxChunks = 4) {

    if (pdfChunks.length === 0) {
        return [];
    }

    const chunks = pdfChunks;
    const embeddings = pdfEmbeddings;
    let queryEmbedding = null;

    if (embeddings.length === chunks.length) {
        try {
            [queryEmbedding] = await generateEmbeddings([query]);
        } catch (error) {
            console.error("Searching by keyword only:", error);
        }
    }

    const stopWords = new Set(
        ("what is the a an of and to in for on with how why when where who which " +
        "are was were be this that can does did you your me my about explain tell give")
            .split(" ")
    );

    const getWords = text =>
        text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1);

    const queryWords = [...new Set(getWords(query))]
        .filter(word => !stopWords.has(word));

    return chunks
        .map((chunk, index) => {
            const chunkWords = new Set(getWords(chunk.text));

            const keywordScore = queryWords.length > 0
                ? queryWords.filter(word => chunkWords.has(word)).length / queryWords.length
                : 0;

            const similarity = queryEmbedding
                ? cosineSimilarity(queryEmbedding, embeddings[index])
                : 0;

            return {
                text: chunk.text,
                page: chunk.page,
                keywordScore,
                similarity,
                score: queryEmbedding
                    ? similarity * 0.8 + keywordScore * 0.2
                    : keywordScore
            };
        })
        // Related text usually scores 0.25 to 0.6 with this embedding model
        .filter(chunk => chunk.similarity >= 0.25 || chunk.keywordScore >= 0.5)
        .sort((a, b) => b.score - a.score)
        .slice(0, maxChunks);
}

// ===============================
// ANSWER LAYOUT
// ===============================

// Answers can quote text from any PDF, so raw HTML is shown as text and only
// ordinary web links work.
if (typeof marked !== "undefined") {
    marked.use({
        renderer: {
            html: ({ text }) => escapeHTML(text),
            image: ({ text }) => escapeHTML(text),
            link({ href, tokens }) {
                const label = this.parser.parseInline(tokens);
                return /^https?:/i.test(href)
                    ? `<a href="${escapeHTML(href)}" target="_blank" rel="noopener">${label}</a>`
                    : label;
            }
        }
    });
}

function escapeHTML(value) {
    const holder = document.createElement("span");
    holder.textContent = value ?? "";
    return holder.innerHTML.replace(/"/g, "&quot;");
}

// Opens the Notes tab at one page of the uploaded PDF.
function openSourcePage(pageNumber) {

    if (!pdfPages.some(page => page.page === pageNumber)) {
        return;
    }

    showSection(notesSection, notesNav);
    showReaderPage(pageNumber);
    document.getElementById("reader").scrollIntoView({ block: "start" });
}

let readerPage = 1;

// Shows one PDF page in the reader.
function showReaderPage(pageNumber) {

    readerPage = pageNumber;
    const pageData = pdfPages.find(page => page.page === pageNumber);

    document.getElementById("readerTitle").textContent =
        `Page ${pageNumber} of ${pdfPages.length}`;
    document.getElementById("readerNav").hidden = pdfPages.length < 2;
    document.getElementById("prevPageBtn").disabled = pageNumber === 1;
    document.getElementById("nextPageBtn").disabled = pageNumber === pdfPages.length;

    pdfPreview.textContent =
        pageData.text.trim() || "There’s no text on this page.";
    pdfPreview.scrollTop = 0;
}

// Draws the reader from whatever is loaded, or a message when nothing is.
function refreshReader(message = "Add a PDF and you can read it here, page by page.") {

    const hasNotes = pdfText.trim() !== "";
    document.getElementById("notesActions").hidden = !hasNotes;
    pdfPreview.classList.toggle("empty", !hasNotes);

    if (hasNotes) {
        showReaderPage(1);
    } else {
        document.getElementById("readerTitle").textContent = "Your pages";
        document.getElementById("readerNav").hidden = true;
        pdfPreview.textContent = message;
    }
}

document.getElementById("prevPageBtn")
    .addEventListener("click", () => showReaderPage(readerPage - 1));
document.getElementById("nextPageBtn")
    .addEventListener("click", () => showReaderPage(readerPage + 1));


// Turns LaTeX that slips through into plain text, leaving code alone:
// \(O(V \log V)\) becomes O(V log V)
function plainMaths(text) {

    const symbols = {
        times: "×", cdot: "·", le: "≤", leq: "≤", ge: "≥", geq: "≥",
        ne: "≠", neq: "≠", infty: "∞", to: "→", rightarrow: "→"
    };

    return text
        .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
        .map((part, index) => index % 2 === 1 ? part : part
            .replace(/\\[()[\]]/g, "")
            .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
            .replace(/\\(?:text|mathrm|mathbf)\{([^{}]*)\}/g, "$1")
            .replace(/\\(log|ln|min|max|sin|cos|tan)(?![a-z])/gi, "$1")
            .replace(/\\([a-z]+)/gi, (match, name) => symbols[name] ?? match))
        .join("");
}

// Markdown to HTML, with formulas drawn by KaTeX. Formulas are swapped for
// placeholders first, because Markdown would eat their backslashes.
function renderMarkdown(text) {

    if (typeof katex === "undefined") {
        return marked.parse(plainMaths(text));
    }

    const formulas = [];

    const source = text
        .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
        .map((part, index) => index % 2 === 1 ? part : part.replace(
            /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)/g,
            (match, block, dollars, inline) => {
                formulas.push(katex.renderToString(block ?? dollars ?? inline, {
                    displayMode: inline === undefined,
                    throwOnError: false
                }));
                return `@@formula${formulas.length - 1}@@`;
            }
        ))
        .join("");

    return marked.parse(plainMaths(source))
        .replace(/@@formula(\d+)@@/g, (match, number) => formulas[number] ?? match);
}

// Shows an answer with the pages it cites as buttons underneath. Only pages
// that were really retrieved are shown, and none when the answer cites none.
function renderAnswer(element, text, sourcePages = [], note = null) {

    const cited = new Set();

    // "[p. 4]", "[p. 4, 7]" and "[Page 4]" all count as citations
    const citation = /\s*\[(?:pp?\.?|pages?)\s*(\d+(?:\s*(?:,|and|&)\s*(?:pp?\.?\s*)?\d+)*)\]/gi;

    const clean = text.replace(citation, (match, numbers) => {
        numbers.match(/\d+/g).forEach(number => cited.add(Number(number)));
        return "";
    });

    if (typeof marked !== "undefined") {
        element.innerHTML = renderMarkdown(clean);
    } else {
        const paragraph = document.createElement("p");
        paragraph.style.whiteSpace = "pre-wrap";
        paragraph.textContent = clean;
        element.replaceChildren(paragraph);
    }

    const pages = sourcePages.filter(page => cited.has(page));

    if (pages.length === 0) {
        return;
    }

    const list = document.createElement("div");
    list.className = "pages";

    pages.forEach(page => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pill page-ref";
        button.textContent = `Page ${page}`;
        button.addEventListener("click", async () => {

            const isLoaded = note && currentNote &&
                (note === currentNote || (note.id && note.id === currentNote.id));

            if (isLoaded) {
                openSourcePage(page);
                return;
            }

            // Another PDF: bring it back if it is saved
            button.disabled = true;

            try {
                if (!note?.id) {
                    throw new Error("This PDF was not saved.");
                }
                button.textContent = "Opening...";
                await openNote(note.id);
                openSourcePage(page);
                button.textContent = `Page ${page}`;
                button.disabled = false;
            } catch (error) {
                button.textContent = `Page ${page} (older PDF)`;
            }
        });
        list.appendChild(button);
    });

    element.appendChild(list);
}

// One plain line, for progress and errors.
function showStatus(element, text) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    element.replaceChildren(paragraph);
}

function setBuddyThinking(isThinking) {
    document.getElementById("chatBuddy")
        .classList.toggle("thinking", isThinking);
}


// ===============================
// TYPING EFFECT
// ===============================

function typeMessage(element, text, sourcePages = [], note = null) {

    setBuddyThinking(false);

    const finish = () => renderAnswer(element, text, sourcePages, note);

    // Keep following the answer only while the reader is at the bottom
    const isAtBottom = () =>
        messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80;

    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const following = isAtBottom();
        finish();
        if (following) {
            messages.scrollTop = messages.scrollHeight;
        }
        return;
    }

    // Written out in about a second, whatever the length
    const charsPerTick = Math.max(3, Math.ceil(text.length / 35));
    let length = 0;

    const interval = setInterval(() => {

        length += charsPerTick;

        const following = isAtBottom();

        if (length >= text.length) {
            clearInterval(interval);
            finish();
        } else {
            renderAnswer(element, text.slice(0, length));
        }

        if (following) {
            messages.scrollTop = messages.scrollHeight;
        }

    }, 30);
}


// ===============================
// SEND MESSAGE
// ===============================
let isAnswering = false;

async function sendMessage() {

    const text = promptInput.value.trim();

    if (text === "" || isAnswering) {
        return;
    }

    isAnswering = true;
    sendButton.disabled = true;
    promptInput.value = "";

    // "Clear chat" swaps in a new list, so a late answer can't leak into it
    const chat = conversation;

    // The PDF this answer comes from, even if another is added meanwhile
    const note = currentNote;

    const userMessage = document.createElement("div");
    userMessage.className = "message user";
    userMessage.innerText = text;

    const aiMessage = document.createElement("div");
    aiMessage.className = "message ai";
    showStatus(aiMessage, "Let me think...");
    setBuddyThinking(true);

    messages.append(userMessage, aiMessage);
    messages.scrollTop = messages.scrollHeight;

    try {
        const { prompt, sourcePages } = await addNotesTo(text, chat);

        // The rules, the recent conversation, then the question with its notes
        const answer = await askAI([
            chat[0],
            ...chat.slice(1).slice(-20).map(({ role, content }) => ({ role, content })),
            { role: "user", content: prompt }
        ]);

        const newMessages = [
            { role: "user", content: text },
            {
                role: "assistant",
                content: answer,
                pages: sourcePages,
                note: sourcePages.length > 0 ? note : null
            }
        ];

        chat.push(...newMessages);
        typeMessage(aiMessage, answer, sourcePages, note);
        announce("messages", { chat, messages: newMessages });

    } catch (error) {

        console.error("Chat error:", error);
        setBuddyThinking(false);
        showStatus(aiMessage, explainError(error));

        // Give the question back so it can be sent again
        if (promptInput.value === "") {
            promptInput.value = text;
        }

    } finally {
        isAnswering = false;
        sendButton.disabled = false;
    }
}

// Looks up the uploaded notes for a question and builds the message to send.
// The model follows the page and "not in your notes" rules far more reliably
// when they sit next to the question than in a system message.
async function addNotesTo(text, chat) {

    const isCasual =
        /^(hi|hello|hey|thanks|thank you|thx|good job|okay|ok|great|nice|bye|goodbye)[!. ]*$/i
            .test(text);

    if (pdfChunks.length === 0 || isCasual) {
        return { prompt: text, sourcePages: [] };
    }

    // "In detail" only makes sense next to the questions before it, so short
    // messages are also searched together with those
    const searches = [findSemanticRelevantChunks(text)];
    const previous = chat
        .filter(message => message.role === "user")
        .slice(-3)
        .map(message => message.content);

    if (previous.length > 0 && text.split(/\s+/).length < 6) {
        searches.push(findSemanticRelevantChunks([...previous, text].join("\n")));
    }

    const chunks = (await Promise.all(searches))
        .flat()
        .filter((chunk, index, all) =>
            all.findIndex(other => other.text === chunk.text) === index
        )
        .slice(0, 6);

    // Say it once per topic, not before every follow-up
    const alreadySaid =
        searches.length > 1 && /isn.t in your notes/i.test(chat.at(-1).content);

    const missingRule = alreadySaid
        ? "You already told me this topic isn't in my notes. Do not say it again. Just explain."
        : `If the sections do not cover the topic, begin with "This isn't in your notes, so here's a general explanation." Then explain it fully from general knowledge, without page numbers.`;

    const sections = chunks.length > 0
        ? chunks.map(chunk => `[Page ${chunk.page}]\n${chunk.text}`).join("\n\n")
        : "(no section matches this question)";

    return {
        sourcePages: [...new Set(chunks.map(chunk => chunk.page))].sort((a, b) => a - b),
        prompt: `Sections from my uploaded notes:

${sections}

My message: ${text}

How to answer:
- If my message is a short follow-up, it is about what we were just discussing. Expand on that.
- Use the sections where they help, and end each sentence that uses one with its page number in square brackets, like this: [p. 12]
- ${missingRule}`
    };
}


// ===============================
// SEND BUTTON
// ===============================

sendButton.addEventListener(
    "click",
    sendMessage
);


// ===============================
// ENTER KEY
// ===============================

promptInput.addEventListener(
    "keydown",
    function (event) {

        if (event.key === "Enter" && !event.isComposing) {

            sendMessage();
        }

    }
);


// ===============================
// CLEAR CHAT
// ===============================

const welcomeMarkup = messages.innerHTML;

clearChatButton.addEventListener(
    "click",
    function () {

        messages.innerHTML = welcomeMarkup;

        conversation = [

            {
                role: "system",

                content: SYSTEM_PROMPT
            }

        ];
    }
);


// Puts a saved chat back on screen and carries on from it
function showSavedChat(savedMessages) {

    const chat = [
        { role: "system", content: SYSTEM_PROMPT },
        ...savedMessages
    ];

    messages.replaceChildren(...savedMessages.map(({ role, content, pages, note }) => {
        const element = document.createElement("div");
        element.className = role === "user" ? "message user" : "message ai";
        if (role === "user") {
            element.textContent = content;
        } else {
            renderAnswer(element, content, pages, note);
        }
        return element;
    }));

    conversation = chat;
    requestAnimationFrame(() => {
        messages.scrollTop = messages.scrollHeight;
    });
    return chat;
}


// ===============================
// PDF UPLOAD & TEXT EXTRACTION
// ===============================

let uploadId = 0;

pdfUpload.addEventListener("change", async () => {

    const file = pdfUpload.files[0];

    // The file picker was cancelled: keep the notes that are loaded
    if (!file) {
        return;
    }

    // Only the newest upload may change the page
    const id = ++uploadId;

    unloadNotes();
    currentQuiz = [];
    quizFailed = false;

    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
        isReadingPdf = false;
        fileName.innerText = "That isn’t a PDF. Please choose a PDF file.";
        refreshReader();
        syncSideTiles();
        return;
    }

    isReadingPdf = true;
    fileName.innerText = `Reading ${file.name}...`;
    refreshReader("Reading your PDF...");
    syncSideTiles();

    try {
        const pdf = await pdfjsLib
            .getDocument({ data: await file.arrayBuffer() })
            .promise;

        const pages = [];

        for (let number = 1; number <= pdf.numPages; number++) {
            const page = await pdf.getPage(number);
            const content = await page.getTextContent();

            pages.push({
                page: number,
                text: content.items
                    .map(item => item.str + (item.hasEOL ? "\n" : " "))
                    .join("")
                    .replace(/ {2,}/g, " ")
            });
        }

        if (id !== uploadId) {
            return;
        }

        loadNotes({ id: null, name: file.name }, pages);

        if (pdfText.trim() !== "") {
            announce("notes");
        }

    } catch (error) {

        console.error("PDF error:", error);

        if (id === uploadId) {
            fileName.innerText = "Could not read this PDF.";
            refreshReader(
                error.name === "PasswordException"
                    ? "This PDF is locked with a password. Unlock it and try again."
                    : "Something went wrong while reading the PDF. Try another file."
            );
        }
        return;

    } finally {
        // Lets the same file be chosen again
        if (id === uploadId) {
            pdfUpload.value = "";
            isReadingPdf = false;
        }
    }

    indexNotes();
});

function unloadNotes() {
    currentNote = null;
    pdfText = "";
    pdfPages = [];
    pdfChunks = [];
    pdfEmbeddings = [];
}

function describeNotes() {
    const pages = `${pdfPages.length} ${pdfPages.length === 1 ? "page" : "pages"}`;
    fileName.innerText =
        `${currentNote.name}, ${pages}${currentNote.id ? ", saved" : ""}`;
}

// Makes a PDF's pages the ones to read, ask about and be quizzed on
function loadNotes(note, pages, embeddings = []) {

    currentNote = note;
    pdfPages = pages;
    pdfText = pages.map(page => page.text).join("\n\n");
    pdfChunks = createPDFChunks(pages);
    pdfEmbeddings = embeddings;

    describeNotes();
    refreshReader(
        "I couldn’t find any text in this PDF. It may be a scan or a set of images."
    );
    syncSideTiles();
}

// Shows a PDF from the student's saved work
function showSavedNotes(note, pages, embeddings) {

    uploadId++;
    isReadingPdf = false;
    loadNotes(note, pages, embeddings);

    // The index can be missing if it failed when the PDF was added
    if (pdfEmbeddings.length !== pdfChunks.length) {
        indexNotes();
    }
}

// Empties the Notes tab, after the loaded PDF is deleted
function clearNotes() {
    uploadId++;
    unloadNotes();
    fileName.innerText = "or drop one here";
    refreshReader();
    syncSideTiles();
}

async function indexNotes() {

    const note = currentNote;

    // The notes are ready to use now. The search index improves chat answers
    // when it arrives; without it, chat searches by keyword.
    try {
        const embeddings = await generatePDFEmbeddings(pdfChunks);

        if (note === currentNote) {
            pdfEmbeddings = embeddings;
            announce("index");
        }
    } catch (error) {
        console.error("Search index unavailable, using keywords:", error);
    }
}


// ===============================
// SUMMARIZE NOTES
// ===============================

summarizeBtn.addEventListener(
    "click",
    async function () {

        if (
            pdfText.trim() === ""
        ) {

            alert(
                "Please upload a PDF first."
            );

            return;
        }


        summarizeBtn.disabled =
            true;

        summarizeBtn.innerText =
            "Summarizing...";


        showSection(chatSection, chatNav);

        const userMessage =
            document.createElement("div");

        userMessage.className =
            "message user";

        userMessage.innerText =
            "Summarize my uploaded notes.";

        messages.appendChild(
            userMessage
        );


        const aiMessage =
            document.createElement("div");

        aiMessage.className =
            "message ai";

        showStatus(aiMessage, "Reading your notes...");
        setBuddyThinking(true);

        messages.appendChild(
            aiMessage
        );


        messages.scrollTop =
            messages.scrollHeight;


        try {

            const summaryMessages = [

                {
                    role: "system",

                    content: `You are an AI study assistant.

Summarize the uploaded study notes clearly and accurately.

Rules:
- Use only the information provided in the notes.
- Organize the summary using headings and bullet points.
- Highlight important concepts.
- Keep the explanation suitable for an engineering student.
- Do not invent information.
- Write maths in plain text or Unicode, never LaTeX.`
                },

                {
                    role: "user",

                    content: `Please summarize these study notes:

${notesForAI()}`
                }

            ];


            let summary =
                await askAI(summaryMessages);

            if (pdfText.length > NOTES_LIMIT) {
                summary += "\n\n*Your PDF is long, so this covers part of each page.*";
            }

            typeMessage(
                aiMessage,
                summary
            );

        }

        catch (error) {

            console.error(
                "SUMMARY ERROR:",
                error
            );

            setBuddyThinking(false);
        showStatus(aiMessage, explainError(error));
        }


        finally {

            summarizeBtn.disabled =
                false;

            summarizeBtn.innerText =
                "Summarize it";
        }

    }
);


// ===============================
// QUIZ STATE
// ===============================

let currentQuiz = [];

let currentQuestion = 0;

let userAnswers = [];
let quizFinished = false;
let quizFailed = false;

// What the quiz on screen practises: { topic, asked }, or null for all the notes
let quizFocus = null;

// The PDF the quiz on screen was written from
let quizNote = null;

// Topics from earlier quizzes, so the same idea keeps the same name
let quizTopics = [];

// Reads the model's questions and drops any that could not be answered.
function parseQuiz(text) {

    const json = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
    let questions;

    try {
        questions = JSON.parse(json);
    } catch (error) {
        try {
            // Stray backslashes, usually from maths
            questions = JSON.parse(json.replace(/\\(?!["\\/bfnrtu])/g, "\\\\"));
        } catch (error) {
            return [];
        }
    }

    return (Array.isArray(questions) ? questions : [])
        .map(item => ({
            question: item?.question,
            options: Array.isArray(item?.options) ? item.options.map(String) : [],
            // 1, "1" and "B" all mean the second option
            answer: /^[A-D]$/i.test(item?.answer)
                ? "ABCD".indexOf(item.answer.toUpperCase())
                : Number(item?.answer ?? NaN),
            explanation: item?.explanation || "",
            // The AI mixes several kinds of hyphen and space, which would split a topic
            topic: typeof item?.topic === "string"
                ? item.topic.replace(/[\u2010-\u2013]/g, "-").replace(/\s+/g, " ").trim().slice(0, 60)
                : ""
        }))
        .filter(item =>
            typeof item.question === "string" &&
            item.options.length >= 2 &&
            item.options[item.answer] !== undefined
        );
}


// ===============================
// GENERATE QUIZ
// ===============================

quizBtn.addEventListener("click", () => generateQuiz());

async function generateQuiz(focus = null) {

        if (quizBtn.disabled) {
            return;
        }

        if (
            pdfText.trim() === ""
        ) {

            alert(
                "Please upload a PDF first."
            );

            return;
        }


        const id = uploadId;
        const note = currentNote;

        quizBtn.disabled =
            true;

        quizBtn.innerText =
            "Writing questions...";


        showSection(quizSection, quizNav);

        currentQuiz = [];
        quizFailed = false;
        quizFocus = focus;
        showQuizCover(
            "Writing your questions...",
            focus ? `Five on ${focus.topic}, coming up.` : "This takes a few seconds."
        );


        try {

            const names = [...new Set([...Object.keys(topicProgress), ...quizTopics])].slice(0, 40);

            // In a long PDF, practice uses the parts about its topic
            const parts = focus && pdfText.length > NOTES_LIMIT
                ? await findSemanticRelevantChunks(focus.topic, 20)
                : [];
            const notes = parts.length > 0
                ? parts.map(part => part.text).join("\n\n")
                : notesForAI();

            const request = focus
                ? `Create a 5-question quiz that practises one topic: ${focus.topic}. Every question must be about it and answerable from the notes.

Ask something new. These were asked before:
${focus.asked.map(question => `- ${question}`).join("\n")}`
                : `Create a 5-question quiz from these study notes.${names.length > 0 ? `

These topics already have a name: ${names.join("; ")}
Use that exact name only when it is the same topic. Give any other topic its own name.` : ""}`;

            const quizMessages = [

                {
                    role: "system",

                    content: `You are an AI quiz generator for engineering students.

Create exactly 5 multiple-choice questions based ONLY on the provided study notes.

Each question must contain:
- One question
- Four options
- One correct answer. The other three must be clearly wrong, so avoid "which is NOT" questions.
- A short explanation
- The topic it tests, named in 1 to 4 words, such as "Binary trees". Questions on the same idea share one name.

Return ONLY valid JSON. Write maths in plain text or Unicode, never LaTeX.

Use exactly this format:

[
    {
        "question": "Question text",
        "options": [
            "Option A",
            "Option B",
            "Option C",
            "Option D"
        ],
        "answer": 0,
        "explanation": "Short explanation",
        "topic": "Topic name"
    }
]

The answer must be the number:
0 = Option A
1 = Option B
2 = Option C
3 = Option D`
                },

                {
                    role: "user",

                    content: `${request}

Study notes:

${notes}`
                }

            ];


            let quiz = parseQuiz(await askAI(quizMessages));

            // The model sometimes breaks the format, so ask once more
            if (quiz.length === 0) {
                quiz = parseQuiz(await askAI(quizMessages));
            }

            if (quiz.length === 0) {
                throw new Error("The questions came back garbled. Please try again.");
            }

            // A new PDF was added while the questions were being written
            if (id !== uploadId) {
                return;
            }

            if (focus) {
                quiz.forEach(question => question.topic = focus.topic);
                focus.asked.push(...quiz.map(question => question.question));
            }

            currentQuiz = quiz;
            quizNote = note;

            currentQuestion =
                0;

            quizFinished = false;

            userAnswers =
                new Array(
                    currentQuiz.length
                ).fill(null);


            showQuestion();

        }

        catch (error) {

            console.error(
                "QUIZ ERROR:",
                error
            );

            currentQuiz = [];
            quizFailed = true;
            showQuizCover(
                error.isDailyLimit ? "That’s it for today" : "That didn’t work",
                error.message,
                "Try again"
            );
        }


        finally {

            quizBtn.disabled =
                false;

            quizBtn.innerText =
                "Quiz me on this";

            syncSideTiles();
        }
}


// ===============================
// QUIZ COVER (start, loading and error)
// ===============================

function showQuizCover(title, text, buttonLabel = "") {

    quizContainer.innerHTML = `
        <div class="block quiz-cover">
            <div>
                <h1>${escapeHTML(title)}</h1>
                <p role="status">${escapeHTML(text)}</p>
                ${buttonLabel
                    ? `<button type="button" id="quizCoverBtn" class="btn btn-solid btn-large">${buttonLabel}</button>`
                    : ""}
            </div>
            <svg class="buddy ${buttonLabel ? "" : "thinking"}" aria-hidden="true"><use href="#buddy"/></svg>
        </div>
    `;

    document.getElementById("quizCoverBtn")?.addEventListener("click", () => {
        if (pdfText.trim() === "") {
            showSection(notesSection, notesNav);
        } else {
            generateQuiz(quizFailed ? quizFocus : null);
        }
    });
}

function showQuizStart() {
    if (pdfText.trim() === "") {
        showQuizCover("Ready to be quizzed?", "Add a PDF and I’ll write five questions from it.", "Add a PDF");
    } else {
        showQuizCover("Ready for five questions?", "I’ve read your notes. Let’s see what stuck.", "Start the quiz");
    }
}


// ===============================
// SHOW QUESTION
// ===============================

function showQuestion() {

    if (
        currentQuiz.length === 0
    ) {

        return;
    }


    const question =
        currentQuiz[currentQuestion];


    quizContainer.innerHTML = `

        <div class="quiz-question">

            <div class="steps" aria-hidden="true">
                ${currentQuiz.map((_, index) =>
                    `<span class="${index <= currentQuestion ? "on" : ""}"></span>`
                ).join("")}
            </div>

            <h3>
                Question
                ${currentQuestion + 1}
                of
                ${currentQuiz.length}
            </h3>

            <p>
                ${escapeHTML(question.question)}
            </p>


            <div class="quiz-options">

                ${question.options.map(
                    (option, index) => `

                    <button
                        type="button"
                        class="quiz-option ${
                            userAnswers[currentQuestion] === index
                                ? "selected"
                                : ""
                        }"
                        aria-pressed="${userAnswers[currentQuestion] === index}"
                        data-option="${index}"
                    >

                        <span class="letter" aria-hidden="true">${"ABCDEFGH"[index]}</span>
                        <span>${escapeHTML(option)}</span>

                    </button>

                `
                ).join("")}

            </div>


            <div class="quiz-controls">

                ${
                    currentQuestion > 0

                        ? `
                            <button
                                type="button"
                                id="previousBtn"
                                class="btn"
                            >
                                Previous
                            </button>
                        `

                        : `
                            <span></span>
                        `
                }


                ${
                    currentQuestion <
                    currentQuiz.length - 1

                        ? `
                            <button
                                type="button"
                                id="nextBtn"
                                ${userAnswers[currentQuestion] === null ? "disabled" : ""}
                                class="btn btn-solid"
                            >
                                Next
                            </button>
                        `

                        : `
                            <button
                                type="button"
                                id="submitQuizBtn"
                                ${userAnswers[currentQuestion] === null ? "disabled" : ""}
                                class="btn btn-solid"
                            >
                                Finish
                            </button>
                        `
                }

            </div>

        </div>

    `;


    // ===============================
    // ANSWER SELECTION
    // ===============================

    const options =
        document.querySelectorAll(
            ".quiz-option"
        );


    options.forEach(
        function (option) {

            option.addEventListener(
                "click",
                function () {

                    const selectedOption =
                        Number(
                            this.dataset.option
                        );


                    userAnswers[
                        currentQuestion
                    ] =
                        selectedOption;


                    options.forEach(
                        function (button) {

                            button.classList.remove(
                                "selected"
                            );
                            button.setAttribute("aria-pressed", button === option);

                        }
                    );


                    this.classList.add(
                        "selected"
                    );

                    (nextBtn || submitBtn).disabled = false;

                }
            );

        }
    );


    // ===============================
    // NEXT BUTTON
    // ===============================

    const nextBtn =
        document.getElementById(
            "nextBtn"
        );


    if (nextBtn) {

        nextBtn.addEventListener(
            "click",
            function () {

                if (
                    userAnswers[
                        currentQuestion
                    ] === null
                ) {

                    alert(
                        "Please select an answer first."
                    );

                    return;
                }


                currentQuestion++;

                showQuestion();

            }
        );
    }


    // ===============================
    // PREVIOUS BUTTON
    // ===============================

    const previousBtn =
        document.getElementById(
            "previousBtn"
        );


    if (previousBtn) {

        previousBtn.addEventListener(
            "click",
            function () {

                currentQuestion--;

                showQuestion();

            }
        );
    }


    // ===============================
    // SUBMIT BUTTON
    // ===============================

    const submitBtn =
        document.getElementById(
            "submitQuizBtn"
        );


    if (submitBtn) {

        submitBtn.addEventListener(
            "click",
            function () {

                if (
                    userAnswers[
                        currentQuestion
                    ] === null
                ) {

                    alert(
                        "Please select an answer first."
                    );

                    return;
                }


                calculateQuizScore();
                announce("quiz");

            }
        );
    }

}


// ===============================
// CALCULATE QUIZ SCORE
// ===============================

function calculateQuizScore() {

    quizFinished = true;

    let score = 0;


    currentQuiz.forEach(
        function (question, index) {

            if (
                userAnswers[index] ===
                question.answer
            ) {

                score++;
            }

        }
    );


    const percentage =
        Math.round(
            (score / currentQuiz.length) * 100
        );


    quizContainer.innerHTML = `

        <div class="quiz-result">

            <div class="block quiz-cover">
                <div>
                    <h1>${score} out of ${currentQuiz.length}</h1>
                    <p>${
                        percentage === 100
                            ? "Full marks. You know this one."
                            : percentage >= 60
                                ? "Good work. Here’s what to go over."
                                : "Worth another read. Here’s what to go over."
                    }</p>
                    <div class="actions">
                        <button type="button" id="retryQuizBtn" class="btn btn-solid">Try again</button>
                        <button type="button" id="newQuizBtn" class="btn">New questions</button>
                    </div>
                </div>
                <svg class="buddy" aria-hidden="true"><use href="#buddy"/></svg>
            </div>

            <ol class="review card">
                ${currentQuiz.map((question, index) => {
                    const isRight = userAnswers[index] === question.answer;
                    return `
                        <li>
                            <p class="verdict ${isRight ? "right" : "wrong"}">${isRight ? "Correct" : "Not quite"}</p>
                            <h2>${escapeHTML(question.question)}</h2>
                            ${isRight ? "" : `<p>You chose: ${escapeHTML(question.options[userAnswers[index]])}</p>`}
                            <p><strong>Answer: ${escapeHTML(question.options[question.answer])}</strong></p>
                            <p>${escapeHTML(question.explanation)}</p>
                        </li>
                    `;
                }).join("")}
            </ol>

        </div>

    `;


    document.getElementById("newQuizBtn")
        .addEventListener("click", () => generateQuiz(quizFocus));


    // ===============================
    // RETRY
    // ===============================

    const retryBtn =
        document.getElementById(
            "retryQuizBtn"
        );


    retryBtn.addEventListener(
        "click",
        function () {

            currentQuestion = 0;
            quizFinished = false;

            userAnswers =
                new Array(
                    currentQuiz.length
                ).fill(null);

            showQuestion();

        }
    );

}


// Shows a finished quiz from the student's saved work
function showSavedQuiz(questions, answers, note = null) {
    currentQuiz = questions;
    quizFocus = null;
    quizNote = note;
    userAnswers = answers;
    currentQuestion = 0;
    quizFailed = false;
    calculateQuizScore();
    syncSideTiles();
}


// ===============================
// STUDY PLANNER
// ===============================

function showPlan(plan) {
    plannerResult.innerHTML =
        `<div class="plan-output card">${renderMarkdown(plan)}</div>`;
}

function showPlannerMessage(text) {
    plannerResult.innerHTML =
        `<p class="card" role="status">${escapeHTML(text)}</p>`;
    plannerResult.scrollIntoView({ block: "nearest" });
}

async function generateStudyPlan() {

    const subject =
        subjectInput.value.trim();

    const examDate =
        examDateInput.value;

    const topics =
        topicsInput.value.trim();

    const studyHours =
        studyHoursInput.value;

    const priority =
        priorityInput.value;


    if (
        !subject ||
        !examDate ||
        !topics ||
        !studyHours
    ) {

        showPlannerMessage("Fill in the course, exam date, topics and hours first.");

        return;
    }

    // Local date, as YYYY-MM-DD
    const now = new Date();
    const today = new Date(now - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);

    const daysLeft =
        Math.round((new Date(examDate) - new Date(today)) / 86400000);

    if (daysLeft < 0) {
        showPlannerMessage("That exam date has passed. Choose a later one.");
        return;
    }

    if (!(studyHours > 0 && studyHours <= 24)) {
        showPlannerMessage("Hours per day should be between 1 and 24.");
        return;
    }


    generatePlanBtn.disabled =
        true;

    generatePlanBtn.textContent =
        "Making your plan...";


    plannerResult.innerHTML = `
        <div class="loading card">
            Creating your personalized study plan...
        </div>
    `;


    const plannerPrompt = `
Create a personalized study plan for an engineering student.

Subject: ${subject}
Today: ${today}
Exam Date: ${examDate} (${daysLeft} days from today)
Topics: ${topics}
Study hours available per day: ${studyHours}
Priority: ${priority}

Create a realistic day-by-day study plan from today until the exam date.

Requirements:
- Divide the topics across the available days.
- Respect the student's available study hours per day.
- Give extra revision time before the exam.
- Include practice/revision sessions.
- Keep the workload realistic.
- Use one short heading per day or week, with bullet points under it. No tables.
- Do not invent topics that were not provided.
- Start today and use real dates. Never plan study after the exam date.
- ${daysLeft > 21 ? "The exam is far away, so plan week by week instead of day by day." : "Plan every day."}

Priority rules:
- If priority is "high", give more revision and exam-practice time.
- If priority is "weak", allocate more time to difficult/weak topics.
- If priority is "balanced", distribute study time evenly.
`;


    try {

        const plan = await askAI([
            {
                role: "system",
                content: "You are an expert academic study planner. Create realistic and structured study schedules for engineering students."
            },
            {
                role: "user",
                content: plannerPrompt
            }
        ]);

        showPlan(plan);
        localStorage.setItem("studymate_plan", plan);

        createProgressTracker();
        announce("plan");

    }

    catch (error) {

        console.error(
            "Planner Error:",
            error
        );


        showPlannerMessage(explainError(error));
    }


    finally {

        generatePlanBtn.disabled =
            false;

        generatePlanBtn.textContent =
            "Make my plan";
    }

}


generatePlanBtn.addEventListener(
    "click",
    generateStudyPlan
);


// ===============================
// STUDY PROGRESS TRACKING
// ===============================

let topicProgress = {};

try {
    topicProgress = JSON.parse(localStorage.getItem("studyProgress")) || {};
} catch (error) {
    localStorage.removeItem("studyProgress");
}


// ===============================
// CREATE PROGRESS TRACKER
// ===============================

function createProgressTracker() {

    const topics = [...new Set(
        topicsInput.value.split(",").map(topic => topic.trim()).filter(Boolean)
    )];

    if (topics.length === 0) {
        return;
    }

    // Keep progress for topics in this plan and drop topics from older plans
    topicProgress = Object.fromEntries(
        topics.map(topic => [topic, topicProgress[topic] ?? 0])
    );
    localStorage.setItem("studyProgress", JSON.stringify(topicProgress));


    if (!progressSection) {
        return;
    }


    progressSection.style.display =
        "block";


    progressContainer.innerHTML =
        "";


    topics.forEach(
        (topic, index) => {

            const progressItem =
                document.createElement(
                    "div"
                );


            progressItem.className =
                "progress-item";


            progressItem.innerHTML = `

                <div class="progress-topic">

                    <span>
                        ${escapeHTML(topic)}
                    </span>

                    <select
                        class="progress-select"
                        data-topic="${index}"
                        aria-label="Progress: ${escapeHTML(topic)}"
                    >

                        <option value="0">
                            Not Started
                        </option>

                        <option value="50">
                            In Progress
                        </option>

                        <option value="100">
                            Completed
                        </option>

                    </select>

                </div>

            `;


            progressContainer.appendChild(
                progressItem
            );


            const select =
                progressItem.querySelector(
                    ".progress-select"
                );


            select.value =
                topicProgress[topic];


            select.addEventListener(
                "change",
                function () {

                    topicProgress[topic] =
                        Number(
                            this.value
                        );


                    localStorage.setItem(
                        "studyProgress",
                        JSON.stringify(
                            topicProgress
                        )
                    );


                    updateProgress();
                    announce("progress");

                }
            );


        }
    );


    updateProgress();

}


// ===============================
// UPDATE OVERALL PROGRESS
// ===============================

function updateProgress() {

    const values =
        Object.values(
            topicProgress
        );


    if (values.length === 0) {
        return;
    }


    const total =
        values.reduce(
            (sum, value) =>
                sum + value,
            0
        );


    const average =
        Math.round(
            total / values.length
        );


    const progressPercentage =
        document.getElementById(
            "progressPercentage"
        );


    const overallProgressBar =
        document.getElementById(
            "overallProgressBar"
        );


    if (progressPercentage) {

        progressPercentage.textContent =
            `${average}%`;
    }


    if (overallProgressBar) {

        overallProgressBar.style.width =
            `${average}%`;
    }

}


// ===============================
// MODULE NAVIGATION
// ===============================

const chatNav = document.getElementById("chatNav");
const notesNav = document.getElementById("notesNav");
const quizNav = document.getElementById("quizNav");
const plannerNav = document.getElementById("plannerNav");
const progressNav = document.getElementById("progressNav");

const chatSection = document.getElementById("chatSection");
const notesSection = document.getElementById("notesSection");
const quizSection = document.getElementById("quizSection");
const plannerSection = document.getElementById("plannerSection");
const progressPage = document.getElementById("progressPage");

function showSection(section, activeButton) {
    syncSideTiles();

    [chatSection, notesSection, quizSection, plannerSection, progressPage].forEach(item => {
        item.hidden = item !== section;
    });

    [chatNav, notesNav, quizNav, plannerNav, progressNav].forEach(button => {
        const isActive = button === activeButton;
        button.classList.toggle("active", isActive);
        if (isActive) {
            button.setAttribute("aria-current", "page");
        } else {
            button.removeAttribute("aria-current");
        }
    });
}

// Chat
chatNav.addEventListener("click", () => {
    showSection(chatSection, chatNav);
});

// Notes
notesNav.addEventListener("click", () => {
    showSection(notesSection, notesNav);
});

// Quiz
quizNav.addEventListener("click", () => {
    showSection(quizSection, quizNav);
});

// Planner
plannerNav.addEventListener("click", () => {
    showSection(plannerSection, plannerNav);
});

// Show Chat by default, once everything below is set up
queueMicrotask(() => {
    refreshReader();
    showSection(chatSection, chatNav);
});

// ===============================
// THEME SWITCHER
// ===============================
const themeToggles = document.querySelectorAll("[data-theme-toggle]");

function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    themeToggles.forEach(button => {
        button.textContent = theme === "dark" ? "Light mode" : "Dark mode";
    });
}

applyTheme(document.documentElement.getAttribute("data-theme") || "light");

themeToggles.forEach(button => {
    button.addEventListener("click", () => {
        const next =
            document.documentElement.getAttribute("data-theme") === "dark"
                ? "light"
                : "dark";
        applyTheme(next);
        try {
            localStorage.setItem("studymate_theme_mode", next);
        } catch (e) {}
    });
});

// ===============================
// LANDING PAGE / WORKSPACE
// ===============================
const landingPage = document.getElementById("landingPage");
const workspace = document.getElementById("workspace");

function setWorkspaceOpen(isOpen) {
    landingPage.hidden = isOpen;
    workspace.hidden = !isOpen;
    window.scrollTo(0, 0);
}

document.getElementById("openWorkspaceBtn").addEventListener("click", () => {
    setWorkspaceOpen(true);
    promptInput.focus();
});

document.getElementById("landingUploadBtn").addEventListener("click", () => {
    setWorkspaceOpen(true);
    showSection(notesSection, notesNav);
    pdfUpload.focus();
});

document.getElementById("openLandingBtn").addEventListener("click", () => {
    setWorkspaceOpen(false);
});

// ===============================
// SIDE TILES (quiz status, exam countdown, topics)
// ===============================
const sideQuizBtn = document.getElementById("sideQuizBtn");

function syncSideTiles() {

    // An unfinished or finished quiz stays on screen; otherwise show the start.
    if (currentQuiz.length === 0 && !quizBtn.disabled && !quizFailed) {
        showQuizStart();
    }

    // Quiz
    const quizText = document.getElementById("sideQuizText");

    if (currentQuiz.length === 0) {
        quizText.textContent = pdfText.trim() === ""
            ? "Add a PDF and I’ll write you five questions."
            : "I’ve read your notes. Ready for five questions?";
        sideQuizBtn.textContent = pdfText.trim() === "" ? "Add a PDF" : "Quiz me";
    } else if (quizFinished) {
        const score = currentQuiz.filter(
            (question, index) => userAnswers[index] === question.answer
        ).length;
        quizText.textContent = `Last quiz: ${score} out of ${currentQuiz.length}.`;
        sideQuizBtn.textContent = "See results";
    } else {
        quizText.textContent = currentQuiz[currentQuestion].question;
        sideQuizBtn.textContent = `Answer question ${currentQuestion + 1} of ${currentQuiz.length}`;
    }

    // Plan. Noon keeps the date from shifting a day in any time zone.
    const title = document.getElementById("sidePlanTitle");
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const days = examDateInput.value
        ? Math.round((new Date(`${examDateInput.value}T12:00`) - today) / 86400000)
        : null;

    if (days === null) {
        title.textContent = "When’s the exam?";
    } else if (days > 1) {
        title.textContent = `${days} days to go`;
    } else if (days === 1) {
        title.textContent = "Exam tomorrow";
    } else if (days === 0) {
        title.textContent = "Exam today. Good luck!";
    } else {
        title.textContent = "Exam done. What’s next?";
    }

    const statuses = { 0: "To do", 50: "Started", 100: "Done" };
    const topics = Object.entries(topicProgress)
        .sort(([, a], [, b]) => (a === 100) - (b === 100) || b - a)
        .slice(0, 3);

    document.getElementById("sidePlanTopics").replaceChildren(
        ...topics.map(([topic, value]) => {
            const row = document.createElement("li");
            row.className = value === 50 ? "row on" : "row";
            const name = document.createElement("span");
            name.textContent = topic;
            const status = document.createElement("span");
            status.textContent = statuses[value] || "To do";
            row.append(name, status);
            return row;
        })
    );

    document.getElementById("sidePlanText").hidden = topics.length > 0;

    document.getElementById("sidePlanBtn").textContent =
        topics.length > 0 ? "Open my plan" : "Make a plan";
}

sideQuizBtn.addEventListener("click", () => {
    if (currentQuiz.length > 0) {
        showSection(quizSection, quizNav);
    } else if (pdfText.trim() === "") {
        showSection(notesSection, notesNav);
    } else {
        quizBtn.click();
    }
});

document.getElementById("sidePlanBtn").addEventListener("click", () => {
    showSection(plannerSection, plannerNav);
});

[[subjectInput, "studymate_course"], [examDateInput, "studymate_exam"],
 [topicsInput, "studymate_topics"], [studyHoursInput, "studymate_hours"]].forEach(([input, key]) => {
    input.value = localStorage.getItem(key) || "";
    input.addEventListener("input", () => {
        localStorage.setItem(key, input.value);
        syncSideTiles();
    });
});

// Shows a plan from the student's saved work, and fills in its form
function showSavedPlan(plan) {
    [[subjectInput, "studymate_course", plan.course],
     [examDateInput, "studymate_exam", plan.exam_date],
     [topicsInput, "studymate_topics", plan.topics.join(", ")],
     [studyHoursInput, "studymate_hours", plan.hours_per_day]].forEach(([input, key, value]) => {
        input.value = value;
        localStorage.setItem(key, value);
    });

    localStorage.setItem("studymate_plan", plan.content);
    topicProgress = plan.progress;
    showPlan(plan.content);
    createProgressTracker();
    syncSideTiles();
}

function clearSavedPlan() {
    ["studymate_plan", "studymate_plan_id", "studyProgress"].forEach(key =>
        localStorage.removeItem(key));
    topicProgress = {};
    progressSection.style.display = "none";
    showPlannerMessage("Your timetable will appear here.");
    syncSideTiles();
}

// Bring back the last plan after a reload
const savedPlan = localStorage.getItem("studymate_plan");

if (savedPlan) {
    showPlan(savedPlan);
    createProgressTracker();
}

syncSideTiles();

// ===============================
// STARTER PROMPTS (also after the chat is cleared)
// ===============================
messages.addEventListener("click", event => {
    const starter = event.target.closest(".quick-chip");

    if (starter) {
        promptInput.value = starter.dataset.prompt;
        promptInput.focus();
    } else if (event.target.closest('[data-open="notes"]')) {
        showSection(notesSection, notesNav);
    }
});

// ===============================
// DRAG & DROP PDF UPLOAD
// ===============================
const uploadDropzone = document.getElementById("uploadDropzone");
if (uploadDropzone && pdfUpload) {
    ['dragenter', 'dragover'].forEach(eventName => {
        uploadDropzone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            uploadDropzone.classList.add('drag-active');
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        uploadDropzone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            uploadDropzone.classList.remove('drag-active');
        }, false);
    });

    uploadDropzone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            pdfUpload.files = files;
            const event = new Event('change', { bubbles: true });
            pdfUpload.dispatchEvent(event);
        }
    });
}
