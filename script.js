// ===============================
// ASSISTANT INSTRUCTIONS
// ===============================

const SYSTEM_PROMPT = `You are StudyMate, a friendly AI study buddy for engineering students.

When study notes are provided, answer questions using those notes.

If the answer cannot be found in the provided notes, clearly say that the information is not available in the uploaded notes.

Start with the direct answer in one or two plain sentences, then explain why. Keep paragraphs short. Show the working step by step for problems. Use headings only for long answers.`;


// ===============================
// CHAT MEMORY
// ===============================

let conversation = [
    {
        role: "system",
        content: SYSTEM_PROMPT
    }
];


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
// GENERATE EMBEDDING
// ===============================

async function generateEmbedding(text) {

    try {

        const response = await fetch(
    "/api/embeddings",
    {
        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify({
            model: "openai/text-embedding-3-small",
            input: text,
            encoding_format: "float"
        })
    }
);

        const data = await response.json();

        console.log("EMBEDDING RESPONSE:", data);

        if (!response.ok) {

            throw new Error(
                data.error?.message ||
                "Failed to generate embedding"
            );
        }

        if (
            !data.data ||
            !data.data[0] ||
            !data.data[0].embedding
        ) {

            throw new Error(
                "No embedding received from API"
            );
        }

        return data.data[0].embedding;

    } catch (error) {

        console.error("Embedding Error:", error);

        throw error;
    }
}


// ===============================
// GENERATE PDF CHUNK EMBEDDINGS
// ===============================

