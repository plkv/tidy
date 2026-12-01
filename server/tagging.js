import {
  classificationPrompt,
  classificationInput,
  classificationSchema,
  classificationReviewPrompt,
  checkedClassification,
} from "../shared/classification.js";
import {
  decideWithoutModel,
  ruleCategory,
  priorCategories,
} from "../shared/classification-rules.js";

const OLLAMA_URL = "http://127.0.0.1:11434";
export const DEFAULT_MODEL = "qwen3:4b";

export async function modelStatus(model = DEFAULT_MODEL) {
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) throw new Error("Ollama unavailable.");
    const result = await response.json();
    return {
      available:
        result.models?.some((m) => m.name === model && !m.remote_host) ?? false,
      model,
    };
  } catch {
    return { available: false, model };
  }
}

async function generateClassification(bookmark, model, prompt) {
  if (!(await modelStatus(model)).available)
    throw new Error(
      "Local tagging is paused. Start Ollama with the qwen3:4b model, then retry.",
    );
  const response = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      keep_alive: "5m",
      format: classificationSchema,
      system: `${prompt} /no_think`,
      prompt: classificationInput(bookmark),
      options: { temperature: 0.1, num_ctx: 4096, num_predict: 256 },
    }),
  });
  if (!response.ok)
    throw new Error("The local model could not generate tags. Retry tagging.");
  const result = await response.json();
  const parsed = JSON.parse(
    result.response.replace(/<think>[\s\S]*?<\/think>/g, "").trim(),
  );
  return parsed;
}

export async function inferTags(
  bookmark,
  existing = [],
  model = DEFAULT_MODEL,
  priors,
) {
  const decided = decideWithoutModel(bookmark);
  if (decided) return decided;
  const first = await generateClassification(
    bookmark,
    model,
    classificationPrompt,
  );
  const second = await generateClassification(
    bookmark,
    "qwen3.5:4b-q4_K_M",
    `${classificationReviewPrompt} Allowed categories: ${classificationSchema.properties.siteType.enum.join(", ")}. Allowed industries: ${classificationSchema.properties.topics.items.enum.join(", ")}.`,
  );
  return checkedClassification(first, second, bookmark, {
    rule: ruleCategory(bookmark),
    priors: priorCategories(bookmark, priors),
  });
}
