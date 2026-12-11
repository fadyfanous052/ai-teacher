// شارح المنهج — دالة الصوت على Vercel
// الهدف صوت عربي مصري أصلي ar-EG من خدمة مايكروسوفت الصوتية:
//   ar-EG-SalmaNeural (سلمى) أو ar-EG-ShakirNeural (شاكر).
// الترتيب:
//   1) Azure Speech لو AZURE_SPEECH_KEY و AZURE_SPEECH_REGION موجودين في متغيرات البيئة.
//   2) محاولة خدمة Edge ReadAloud بتاعة مايكروسوفت بنفس الأصوات ar-EG.
// لو الاتنين مش متاحين بنرجّع خطأ واضح بالعربي، والتطبيق يعرض صوت الجهاز كبديل مؤقت
// مع تنبيه إنه مش مصري أصلي. ما بندّعيش إن الصوت مصري إلا لو فعلًا ar-EG.

var crypto = require("crypto");

var ALLOWED_VOICES = ["ar-EG-SalmaNeural", "ar-EG-ShakirNeural"];
var MAX_CHARS = 1500;
function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, function (c) {
    return { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c];
  });
}

function ssml(text, voice) {
  return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ar-EG'>" +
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

function edgeGecToken(trustedToken) {
  var ticks = BigInt(Date.now()) * 10000n + 116444736000000000n;
  ticks = ticks - (ticks % 3000000000n); // تقريب لأقرب 5 دقايق زي ما الخدمة بتطلب
  return crypto.createHash("sha256").update(ticks.toString() + trustedToken)
    .digest("hex").toUpperCase();
}

function edgeVoice(text, voice) {
  return new Promise(function (resolve, reject) {
    if (typeof WebSocket === "undefined") {
      return reject(new Error("WebSocket مش متاح في بيئة الخادم دي"));
    }
    var trustedToken = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    var url = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1" +
      "?TrustedClientToken=" + trustedToken +
      "&Sec-MS-GEC=" + edgeGecToken(trustedToken) +
      "&Sec-MS-GEC-Version=1-143.0.3650.75";
    var ws;
    try { ws = new WebSocket(url); } catch (e) { return reject(e); }
    var chunks = [];
    var done = false;
    var timer = setTimeout(function () { finish(new Error("خدمة الصوت اتأخرت وما ردتش")); }, 20000);
    function finish(err, buf) {
      if (done) return; done = true; clearTimeout(timer);
      try { ws.close(); } catch (e) {}
      if (err) reject(err); else resolve(buf);
    }
    ws.onopen = function () {
      var ts = new Date().toISOString();
      ws.send("X-Timestamp:" + ts + "\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" +
        JSON.stringify({ context: { synthesis: { audio: {
          metadataoptions: { sentenceBoundaryEnabled: false, wordBoundaryEnabled: false },
          outputFormat: "audio-24khz-48kbitrate-mono-mp3"
        } } } }));
      var id = crypto.randomUUID().replace(/-/g, "");
      ws.send("X-RequestId:" + id + "\r\nContent-Type:application/ssml+xml\r\n" +
        "X-Timestamp:" + ts + "Z\r\nPath:ssml\r\n\r\n" + ssml(text, voice));
    };
    ws.onmessage = function (event) {
      if (typeof event.data === "string") {
        if (event.data.indexOf("turn.end") !== -1) {
          var audio = Buffer.concat(chunks.map(function (c) {
            // كل إطار صوتي بيبدأ بترويسات نصية وبعدها سطر فاضي، الصوت بعدها
            var marker = c.indexOf("\r\n\r\n");
            return marker === -1 ? Buffer.alloc(0) : c.slice(marker + 4);
          }));
          if (audio.length) finish(null, audio);
          else finish(new Error("خدمة الصوت ما رجّعتش صوت"));
        }
        return;
      }
      var toBuffer = event.data && event.data.arrayBuffer
        ? event.data.arrayBuffer().then(function (ab) { return Buffer.from(ab); })
        : Promise.resolve(Buffer.from(event.data));
      toBuffer.then(function (buf) { chunks.push(buf); }).catch(function () {});
    };
    ws.onerror = function () { finish(new Error("ما قدرتش أوصل لخدمة صوت مايكروسوفت")); };
    ws.onclose = function () {
      if (!done && !chunks.length) finish(new Error("خدمة صوت مايكروسوفت قفلت الاتصال"));
    };
  });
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
    res.setHeader("X-Voice", voice); // ar-EG مصري أصلي من مايكروسوفت
    return res.status(200).send(audio);
  } catch (err) {
    return res.status(503).json({
      error: "الصوت العربي المصري الأصلي (ar-EG) مش متاح دلوقتي من خدمة مايكروسوفت. " +
        "صاحب الموقع يقدر يفعّله بمفتاح Azure Speech في متغيرات البيئة AZURE_SPEECH_KEY و AZURE_SPEECH_REGION."
    });
  }
};