async function generatePDFEmbeddings() {

    pdfEmbeddings = [];

    if (
        !Array.isArray(pdfChunks) ||
        pdfChunks.length === 0
    ) {

        console.log(
            "No PDF chunks available for embeddings."
        );

        return;
    }

    console.log(
        "========== GENERATING PDF EMBEDDINGS =========="
    );

    for (
        let i = 0;
        i < pdfChunks.length;
        i++
    ) {

        console.log(
            `Generating embedding ${i + 1} of ${pdfChunks.length}...`
        );

       const embedding =
    await generateEmbedding(
        pdfChunks[i].text
    );

        pdfEmbeddings.push(embedding);
    }

    console.log(
        "PDF embeddings generated:",
        pdfEmbeddings.length
    );

    console.log(
        "First embedding length:",
        pdfEmbeddings[0]?.length
    );

    console.log(
        "==============================================="
    );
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
async function findSemanticRelevantChunks(query, maxChunks = 3) {

    if (!query || typeof query !== "string") {
        return [];
    }

    if (!Array.isArray(pdfChunks) || pdfChunks.length === 0) {
        return [];
    }

    if (!Array.isArray(pdfEmbeddings) || pdfEmbeddings.length === 0) {
        return [];
    }

    console.log("Generating embedding for user question...");

    const queryEmbedding =
        await generateEmbedding(query);

    // ===============================
    // STOP WORDS
    // ===============================

    const stopWords = new Set([
        "what",
        "is",
        "the",
        "a",
        "an",
        "of",
        "and",
        "to",
        "in",
        "for",
        "on",
        "with",
        "how",
        "why",
        "when",
        "where",
        "who",
        "which",
        "are",
        "was",
        "were",
        "be",
        "this",
        "that"
    ]);

    // ===============================
    // QUERY WORDS
    // ===============================

    const queryWords = query
        .toLowerCase()
        .split(/\W+/)
        .filter(word =>
            word.length > 2 &&
            !stopWords.has(word)
        );

    console.log("QUERY WORDS:", queryWords);

    // ===============================
    // SCORE EVERY PDF CHUNK
    // ===============================

    const scoredChunks = pdfChunks.map(
        (chunk, index) => {

            // -----------------------------
            // 1. Semantic similarity
            // -----------------------------

            const similarity =
                cosineSimilarity(
                    queryEmbedding,
                    pdfEmbeddings[index]
                );

            // -----------------------------
            // 2. Keyword matching
            // -----------------------------

            const chunkWords = chunk.text
    .toLowerCase()
    .split(/\W+/)
    .filter(word => word.length > 2);

            let keywordMatches = 0;

            queryWords.forEach(word => {

                if (chunkWords.includes(word)) {
                    keywordMatches++;
                }

            });

            const keywordScore =
                queryWords.length > 0
                    ? keywordMatches / queryWords.length
                    : 0;

            // -----------------------------
            // 3. Hybrid score
            // -----------------------------

            const hybridScore =
                (similarity * 0.8) +
                (keywordScore * 0.2);

            return {
    index: index,
    text: chunk.text,
    page: chunk.page,
    similarity: similarity,
    keywordScore: keywordScore,
    hybridScore: hybridScore
};

        }
    );

    // ===============================
    // SORT BY HYBRID SCORE
    // ===============================

    scoredChunks.sort(
        (a, b) =>
            b.hybridScore - a.hybridScore
    );

    // ===============================
    // DISPLAY RESULTS
    // ===============================

    console.log(
        "========== HYBRID SEARCH RESULTS =========="
    );

    scoredChunks.forEach(chunk => {

        console.log(
            `Chunk ${chunk.index} | ` +
            `Semantic: ${(chunk.similarity * 100).toFixed(1)}% | ` +
            `Keyword: ${(chunk.keywordScore * 100).toFixed(1)}% | ` +
            `Hybrid: ${(chunk.hybridScore * 100).toFixed(1)}%`
        );

    });

    // ===============================
    // SIMILARITY THRESHOLD
    // ===============================

    const similarityThreshold = 0.40;

    const relevantChunks =
        scoredChunks
            .filter(
                chunk =>
                    chunk.similarity >=
                    similarityThreshold
            )
            .slice(0, maxChunks);

    console.log(
        "Chunks passing threshold:",
        relevantChunks
    );

    return relevantChunks;
}

// ===============================
// FIND RELEVANT PDF CHUNKS
// ===============================

function findRelevantChunks(
    query,
    chunks,
    maxChunks = 2
) {

    if (typeof query !== "string") {

        console.error(
            "RAG Error: query must be a string:",
            query
        );

        return [];
    }

    if (
        !Array.isArray(chunks) ||
        chunks.length === 0
    ) {

        return [];
    }

    // Convert question into important words
    const stopWords = new Set([
    "what",
    "is",
    "the",
    "a",
    "an",
    "of",
    "and",
    "to",
    "in",
    "for",
    "on",
    "with",
    "how",
    "why",
    "when",
    "where",
    "who",
    "which",
    "are",
    "was",
    "were",
    "be",
    "this",
    "that"
]);

const queryWords = query
    .toLowerCase()
    .split(/\W+/)
    .filter(word =>
        word.length > 2 &&
        !stopWords.has(word)
    );
    console.log("QUERY WORDS:", queryWords);

    if (queryWords.length === 0) {
        return [];
    }

    const scoredChunks = chunks.map(
        (chunk, index) => {

            const chunkWords = chunk
                .toLowerCase()
                .split(/\W+/)
                .filter(word => word.length > 2);

            let score = 0;

            queryWords.forEach(word => {

                if (chunkWords.includes(word)) {
                    score++;
                }

            });

            // Calculate similarity
            const similarity =
                score / queryWords.length;

            return {
                index: index,
                text: chunk,
                score: score,
                similarity: similarity
            };
        }
    );

    // Highest similarity first
    scoredChunks.sort(
        (a, b) =>
            b.similarity - a.similarity
    );

    // Return useful chunks
    return scoredChunks
        .filter(chunk => chunk.score > 0)
        .slice(0, maxChunks);
}


// ===============================
// ANSWER LAYOUT
// ===============================

function escapeHTML(value) {
    const holder = document.createElement("span");
    holder.textContent = value ?? "";
    return holder.innerHTML;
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


// Shows an answer with the pages it cites as buttons underneath. Only pages
// that were really retrieved are shown. If the model cited none of them, all
// retrieved pages are listed.
function renderAnswer(element, text, sourcePages = []) {

    const cited = new Set();

    // "[p. 4]", "[p. 4, 7]" and "[Page 4]" all count as citations
    const citation = /\s*\[(?:pp?\.?|pages?)\s*(\d+(?:\s*(?:,|and|&)\s*(?:pp?\.?\s*)?\d+)*)\]/gi;

    const clean = text.replace(citation, (match, numbers) => {
        numbers.match(/\d+/g).forEach(number => cited.add(Number(number)));
        return "";
    });

    if (typeof marked !== "undefined") {
        element.innerHTML = marked.parse(clean);
    } else {
        const paragraph = document.createElement("p");
        paragraph.style.whiteSpace = "pre-wrap";
        paragraph.textContent = clean;
        element.replaceChildren(paragraph);
    }

    const citedPages = sourcePages.filter(page => cited.has(page));
    const pages = citedPages.length > 0 ? citedPages : sourcePages;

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
        button.addEventListener("click", () => openSourcePage(page));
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

function typeMessage(element, text, sourcePages = []) {

    setBuddyThinking(false);

    const finish = () => renderAnswer(element, text, sourcePages);

    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        finish();
        return;
    }

    // Written out in about a second, whatever the length
    const charsPerTick = Math.max(3, Math.ceil(text.length / 35));
    let length = 0;

    const interval = setInterval(() => {

        length += charsPerTick;

        // Keep following the answer only while the reader is at the bottom
        const following =
            messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80;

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
async function sendMessage() {

    const text =
        promptInput.value.trim();

    if (text === "") {
        return;
    }


    // ===============================
    // SHOW USER MESSAGE
    // ===============================

    const userMessage =
        document.createElement("div");

    userMessage.className =
        "message user";

    userMessage.innerText =
        text;

    messages.appendChild(
        userMessage
    );


    // Clear input
    promptInput.value = "";


    // ===============================
    // ADD USER MESSAGE TO MEMORY
    // ===============================

    conversation.push({
        role: "user",
        content: text
    });


    // ===============================
    // SHOW THINKING MESSAGE
    // ===============================

    const aiMessage =
        document.createElement("div");

    aiMessage.className =
        "message ai";

    showStatus(aiMessage, "Let me think...");
    setBuddyThinking(true);

    messages.appendChild(
        aiMessage
    );

    messages.scrollTop =
        messages.scrollHeight;


    // ===============================
    // PREPARE MESSAGES FOR AI
    // ===============================

    let messagesToSend =
        [...conversation];


   // ===============================
// RAG PDF RETRIEVAL
// ===============================
let sourcePages = [];

const casualMessage =
    /^(hi|hello|hey|thanks|thank you|thx|good job|okay|ok|great|nice|bye|goodbye)[!. ]*$/i
        .test(text);

if (pdfChunks.length > 0 && !casualMessage) {

    const relevantChunks =
        await findSemanticRelevantChunks(
            text,
            3
        );
        sourcePages = [
    ...new Set(
        relevantChunks.map(chunk => chunk.page)
    )
].sort((a, b) => a - b);

        console.log(
            "========== RAG =========="
        );

        console.log(
            "User question:",
            text
        );

        console.log(
            "Total PDF chunks:",
            pdfChunks.length
        );


        relevantChunks.forEach(
            chunk => {

                console.log(
    `Chunk ${chunk.index} | Page ${chunk.page} | Similarity: ${(chunk.similarity * 100).toFixed(1)}%`
);

            }
        );


        console.log(
            "Retrieved chunks:",
            relevantChunks
        );
        console.log("========== RETRIEVED TEXT ==========");

relevantChunks.forEach((chunk, index) => {
    console.log(
    `--- Retrieved Chunk ${index + 1} | Page ${chunk.page} ---`
);

console.log(chunk.text);
});

console.log("====================================");

        console.log(
            "========================="
        );


        if (
            relevantChunks.length > 0
        ) {

            const retrievedText =
    relevantChunks
        .map(chunk => `[Page ${chunk.page}]\n${chunk.text.slice(0, 1500)}`)
        .join("\n\n");


            messagesToSend.splice(
                1,
                0,
                {
                    role: "system",

                    content: `
Use the following relevant sections from the uploaded study notes
to answer the student's question.

IMPORTANT:
- Answer using the provided notes.
- Do not invent information.
- If the answer cannot be found in these retrieved sections,
  clearly say that the information is not available in the uploaded notes.
- Each section below starts with its page number. Cite the page you used at the
  end of the sentence that relies on it, like this: [p. 12]

Retrieved study notes:

${retrievedText}
`
                }
            );

        } else {

            messagesToSend.splice(
                1,
                0,
                {
                    role: "system",

                    content: `
The uploaded study notes do not contain information relevant
to the student's question.

Clearly tell the student that the answer is not available
in the uploaded notes.
`
                }
            );
        }
    }


    // ===============================
    // CALL AI
    // ===============================

    try {

        const response =
    await fetch(
        "/api/chat",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({

                model:
                    "openai/gpt-oss-20b",

                messages:
                    messagesToSend

            })
        }
    );


        const data =
            await response.json();

        console.log(
            "API RESPONSE:",
            data
        );


        // Check API error
        if (!response.ok) {

            throw new Error(
                data.error?.message ||
                "API request failed"
            );
        }


        // Check AI response
        if (
            !data.choices ||
            data.choices.length === 0
        ) {

            throw new Error(
                "No AI response received"
            );
        }


        // ===============================
        // GET AI RESPONSE
        // ===============================

        const aiResponse =
            data.choices[0]
                .message
                .content;


        // ===============================
        // DISPLAY AI RESPONSE
        // ===============================

        typeMessage(aiMessage, aiResponse, sourcePages);


        // Save AI response
        conversation.push({
            role: "assistant",
            content: aiResponse
        });

    }

    catch (error) {

        console.error(
            "ERROR:",
            error
        );

        setBuddyThinking(false);
        showStatus(aiMessage, "Something went wrong: " + error.message);
    }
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

        if (event.key === "Enter") {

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


// ===============================
// PDF UPLOAD & TEXT EXTRACTION
// ===============================

pdfUpload.addEventListener(
    "change",
    async function () {

        const file =
            pdfUpload.files[0];


        // No file selected
        if (!file) {

            fileName.innerText =
                "or drop one here";

            pdfText = "";
            pdfPages = [];
            pdfChunks = [];
            pdfEmbeddings = [];
            refreshReader();

            return;
        }


        // Check file type
        if (
            file.type !== "application/pdf"
        ) {

            fileName.innerText =
                "That isn’t a PDF. Please choose a PDF file.";

            pdfText = "";
            pdfPages = [];
            pdfChunks = [];
            pdfEmbeddings = [];
            refreshReader();

            return;
        }


        // ===============================
        // SHOW LOADING
        // ===============================

        fileName.innerText =
            "Reading " +
            file.name +
            "...";

        pdfText = "";
        refreshReader("Reading your PDF...");


        try {

            // ===============================
            // READ FILE
            // ===============================

            const arrayBuffer =
                await file.arrayBuffer();


            // ===============================
            // OPEN PDF
            // ===============================

            const pdf =
                await pdfjsLib
                    .getDocument({
                        data: arrayBuffer
                    })
                    .promise;


           let extractedText = "";
let extractedPages = [];


            // ===============================
            // READ EVERY PAGE
            // ===============================

            for (
    let pageNumber = 1;
    pageNumber <= pdf.numPages;
    pageNumber++
) {

    const page =
        await pdf.getPage(pageNumber);

    const textContent =
        await page.getTextContent();

    const pageText =
        textContent.items
            .map(item => item.str)
            .join(" ");

    extractedPages.push({
        page: pageNumber,
        text: pageText
    });

    extractedText +=
        pageText + "\n\n";
}


            // ===============================
            // STORE PDF TEXT
            // ===============================

            pdfText =
                extractedText;


            // ===============================
            // CREATE PDF CHUNKS
            // ===============================

            pdfPages = extractedPages;

pdfChunks =
    createPDFChunks(
        pdfPages
    );


            console.log(
                "PDF chunks created:",
                pdfChunks.length
            );


            // ===============================
            // GENERATE EMBEDDINGS
            // ===============================

            await generatePDFEmbeddings();


            // ===============================
            // UPDATE FILE NAME
            // ===============================

            fileName.innerText =
                `${file.name}, ${pdf.numPages} pages`;


            // ===============================
            // SHOW PDF PREVIEW
            // ===============================

            refreshReader(
                "I couldn’t find any text in this PDF. It may be a scan or a set of images."
            );


            // ===============================
            // CONSOLE
            // ===============================

            console.log(
                "========== PDF TEXT =========="
            );

            console.log(pdfText);

            console.log(
                "========== END PDF TEXT =========="
            );


        }

        catch (error) {

            console.error(
                "PDF ERROR:",
                error
            );

            pdfText = "";
            pdfPages = [];
            pdfChunks = [];
            pdfEmbeddings = [];

            fileName.innerText =
                "Could not read this PDF.";

            refreshReader("Something went wrong while reading the PDF. Try another file.");

        }

    }
);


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
- Do not invent information.`
                },

                {
                    role: "user",

                    content: `Please summarize these study notes:

${pdfText}`
                }

            ];


            const response =
    await fetch(
        "/api/chat",
        {
            method: "POST",

            headers: {
                "Content-Type":
                    "application/json"
            },

            body: JSON.stringify({
                model:
                    "openai/gpt-oss-20b",

                messages:
                    summaryMessages
            })
        }
    );


            const data =
                await response.json();


            console.log(
                "SUMMARY RESPONSE:",
                data
            );


            if (!response.ok) {

                throw new Error(
                    data.error?.message ||
                    "Summary request failed"
                );
            }


            if (
                !data.choices ||
                data.choices.length === 0
            ) {

                throw new Error(
                    "No summary received"
                );
            }


            const summary =
                data.choices[0]
                    .message
                    .content;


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
        showStatus(aiMessage, "Something went wrong: " + error.message);
        }


        finally {

            summarizeBtn.disabled =
                false;

            summarizeBtn.innerText =
                "Summarize notes";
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


// ===============================
// GENERATE QUIZ
// ===============================

quizBtn.addEventListener(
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


        quizBtn.disabled =
            true;

        quizBtn.innerText =
            "Writing questions...";


        showSection(quizSection, quizNav);

        showQuizCover("Writing your questions...", "This takes a few seconds.");


        try {

            const quizMessages = [

                {
                    role: "system",

                    content: `You are an AI quiz generator for engineering students.

Create exactly 5 multiple-choice questions based ONLY on the provided study notes.

Each question must contain:
- One question
- Four options
- One correct answer
- A short explanation

Return ONLY valid JSON.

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
        "explanation": "Short explanation"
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

                    content: `Create a 5-question quiz from these study notes:

${pdfText}`
                }

            ];


            const response =
    await fetch(
        "/api/chat",
        {
            method: "POST",

            headers: {
                "Content-Type":
                    "application/json"
            },

            body: JSON.stringify({
                model:
                    "openai/gpt-oss-20b",

                messages:
                    quizMessages
            })
        }
    );


            const data =
                await response.json();


            console.log(
                "QUIZ RESPONSE:",
                data
            );


            if (!response.ok) {

                throw new Error(
                    data.error?.message ||
                    "Quiz generation failed"
                );
            }


            if (
                !data.choices ||
                data.choices.length === 0
            ) {

                throw new Error(
                    "No quiz received"
                );
            }


            let quizText =
                data.choices[0]
                    .message
                    .content;


            quizText =
                quizText
                    .replace(
                        /```json/g,
                        ""
                    )
                    .replace(
                        /```/g,
                        ""
                    )
                    .trim();


            const quiz =
                JSON.parse(
                    quizText
                );


            console.log(
                "QUIZ:",
                quiz
            );


            currentQuiz =
                quiz;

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
            showQuizCover("That didn’t work", error.message, "Try again");
        }


        finally {

            quizBtn.disabled =
                false;

            quizBtn.innerText =
                "Quiz me on this";
        }

    }
);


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
            quizBtn.click();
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
        .addEventListener("click", () => quizBtn.click());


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


// ===============================
// STUDY PLANNER
// ===============================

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

        alert(
            "Please fill in all planner fields."
        );

        return;
    }


    generatePlanBtn.disabled =
        true;

    generatePlanBtn.textContent =
        "Making your plan...";


    plannerResult.innerHTML = `
        <div class="loading">
            Creating your personalized study plan...
        </div>
    `;


    const plannerPrompt = `
Create a personalized study plan for an engineering student.

Subject: ${subject}
Exam Date: ${examDate}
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
- Use clear headings and bullet points.
- Do not invent topics that were not provided.

Priority rules:
- If priority is "high", give more revision and exam-practice time.
- If priority is "weak", allocate more time to difficult/weak topics.
- If priority is "balanced", distribute study time evenly.
`;


    try {

        const response =
    await fetch(
        "/api/chat",
        {
            method: "POST",

            headers: {
                "Content-Type":
                    "application/json"
            },

                    body: JSON.stringify({

                        model:
                            "openai/gpt-oss-20b",

                        messages: [

                            {
                                role: "system",

                                content:
                                    "You are an expert academic study planner. Create realistic and structured study schedules for engineering students."
                            },

                            {
                                role: "user",

                                content:
                                    plannerPrompt
                            }

                        ]

                    })
                }
            );


        const data =
            await response.json();


        if (!response.ok) {

            throw new Error(
                data.error?.message ||
                "Failed to generate study plan."
            );
        }


        if (
            !data.choices ||
            !data.choices[0]
        ) {

            throw new Error(
                "No response received from AI."
            );
        }


        const plan =
            data.choices[0]
                .message
                .content;


        plannerResult.innerHTML = `
            <div class="plan-output card">
                ${marked.parse(plan)}
            </div>
        `;


        createProgressTracker();

    }

    catch (error) {

        console.error(
            "Planner Error:",
            error
        );


        plannerResult.innerHTML = `
            <div class="plan-output card">
                <strong>Error:</strong>
                ${error.message}
            </div>
        `;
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

let topicProgress =
    JSON.parse(
        localStorage.getItem(
            "studyProgress"
        )
    ) || {};


// ===============================
// CREATE PROGRESS TRACKER
// ===============================

function createProgressTracker() {

    const topicsText =
        topicsInput.value.trim();


    if (!topicsText) {
        return;
    }


    const topics =
        topicsText
            .split(",")
            .map(
                topic => topic.trim()
            )
            .filter(
                topic => topic !== ""
            );


    if (!progressSection) {
        return;
    }


    progressSection.style.display =
        "block";


    progressContainer.innerHTML =
        "";


    topics.forEach(
        (topic, index) => {

            if (
                topicProgress[topic] ===
                undefined
            ) {

                topicProgress[topic] =
                    0;
            }


            const progressItem =
                document.createElement(
                    "div"
                );


            progressItem.className =
                "progress-item";


            progressItem.innerHTML = `

                <div class="progress-topic">

                    <span>
                        ${topic}
                    </span>

                    <select
                        class="progress-select"
                        data-topic="${index}"
                        aria-label="Progress"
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

const chatSection = document.getElementById("chatSection");
const notesSection = document.getElementById("notesSection");
const quizSection = document.getElementById("quizSection");
const plannerSection = document.getElementById("plannerSection");

function showSection(section, activeButton) {
    syncSideTiles();

    [chatSection, notesSection, quizSection, plannerSection].forEach(item => {
        item.hidden = item !== section;
    });

    [chatNav, notesNav, quizNav, plannerNav].forEach(button => {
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
    if (currentQuiz.length === 0 && !quizBtn.disabled) {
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

[[subjectInput, "studymate_course"], [examDateInput, "studymate_exam"]].forEach(([input, key]) => {
    input.value = localStorage.getItem(key) || "";
    input.addEventListener("input", () => {
        localStorage.setItem(key, input.value);
        syncSideTiles();
    });
});

syncSideTiles();
updateProgress();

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
