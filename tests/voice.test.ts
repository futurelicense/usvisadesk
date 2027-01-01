/** Narrated reels: speech is cached, and usage is capped per workspace. Run with: npm run test:db */
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { sql } from "../src/server/db";
import { VoiceError, voiceClips } from "../src/server/voice";
import { makeMember, resetDatabase } from "./helpers";

// A stand-in for Azure Speech that counts calls and checks the request.
let calls = 0;
let lastSsml = "";
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    calls++;
    lastSsml = body;
    if (req.headers["ocp-apim-subscription-key"] !== "test-key") {
      res.writeHead(401);
      return res.end();
    }
    res.writeHead(200, { "Content-Type": "audio/mpeg" });
    res.end(Buffer.alloc(800, calls));
  });
});

before(async () => {
  await resetDatabase();
  await sql`delete from voice_clips`;
  await sql`delete from voice_usage`;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.AZURE_SPEECH_KEY = "test-key";
  process.env.AZURE_SPEECH_REGION = "test";
  process.env.AZURE_SPEECH_ENDPOINT = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tts`;
});

after(async () => {
  server.close();
  await sql.end({ timeout: 5 });
});

describe("voiceovers", () => {
  test("the same words in the same voice are only paid for once", async () => {
    const ctx = await makeMember("voice@example.com");
    const first = await voiceClips(ctx, ["Fees rise on March 1.", "Follow for more."], "en-NG-EzinneNeural", 0);
    assert.equal(first.length, 2);
    assert.equal(calls, 2);
    const again = await voiceClips(ctx, ["Fees rise on March 1.", "Follow for more."], "en-NG-EzinneNeural", 0);
    assert.equal(calls, 2, "cached clips don't call the service");
    assert.deepEqual(again, first);
    // A different voice is new speech.
    await voiceClips(ctx, ["Fees rise on March 1."], "en-GB-RyanNeural", 0);
    assert.equal(calls, 3);
    const [{ chars }] = await sql<{ chars: number }[]>`select sum(chars)::int as chars from voice_usage where workspace_id = ${ctx.workspace.id}`;
    assert.equal(chars, "Fees rise on March 1.".length * 2 + "Follow for more.".length);
  });

  test("text is escaped before it's sent", async () => {
    const ctx = await makeMember("voice-escape@example.com");
    await voiceClips(ctx, [`Fees <rise> & "more"`], "en-US-JennyNeural", 0);
    assert.match(lastSsml, /Fees &lt;rise&gt; &amp; &quot;more&quot;/);
    assert.doesNotMatch(lastSsml, /<rise>/);
  });

  test("a workspace can't go past its daily limit", async () => {
    const ctx = await makeMember("voice-limit@example.com");
    process.env.VOICE_CHARS_PER_WORKSPACE_PER_DAY = "40";
    try {
      await voiceClips(ctx, ["Twenty characters!!"], "en-NG-AbeoNeural", 0);
      await assert.rejects(voiceClips(ctx, ["Another twenty chars, too many."], "en-NG-AbeoNeural", 0), (e) => e instanceof VoiceError && e.code === "over_limit");
      // Cached words are still free once the limit is hit.
      await voiceClips(ctx, ["Twenty characters!!"], "en-NG-AbeoNeural", 0);
    } finally {
      delete process.env.VOICE_CHARS_PER_WORKSPACE_PER_DAY;
    }
  });
});
