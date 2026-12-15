// شارح المنهج — دالة الشرح على Vercel
// المفتاح بييجي من متغيرات البيئة GEMINI_API_KEY أو GROQ_API_KEY بس، وممنوع يتحط أي مفتاح حقيقي في الكود.

var MAX_TEXT = 12000;      // أقصى طول لنص الدرس / نص الـPDF، عشان ما نستهلكش حدود الخدمة على الفاضي
var MAX_LESSON = 200;
var MAX_QUESTION = 1000;
var MAX_CONTEXT = 6000;
function clean(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function buildPrompt(body) {
  var lesson = clean(body.lesson, MAX_LESSON);
  var subject = clean(body.subject, 80);
  var year = clean(body.year, 40);
  var who = [subject && ("المادة: " + subject), year && ("السنة الدراسية: " + year)]
    .filter(Boolean).join("، ");

  if (body.mode === "followup") {
    return [
      "انت مدرّس مصري صبور بيشرح لطالب مصري بالمصري البسيط الواضح، من غير فصحى تقيلة.",
      who ? ("بيانات الطالب: " + who + ".") : "",
      lesson ? ("الدرس: " + lesson + ".") : "",
      "الشرح اللي اتقال للطالب قبل كده:",
      clean(body.context, MAX_CONTEXT),
      "",
      "سؤال الطالب: " + clean(body.question, MAX_QUESTION),
      "",
      "جاوب على سؤاله بس بالمصري البسيط، بمثال صغير لو يساعد، وفي آخر الإجابة اسأله سؤال قصير تتأكد بيه إنه فهم.",
      "لو السؤال بره الدرس أو المنهج، قوله بصراحة ورجّعه للدرس. ما تخترعش معلومات مش متأكد منها."
    ].filter(Boolean).join("\n");
  }

  var text = clean(body.text, MAX_TEXT);
  return [
    "انت مدرّس مصري صبور بيشرح لطالب مصري بالمصري البسيط الواضح، من غير فصحى تقيلة، وبأمثلة من الحياة اليومية في مصر.",
    who ? ("بيانات الطالب: " + who + ".") : "",
    lesson ? ("اسم الدرس أو الحتة المطلوب شرحها: " + lesson + ".") : "",
    text
      ? "نص الدرس اللي الطالب بعته (من PDF أو ملزوق)، اشرح من النص ده نفسه وما تزودش حقائق من براه إلا للتوضيح البسيط:\n\"\"\"\n" + text + "\n\"\"\""
      : "الطالب ما بعتش نص، اشرح الدرس من منهج السنة الدراسية المذكورة لو موجودة، ولو الدرس مش واضح قوله يحدد المادة والسنة.",
    "",
    "اكتب الشرح بالترتيب ده وبعناوين بنفس الصيغة:",
    "## الفكرة ببساطة",
    "## الشرح خطوة خطوة",
    "## أمثلة محلولة",
    "## خلاصة للحفظ",
    "## أسئلة تدريب بإجاباتها",
    "",
    "خلي كل جزء واضح ومش طويل زيادة، والأسئلة 3 على الأقل وإجابة كل سؤال تحته على طول.",
    "لو النص ناقص أو مش مفهوم، قوله بصراحة إيه الناقص بدل ما تخترع شرح من عندك."
  ].filter(Boolean).join("\n");
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "الطريقة دي مش مسموحة، ابعت طلب الشرح من التطبيق." });
  }

  var geminiKey = process.env.GEMINI_API_KEY;
  var groqKey = process.env.GROQ_API_KEY;
  if (!geminiKey && !groqKey) {
    return res.status(503).json({
      error: "خدمة الشرح لسه مش مفعّلة على الموقع. صاحب الموقع محتاج يحط مفتاح خدمة الذكاء الاصطناعي في إعدادات الموقع الأول، وبعدها الشرح هيشتغل على طول."
    });
  }

  var body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  var lesson = clean(body.lesson, MAX_LESSON);
  var text = clean(body.text, MAX_TEXT);
  var question = clean(body.question, MAX_QUESTION);
  if (body.mode === "followup" ? !question : (!lesson && !text)) {
    return res.status(400).json({ error: "اكتب اسم الدرس، أو ارفع PDF، أو الزق نص الدرس الأول." });
  }

  var prompt = buildPrompt(body);
  try {
    var response;
    if (geminiKey) {
      var model = process.env.GEMINI_MODEL || "gemini-flash-latest";
      response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" +
          encodeURIComponent(model) + ":generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 4096 }
          })
        }
      );
    } else {
      response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + groqKey },
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.4,
          max_tokens: 4096
        })
      });
    }
    var data = await response.json().catch(function () { return null; });
    if (!response.ok) {
      if (response.status === 429) {
        return res.status(429).json({
          error: "حدود خدمة الذكاء الاصطناعي المجانية خلصت دلوقتي. الدروس المحفوظة عندك لسه شغالة، وجرّب شرح جديد بعد شوية."
        });
      }
      var detail = data && data.error && data.error.message;
      return res.status(502).json({
        error: "خدمة الشرح ردت بخطأ" + (detail ? " (" + detail + ")" : "") +
          ". اتأكد إن مفتاح خدمة الشرح سليم وإن النموذج متاح، وجرّب تاني."
      });
    }
    var explanation = "";
    if (geminiKey) {
      var parts = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts || [];
      explanation = parts.map(function (p) { return p.text || ""; }).join("").trim();
    } else if (data && data.choices && data.choices[0] && data.choices[0].message) {
      explanation = String(data.choices[0].message.content || "").trim();
    }
    if (!explanation) {
      return res.status(502).json({ error: "خدمة الشرح ما رجّعتش شرح المرة دي، جرّب تاني أو حدّد الدرس أكتر." });
    }
    return res.status(200).json({ explanation: explanation });
  } catch (err) {
    return res.status(502).json({ error: "ما قدرتش أوصل لخدمة الشرح دلوقتي، اتأكد من النت وجرّب تاني." });
  }
};
