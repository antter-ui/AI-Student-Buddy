# StudyMate AI

> An AI-powered academic assistant that helps engineering students understand study material, generate practice quizzes, and create personalized study plans.

StudyMate AI combines conversational AI, browser-based PDF processing, semantic retrieval, and personalized planning in a student-focused study platform. It is a web application built with HTML, CSS, and JavaScript, with serverless routes that provide AI capabilities through OpenRouter.

## Overview

StudyMate AI helps students ask academic questions, upload and search their notes, receive document-grounded answers, generate quizzes, and organize exam preparation. The application is designed to support subjects such as data structures, algorithms, programming, computer science, and other engineering courses.

## Features

| Feature | Description |
|---|---|
| AI Study Assistant | Ask academic questions and receive formatted Markdown responses with conversation context. |
| PDF Study Notes | Upload PDF notes, extract text page by page, and retain source-page information. |
| Retrieval-Augmented Generation | Retrieve relevant sections from uploaded notes before generating an answer. |
| Hybrid Search | Combine semantic similarity with keyword relevance to improve retrieval quality. |
| Source References | View the PDF pages used to support a generated answer. |
| Quiz Generator | Generate five-question multiple-choice quizzes from uploaded study material. |
| Quiz Scoring | Calculate scores and percentages after quiz submission, with retry support. |
| Study Planner | Generate day-by-day revision schedules from exam dates, topics, priorities, and available study hours. |
| Progress Tracking | Track topic completion and overall study-plan progress. |
| Progress | See quiz scores over time and the topics that need practice, with a new quiz on any topic in one click. |
| Accounts and Saved Work | Sign in to keep PDFs, chats, quiz results, and plans, and open them on any device. |
| Theme Support | Switch between dark and light themes. |
| Responsive Interface | Use the dashboard on desktop, laptop, tablet, and mobile screens. |

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Application structure and accessible page content |
| CSS3 | Responsive layout, themes, animations, and dashboard styling |
| JavaScript | Application logic, API communication, retrieval, quizzes, and planning |
| PDF.js | Client-side PDF text extraction [1] |
| Marked.js | Markdown rendering in the chat interface [2] |
| OpenRouter | AI API gateway [3] |
| GPT-OSS-20B | Chat, quiz, and study-plan generation |
| `text-embedding-3-small` | Semantic embedding generation |
| Supabase | Accounts and Postgres database with Row Level Security |
| Git and GitHub | Version control and repository hosting |
| Vercel | Static frontend deployment [4] |

## Architecture

StudyMate AI is organized as a browser-based frontend. The HTML interface presents the dashboard, CSS controls presentation and responsiveness, and JavaScript coordinates document processing, retrieval, AI requests, quizzes, planning, and progress tracking.

```mermaid
flowchart TD
    U[Student] --> F[Browser Frontend]
    F --> H[HTML Interface]
    F --> C[CSS Themes and Responsive UI]
    F --> J[JavaScript Application Logic]
    J --> P[PDF.js]
    J --> M[Marked.js]
    J --> O[OpenRouter API]
    O --> A[Chat and Generation Model]
    O --> E[Embedding Model]
    J --> R[Local Session Retrieval Store]
```

## Retrieval-Augmented Generation (RAG)

When study notes are uploaded, the application extracts text from each PDF page, divides the text into smaller overlapping chunks, generates an embedding for each chunk, and stores the resulting data for the active browser session.

When a student asks a question, the question is embedded and compared with the stored chunk embeddings using cosine similarity. Keyword relevance is also calculated so that exact technical terms receive additional weight. The highest-ranking chunks are supplied to the AI model as context, allowing the answer to remain grounded in the uploaded notes.

The hybrid score is calculated as follows:

```text
Hybrid Score = 0.8 × Semantic Similarity + 0.2 × Keyword Score
```

The retrieval process returns the top four relevant chunks by default. Each chunk retains its originating page number so that the interface can display source-page references alongside the response.

### RAG Workflow

```mermaid
flowchart TD
    A[Upload PDF] --> B[Extract text with PDF.js]
    B --> C[Store text by page]
    C --> D[Create overlapping chunks]
    D --> E[Generate embeddings]
    E --> F[Store chunks and embeddings for the session]
    Q[Student question] --> G[Generate question embedding]
    F --> H[Semantic search]
    G --> H
    H --> I[Keyword matching]
    I --> J[Hybrid ranking]
    J --> K[Select top relevant chunks]
    K --> L[Send context and conversation to AI model]
    L --> N[Generate grounded answer]
    N --> S[Display source pages]
```

A stored chunk follows this general shape:

```javascript
{
  text: "Relevant extracted text...",
  page: 8,
  embedding: [/* vector values */]
}
```

