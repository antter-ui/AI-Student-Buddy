const { callOpenRouter, sendError } = require("./_openrouter");
const { withLimit } = require("./_limits");

const MAX_CHARACTERS = 200000;

module.exports = async function handler(req, res) {

    if (req.method !== "POST") {
        return sendError(res, 405, "Method not allowed");
    }

    const messages = req.body?.messages;

    const isValid =
        Array.isArray(messages) &&
        messages.length > 0 &&
        messages.every(message =>
            ["system", "user", "assistant"].includes(message?.role) &&
            typeof message.content === "string"
        );

    if (!isValid) {
        return sendError(res, 400, "The request has no valid messages.");
    }

    if (messages.reduce((sum, message) => sum + message.content.length, 0) > MAX_CHARACTERS) {
        return sendError(res, 413, "That is too much text for one request.");
    }

    // The model and limits are set here, so the page cannot be used to run
    // other models on this key. Without max_tokens, OpenRouter reserves credit
    // for the longest possible answer and can refuse small balances.
    return withLimit(req, res, "chat", () => callOpenRouter(res, "chat/completions", {
        model: "openai/gpt-oss-20b",
        messages,
        max_tokens: 8000,
        reasoning: { effort: "medium" }
    }));
};
