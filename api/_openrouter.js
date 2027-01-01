// Shared by the API routes. Files starting with "_" are not served by Vercel.

const FRIENDLY = {
    401: "OpenRouter does not recognise the API key. It may be an old or deleted key. Save a new one as OPENROUTER_API_KEY in Vercel, then redeploy.",
    402: "The OpenRouter account is out of credits.",
    408: "The AI took too long to answer. Please try again.",
    429: "The AI is busy right now. Please wait a minute and try again."
};

function sendError(res, status, message, code) {
    return res.status(status).json({ error: { message, code } });
}

// Sends one request to OpenRouter. Every failure has the same shape:
// { error: { message } }
async function callOpenRouter(res, path, body) {

    // Forgive spaces and quotes picked up while pasting
    const apiKey = (process.env.OPENROUTER_API_KEY || "").replace(/["'\s]/g, "");

    if (!apiKey) {
        return sendError(res, 500, "OPENROUTER_API_KEY is not set on the server.");
    }

    // Says what is wrong without revealing any of the key
    if (!/^sk-or-[\w-]{20,}$/.test(apiKey)) {
        return sendError(res, 500, "OPENROUTER_API_KEY is not a complete OpenRouter key. It should start with sk-or-v1-.");
    }

    try {
        const response = await fetch(`https://openrouter.ai/api/v1/${path}`, {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(55000)
        });

        const data = await response.json().catch(() => null);

        // OpenRouter can also report an error inside a 200 response
        if (!response.ok || !data || data.error) {
            const code = response.ok ? Number(data?.error?.code) || 502 : response.status;
            console.error("OpenRouter error:", path, code, data?.error?.message);
            return sendError(
                res,
                code >= 400 && code < 600 ? code : 502,
                FRIENDLY[code] || data?.error?.message || "The AI service did not respond properly."
            );
        }

        return res.status(200).json(data);

    } catch (error) {
        console.error("OpenRouter request failed:", path, error.message);
        return error.name === "TimeoutError"
            ? sendError(res, 504, FRIENDLY[408])
            : sendError(res, 502, "Could not reach the AI service. Please try again.");
    }
}

module.exports = { callOpenRouter, sendError };
