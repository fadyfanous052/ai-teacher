// شارح المنهج — دالة الصوت على Vercel
// الشرح العربي بصوت عربي مصري أصلي ar-EG من خدمة مايكروسوفت الصوتية:
//   ar-EG-SalmaNeural (سلمى) أو ar-EG-ShakirNeural (شاكر).
// والشرح الإنجليزي بصوت إنجليزي en-US (Aria أو Guy)، عشان الصوت يمشي مع لغة الشرح.
// الترتيب:
//   1) Azure Speech لو AZURE_SPEECH_KEY و AZURE_SPEECH_REGION موجودين في متغيرات البيئة.
//   2) محاولة خدمة Edge ReadAloud بتاعة مايكروسوفت بنفس الأصوات.
// لو الاتنين مش متاحين بنرجّع خطأ واضح بالعربي، والتطبيق يعرض صوت الجهاز كبديل مؤقت
// مع تنبيه إنه مش مصري أصلي. ما بندّعيش إن الصوت مصري إلا لو فعلًا ar-EG.

var ALLOWED_VOICES = [
  "ar-EG-SalmaNeural", "ar-EG-ShakirNeural",
  "en-US-AriaNeural", "en-US-GuyNeural"
];
function voiceLang(voice) {
  return voice.slice(0, 5); // ar-EG أو en-US
}
var MAX_CHARS = 1500;
function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, function (c) {
    return { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c];
  });
}

function ssml(text, voice) {
  return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='" + voiceLang(voice) + "'>" +
    "<voice name='" + voice + "'><prosody rate='-5%'>" + escapeXml(text) +
    "</prosody></voice></speak>";
}

async function azureVoice(text, voice) {
  var key = process.env.AZURE_SPEECH_KEY;
  var region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return null;
  var res = await fetch(
    "https://" + encodeURIComponent(region) + ".tts.speech.microsoft.com/cognitiveservices/v1",
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "ai-teacher-public"
      },
      body: ssml(text, voice)
    }
  );
  if (!res.ok) throw new Error("Azure Speech رد بخطأ " + res.status);
  return Buffer.from(await res.arrayBuffer());
}

async function edgeVoice(text, voice) {
  // مايكروسوفت وقفت قبول توقيع Sec-MS-GEC القديم (v1) من أكتوبر 2026،
  // فبنستخدم مكتبة node-edge-tts اللي بتولّد التوقيع الجديد v2.
  var EdgeTTS = require("node-edge-tts").EdgeTTS;
  var tts = new EdgeTTS({
    voice: voice,
    lang: voiceLang(voice),
    outputFormat: "audio-24khz-48kbitrate-mono-mp3",
    rate: "-5%",
    timeout: 30000
  });
  var chunks = [];
  for await (var chunk of tts.streamAudio(text)) {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  }
  var audio = Buffer.concat(chunks);
  if (!audio.length) throw new Error("خدمة الصوت ما رجّعتش صوت");
  return audio;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "الطريقة دي مش مسموحة، اطلب الصوت من التطبيق." });
  }
  var body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  var text = String(body.text || "").trim().slice(0, MAX_CHARS);
  var voice = ALLOWED_VOICES.indexOf(body.voice) !== -1 ? body.voice : ALLOWED_VOICES[0];
  if (!text) return res.status(400).json({ error: "ما فيش نص يتقري بالصوت." });

  try {
    var audio = await azureVoice(text, voice);
    if (!audio) audio = await edgeVoice(text, voice);
    if (!audio || !audio.length) throw new Error("الصوت رجع فاضي");
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("X-Voice", voice); // ar-EG مصري أصلي أو en-US إنجليزي من مايكروسوفت
    return res.status(200).send(audio);
  } catch (err) {
    return res.status(503).json({
      error: "الصوت الرئيسي مش متاح دلوقتي من خدمة مايكروسوفت. " +
        "صاحب الموقع يقدر يفعّله بمفتاح Azure Speech في متغيرات البيئة AZURE_SPEECH_KEY و AZURE_SPEECH_REGION."
    });
  }
};