## AI Chat Flow

Without uploaded notes, the assistant sends the student's question and conversation context to the configured AI model. With uploaded notes, the application performs retrieval first and then sends the selected context together with the conversation history.

```mermaid
flowchart TD
    A[Student question] --> B{Are study notes uploaded?}
    B -->|No| C[Conversation context]
    C --> D[OpenRouter API]
    D --> E[AI response]
    B -->|Yes| F[Question embedding]
    F --> G[Semantic and keyword search]
    G --> H[Hybrid ranking]
    H --> I[Relevant PDF chunks]
    I --> J[Context plus conversation]
    J --> D
    E --> K[Render Markdown response]
    K --> L[Show source-page references when available]
```

## Quiz Generation

The quiz feature uses uploaded study material to generate five multiple-choice questions. Each question contains four answer choices and a correct answer. After submission, the application calculates the student's score and percentage and allows the quiz to be attempted again.

```mermaid
flowchart TD
    A[Upload study notes] --> B[Extract PDF text]
    B --> C[Send study material to AI]
    C --> D[Generate five MCQs]
    D --> E[Student selects answers]
    E --> F[Submit quiz]
    F --> G[Calculate score and percentage]
    G --> H[Display result]
```

## Study Planner

Students can create a personalized revision plan by entering a subject or course, examination date, topics, available study hours per day, and priority information. The AI converts these inputs into a practical day-by-day schedule, while the interface provides topic-level and overall completion tracking.

```mermaid
flowchart TD
    A[Enter exam information] --> B[Subject, date, topics, hours, priority]
    B --> C[Generate AI study plan]
    C --> D[Create day-by-day schedule]
    D --> E[Track topic progress]
    E --> F[Calculate overall completion]
```

## Project Structure

```text
StudyMate-AI/
├── index.html       # Main application interface
├── style.css        # Themes, layout, responsive styling, and animations
├── script.js        # Chat, PDF processing, RAG, quizzes, planning, and progress logic
├── account.js       # Login and saved chats, quizzes, and plans (Supabase)
├── progress.js      # Quiz scores over time and weak topics
├── supabase/        # Database tables and privacy rules
├── api/             # Serverless routes that call OpenRouter
├── serve.js         # Local server, including the API routes
├── vercel.json      # Function time limit
├── README.md        # Project documentation
├── .gitignore       # Ignored files and secrets
└── favicon.ico      # Browser tab icon
```

### File Responsibilities

`index.html` contains the dashboard interface, including navigation, the AI assistant, study notes, quiz area, study planner, and progress tracker.

`style.css` defines the visual system, including dark and light themes, responsive layouts, cards, buttons, navigation, chat components, quiz components, planner components, loading states, and animations.

`script.js` contains the main application behavior: AI communication, conversation management, PDF processing, chunking, embedding generation, semantic retrieval, hybrid ranking, source references, quiz generation, scoring, study-plan generation, and progress tracking.

The files in `api/` call OpenRouter with the key from the server environment, so it never reaches the browser.

## Getting Started

### Prerequisites

You need a modern web browser, Git, Node.js 18 or newer, and an OpenRouter API key.

### Installation

1. Clone the repository:

   ```bash
   git clone YOUR_GITHUB_REPOSITORY_URL
   cd StudyMate-AI
   ```

2. Create a `.env` file in the project root. Git ignores it:

   ```text
   OPENROUTER_API_KEY=your_key_here
   ```

3. Start the local server, then open http://localhost:4173:

   ```bash
   node serve.js
   ```

## API Configuration

The application uses OpenRouter for AI requests. The configured model is responsible for chat, quiz, and study-plan generation, while the embedding model is used for semantic retrieval.

The key stays on the server. The browser calls `/api/chat` and `/api/embeddings`, and those routes add the key, choose the model and limit the size of each request.

## Accounts and Database

