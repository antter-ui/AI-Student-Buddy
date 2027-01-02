# StudyMate

**An AI study buddy for engineering students.** Add a lecture PDF, ask questions about it, and see which page each answer came from. Then quiz yourself, find your weak topics, and plan the days before the exam.

**[Try it live](https://ai-student-buddy.vercel.app)** (no account needed)

![StudyMate front page](screenshots/home.png)

## What it does

| | |
|---|---|
| **Ask** | Answers questions from your PDF, with buttons that open the pages it used. It says so when something isn't in your notes. |
| **Notes** | Reads a PDF in the browser, shows it page by page, and summarizes it. |
| **Quiz** | Writes five multiple-choice questions from your notes, then explains each answer. |
| **Progress** | Charts your quiz scores and ranks your topics, weakest first. One click writes a new quiz on any topic. |
| **Plan** | Turns an exam date and a list of topics into a day-by-day plan you can tick off. |
| **Accounts** | Log in with Google or email to keep PDFs, chats, quizzes and plans on any device. |

It works on phones and has a dark mode.

### Ask: every answer shows its pages

![A question about Dijkstra, with page buttons under the answer](screenshots/ask.png)

### Quiz

![A multiple-choice question](screenshots/quiz.png)

### Progress

![Quiz scores over time and topics ranked by weakness](screenshots/progress.png)

*The progress screenshot uses sample data.*

## How it works

```mermaid
flowchart LR
    subgraph Browser
        UI[HTML, CSS, JavaScript]
        PDF[PDF.js]
        RAG[Search over the notes]
    end
    subgraph Vercel
        API["/api/chat and /api/embeddings"]
    end
    subgraph Supabase
        AUTH[Login]
        DB[(Postgres with Row Level Security)]
    end
    PDF --> RAG --> UI
    UI --> API --> OR[OpenRouter]
    API -->|counts daily use| DB
    UI --> AUTH
    UI -->|own rows only| DB
```

| Part | Built with |
|---|---|
| Frontend | HTML, CSS and JavaScript, with no framework and no build step |
| Server | Two Vercel serverless functions |
| AI | `openai/gpt-oss-20b` for answers and `openai/text-embedding-3-small` for search, through OpenRouter |
| Database and login | Supabase (Postgres) |
| Libraries | PDF.js, Marked, KaTeX |

### Finding the right pages (RAG)

1. PDF.js extracts the text of each page in the browser.
2. Each page is split into parts of 300 words that overlap by 50. Every part keeps its page number.
3. Each part is turned into an embedding, a list of numbers that stands for its meaning.
4. A question is compared with every part: `score = 0.8 × meaning + 0.2 × keywords`. The keyword share helps with exact technical terms.
5. The best four parts go to the AI along with the recent chat. The page buttons show only the pages that the answer cites.

If the embedding service is down, search carries on with keywords alone.

### Design decisions

- **Row Level Security protects student data.** The browser talks to the database directly, so the rules live in Postgres: each student can only reach their own rows. Visitors who aren't logged in can reach nothing.
- **The AI key never reaches the browser.** The server also fixes the model and the answer length, so nobody can use the site to run something more expensive.
- **Daily limits hold under load.** Counting happens in a single database function, so requests sent at the same moment can't slip past. Failed requests are given back.
- **Saved search data is about 14 times smaller.** Each number in an embedding is stored as one byte. In a small check with real embeddings, the top results stayed the same.
- **Progress measures learning, not memory.** Quizzes show the answers at the end, so only the first try counts. A topic is judged on its last 10 answers, so practice shows up quickly.

## Run it yourself

You need Node.js 18 or newer and an [OpenRouter](https://openrouter.ai/keys) API key.

```bash
git clone https://github.com/antter-ui/AI-Student-Buddy.git
```

```bash
cd AI-Student-Buddy
```

Create a file called `.env` in that folder. Git ignores it:

```text
OPENROUTER_API_KEY=your_key_here
```

Start the server, then open http://localhost:4173:

```bash
node serve.js
```

### Use your own database

Until you change this, accounts go to the live site's Supabase project.

1. Create a [Supabase](https://supabase.com/) project.
2. In its SQL Editor, run `supabase/schema.sql`, then `supabase/notes.sql`.
3. Under **Authentication > URL Configuration**, set the Site URL and add every address the app runs on to the Redirect URLs.
4. Put your Project URL and publishable key at the top of `account.js`. Both are public by design. Never put a secret key there.

Supabase's built-in email only reaches members of your Supabase team. For other students, turn on Google login or set up custom SMTP.

### Deploy to Vercel

Import the repository with the **Other** preset and leave the build settings empty. Add these under **Settings > Environment Variables**, then redeploy:

| Variable | What it does |
|---|---|
| `OPENROUTER_API_KEY` | Required. Runs the AI features. |
| `SUPABASE_SECRET_KEY` | Optional. Turns on daily limits. Run `supabase/limits.sql` first. |

Logged-in students get 50 AI requests a day and guests get 10. Change the numbers at the top of `api/_limits.js`. Every AI response has an `X-StudyMate-Limit` header: the requests left, `-1` at the limit, `off` without the key, or `error` if Supabase could not be reached.

## Project structure

```text
├── index.html       The page
├── style.css        Design, light and dark themes, phone layouts
├── script.js        Chat, PDF reading and search, quizzes, plans
├── account.js       Login and saved work
├── progress.js      Quiz scores and weak topics
├── privacy.html     Privacy policy
├── api/             Server routes and daily limits
├── supabase/        Database tables and privacy rules
├── screenshots/     Images for this page
└── serve.js         Local server
```

## Privacy

PDFs are opened in the browser, and the file itself is never uploaded. Its text is sent to the AI provider to answer questions, and is saved only for students who are logged in. The [privacy policy](https://ai-student-buddy.vercel.app/privacy.html) has the details.

## Known limits

- Scanned PDFs have no text to read, so they don't work yet.
- The AI can be wrong. Check important answers against the page it links to.
- Guests lose their chat and PDF when they refresh.
- Guests are counted by internet connection, so a shared network shares one daily limit.

## Author

**Vedant Singh**
Engineering student, interested in AI and software development

## License

Made for learning and as a portfolio project. It has no open-source license yet.
