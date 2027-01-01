// Daily limits on AI requests, counted in Supabase (supabase/limits.sql).
// Files starting with "_" are not served by Vercel.

const { createHmac } = require("crypto");
const { sendError } = require("./_openrouter");

// Change the daily limits here. "search" is reading a PDF and looking things
// up in it: one question uses one or two, and a long PDF uses several.
const LIMITS = {
    chat: { student: 50, guest: 10 },
    search: { student: 400, guest: 80 }
};

// The same public values as in account.js
const SUPABASE_URL = "https://hosyzaefvbchwrsmbwbe.supabase.co";
const SUPABASE_KEY = "sb_publishable_0aR89LpvD6I-HtU_g7YynQ_CNfV-4wr";

async function callSupabase(path, key, options = {}) {

    const response = await fetch(`${SUPABASE_URL}${path}`, {
        ...options,
        headers: { apikey: key, "Content-Type": "application/json", ...options.headers },
        signal: AbortSignal.timeout(5000)
    });
    const text = await response.text();

    if (!response.ok) {
        const error = new Error(`Supabase ${response.status}: ${text.slice(0, 200)}`);
        error.status = response.status;
        throw error;
    }
    return text ? JSON.parse(text) : null;
}

// The logged-in student's id, checked with Supabase, or null for a guest
async function getStudent(req) {

    const authorization = req.headers?.authorization ?? "";

    if (!/^Bearer \S+$/.test(authorization)) {
        return null;
    }

    try {
        const user = await callSupabase("/auth/v1/user", SUPABASE_KEY, {
            headers: { Authorization: authorization }
        });
        return user?.id ?? null;
    } catch (error) {
        // An expired or made-up login counts as a guest
        if (error.status >= 400 && error.status < 500) {
            return null;
        }
        throw error;
    }
}

// Guests are told apart by IP address, stored only as a scrambled code
function getGuest(req, secret) {

    const address = String(
        req.headers?.["x-real-ip"] ||
        req.headers?.["x-forwarded-for"] ||
        req.socket?.remoteAddress ||
        "unknown"
    ).split(",")[0].trim();

    // One home or phone owns a whole block of IPv6 addresses (the first half)
    const isIPv6 = address.includes(":") && !address.includes(".");
    const owner = isIPv6 ? address.split("::")[0].split(":").slice(0, 4).join(":") : address;

    return createHmac("sha256", secret).update(owner).digest("hex").slice(0, 32);
}

// Runs an AI request if the person has any left today. Without the secret key,
// or while Supabase is down, requests are allowed: StudyMate keeps working and
// the spending limit on the OpenRouter key is the backstop. The header says
// which case applied.
async function withLimit(req, res, kind, run) {

    const secret = (process.env.SUPABASE_SECRET_KEY || "").replace(/["'\s]/g, "");
    const report = state => res.setHeader("X-StudyMate-Limit", String(state));

    if (!secret) {
        report("off");
        return run();
    }

    const callFunction = (name, body) => callSupabase(`/rest/v1/rpc/${name}`, secret, {
        method: "POST",
        body: JSON.stringify(body)
    });

    let who;
    let left;
    let student;

    try {
        student = await getStudent(req);
        who = student ? `student:${student}` : `guest:${getGuest(req, secret)}`;
        left = await callFunction("count_ai_request", {
            p_who: who,
            p_kind: kind,
            p_limit: LIMITS[kind][student ? "student" : "guest"]
        });
    } catch (error) {
        console.error("Limit check failed:", error.message);
        report("error");
        return run();
    }

    report(left);

    if (left < 0) {
        const { student: more, guest } = LIMITS[kind];
        return sendError(
            res,
            429,
            kind === "search"
                ? "You’ve reached today’s limit for searching notes."
                : student
                    ? `That’s all ${more} AI requests for today. You get ${more} more tomorrow.`
                    : `That’s all ${guest} free AI requests for today. Log in to get ${more} a day.`,
            "daily_limit"
        );
    }

    const result = await run();

    if (res.statusCode >= 400) {
        await callFunction("refund_ai_request", { p_who: who, p_kind: kind })
            .catch(error => console.error("Refund failed:", error.message));
    }
    return result;
}

module.exports = { withLimit };