Accounts and saved work use [Supabase](https://supabase.com/). To use your own project:

1. Run `supabase/schema.sql`, then `supabase/notes.sql`, in the Supabase SQL Editor. Row Level Security limits each student to their own rows.
2. Under **Authentication > URL Configuration**, set the Site URL and add every address the app runs on to the Redirect URLs.
3. Put your Project URL and publishable key at the top of `account.js`. Both are public by design. Never put a secret key there.

Supabase's built-in email only reaches members of your Supabase team. Set up custom SMTP before other students sign up.

### Daily Limits

Each day a student who is logged in gets 50 AI requests and a guest gets 10. Change the numbers at the top of `api/_limits.js`. To switch limits on:

1. Run `supabase/limits.sql` in the Supabase SQL Editor.
2. Add your Supabase secret key (`sb_secret_...`) in Vercel as `SUPABASE_SECRET_KEY`, mark it sensitive, and redeploy.

Without that key the app runs with no limits. API responses carry an `X-StudyMate-Limit` header: the requests left, `-1` at the limit, `off` without the key, or `error` if Supabase could not be reached.

## Deployment with Vercel

StudyMate AI runs on Vercel as a static page with two serverless functions in `api/`.

| Vercel setting | Value |
|---|---|
| Framework preset | Other |
| Build command | Leave empty |
| Output directory | Leave empty |
| Install command | Leave empty |

Add `OPENROUTER_API_KEY` under **Settings > Environment Variables**, for both Production and Preview, then redeploy.

## Privacy and Data Handling

PDF files are processed in the browser using PDF.js. The application extracts text from uploaded documents and uses relevant retrieved content for AI processing. The basic workflow does not require permanent server-side PDF storage, and embeddings are retained only for the active browser session. For signed-in students, the text of PDFs, chats, quiz results, and plans are stored in Supabase. The PDF file itself is never stored.

Users should avoid uploading confidential, personal, or sensitive documents to an AI-enabled application unless the application's data-handling and provider policies have been reviewed.

## Error Handling

The application is designed to handle common failure cases, including empty chat messages, invalid PDF files, PDF extraction failures, failed API requests, missing AI responses, incomplete planner fields, and invalid quiz data.

A typical API request should validate the response before attempting to use the returned data:

```javascript
if (!response.ok) {
  throw new Error(
    data.error?.message || "API request failed"
  );
}
```

## Current Limitations

PDF processing is limited to text that PDF.js can extract, so scanned or image-only PDFs may require OCR. For guests, notes and embeddings last only for the browser session. Large PDFs may require optimization, and AI output depends on the availability and behavior of the selected model and API provider.

## Future Improvements

Potential improvements include rate limiting, cloud storage for notes, a persistent vector database, a more advanced retrieval pipeline, OCR support for scanned PDFs, voice interaction, detailed learning analytics, gamification, multiple PDF collections, saved answers and bookmarks, calendar integration, study reminders, Progressive Web App support, and collaborative study rooms.

## Screenshots

Add screenshots of the completed application to a `screenshots/` directory and update the paths below:

| Area | Image |
|---|---|
| AI Assistant | `![AI Assistant](screenshots/chat.png)` |
| Study Notes | `![Study Notes](screenshots/notes.png)` |
| Quiz Arena | `![Quiz Arena](screenshots/quiz.png)` |
| Study Planner | `![Study Planner](screenshots/planner.png)` |

## Example Use Case

A student preparing for a Data Structures examination can upload lecture notes, allow StudyMate AI to extract and index the material, and ask a question such as “What is the difference between BFS and DFS?” The system retrieves the most relevant sections, generates a context-aware answer, and provides source-page references. The student can then generate a five-question quiz and create a personalized revision plan using the examination date, topics, priorities, and available study hours.

## Project Highlights

This project demonstrates practical use of artificial intelligence, large language models, Retrieval-Augmented Generation, vector embeddings, semantic search, hybrid information retrieval, PDF processing, prompt engineering, frontend development, API integration, interactive UI design, study analytics, and personalized AI applications.

The main concepts demonstrated are:

```text
Large Language Models
├── Prompt engineering
├── Conversation memory
└── Context injection

Retrieval-Augmented Generation
├── Document processing
├── Text chunking
├── Embeddings
├── Similarity search
└── Context retrieval

AI Applications
├── Question answering
├── Quiz generation
└── Personalized planning
```

## Project Status

**Status: Completed**

StudyMate AI is a completed AI-powered academic assistant demonstrating an end-to-end implementation of document-grounded question answering, interactive quizzes, and personalized study planning.

## Author

**Vedant Singh**  
Engineering Student | AI and Software Development Enthusiast

## Acknowledgements

- [OpenRouter](https://openrouter.ai/) for AI API access.
- [PDF.js](https://mozilla.github.io/pdf.js/) for client-side PDF processing.
- [Marked](https://marked.js.org/) for Markdown rendering.
- [Vercel](https://vercel.com/) for deployment.
- [GitHub](https://github.com/) for version control and project hosting.

## License

This project is intended for educational and portfolio purposes. Add an appropriate open-source license, such as the MIT License, before distributing the project publicly.

## References

[1]: https://mozilla.github.io/pdf.js/ "PDF.js documentation"
[2]: https://marked.js.org/ "Marked documentation"
[3]: https://openrouter.ai/docs "OpenRouter documentation"
[4]: https://vercel.com/docs "Vercel documentation"

---

Built as a practical demonstration of AI-assisted learning and document-grounded study workflows.
