import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import type { UpdateItem } from "../types";
import { AiDraftError, generateAiDraft } from "./ai-draft";

const ITEM: UpdateItem = {
  id: "a",
  title: "DHS Raises Fee",
  summary: "",
  url: "https://www.uscis.gov/x",
  publishedAt: "2026-10-14T12:00:00.000Z",
  sourceName: "USCIS Alerts",
  sourceTier: "official",
  tags: ["fees"],
};
const SOURCE = { text: "DHS raised the fee to $500 for Form I-129 on October 14, 2026.", truncated: false };

const OUTPUT = {
  sufficient: true,
  headline: "DHS raises Form I-129 fee to $500",
  whatChanged: "DHS raised the fee to $500.",
  whoIsAffected: "",
  keyFigure: "$500",
  caption: "DHS raised the Form I-129 fee to $500.",
  sourceQuote: "raised the fee to $500",
  missingInfo: "",
};

function clientReturning(result: unknown, capture?: (params: unknown) => void) {
  return {
    beta: {
      messages: {
        parse: async (params: unknown) => {
          capture?.(params);
          return result;
        },
      },
    },
  } as unknown as Parameters<typeof generateAiDraft>[2];
}

function clientThrowing(error: unknown) {
  return {
    beta: {
      messages: {
        parse: async () => {
          throw error;
        },
      },
    },
  } as unknown as Parameters<typeof generateAiDraft>[2];
}

const failsWith = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (e: unknown) => e instanceof AiDraftError && e.code === code);

test("a grounded draft comes back with clean checks", async () => {
  const draft = await generateAiDraft(ITEM, SOURCE, clientReturning({ stop_reason: "end_turn", parsed_output: OUTPUT }));
  assert.equal(draft.headline, OUTPUT.headline);
  assert.deepEqual(draft.unverifiedFigures, []);
  assert.equal(draft.quoteVerified, true);
});

test("invented figures and quotes get flagged", async () => {
  const draft = await generateAiDraft(
    ITEM,
    SOURCE,
    clientReturning({
      stop_reason: "end_turn",
      parsed_output: { ...OUTPUT, whatChanged: "The fee rose to $750.", sourceQuote: "not in the document" },
    }),
  );
  assert.deepEqual(draft.unverifiedFigures, ["$750"]);
  assert.equal(draft.quoteVerified, false);
});

test("sends the model, fallback, and source as data", async () => {
  let sent: Record<string, unknown> = {};
  await generateAiDraft(
    ITEM,
    SOURCE,
    clientReturning({ stop_reason: "end_turn", parsed_output: OUTPUT }, (p) => {
      sent = p as Record<string, unknown>;
    }),
  );
  assert.equal(sent.model, "claude-opus-5-5");
  assert.equal(sent.fallbacks, "default");
  assert.deepEqual(sent.betas, ["server-side-fallback-2026-07-01"]);
  assert.match(JSON.stringify(sent.messages), /<source>/);
});

test("stop reasons are checked before the content", async () => {
  await failsWith(generateAiDraft(ITEM, SOURCE, clientReturning({ stop_reason: "refusal", parsed_output: null })), "refused");
  await failsWith(generateAiDraft(ITEM, SOURCE, clientReturning({ stop_reason: "max_tokens", parsed_output: OUTPUT })), "failed");
  await failsWith(generateAiDraft(ITEM, SOURCE, clientReturning({ stop_reason: "end_turn", parsed_output: null })), "failed");
});

test("API errors map to clear codes", async () => {
  const headers = new Headers();
  await failsWith(
    generateAiDraft(ITEM, SOURCE, clientThrowing(new Anthropic.AuthenticationError(401, undefined, "bad key", headers))),
    "invalid_key",
  );
  await failsWith(
    generateAiDraft(ITEM, SOURCE, clientThrowing(new Anthropic.RateLimitError(429, undefined, "slow down", headers))),
    "rate_limited",
  );
  await failsWith(
    generateAiDraft(ITEM, SOURCE, clientThrowing(new Anthropic.APIConnectionError({ message: "down" }))),
    "unavailable",
  );
});
