const { callOpenRouter, sendError } = require("./_openrouter");
const { withLimit } = require("./_limits");

const MAX_INPUTS = 64;

module.exports = async function handler(req, res) {

    if (req.method !== "POST") {
        return sendError(res, 405, "Method not allowed");
    }

    const input = [].concat(req.body?.input ?? []);

    const isValid =
        input.length > 0 &&
        input.length <= MAX_INPUTS &&
        input.every(text =>
            typeof text === "string" && text.trim() !== "" && text.length <= 20000
        );

    if (!isValid) {
        return sendError(res, 400, "The request has no valid text.");
    }

    return withLimit(req, res, "search", () => callOpenRouter(res, "embeddings", {
        model: "openai/text-embedding-3-small",
        input,
        encoding_format: "float"
    }));
};
