// Firebase AI Logic（Gemini Developer API）。輸出格式與規格書 §8 相同，並在前端再驗證一次。
import { CONFIG, CATEGORIES, COLORS, DOCUMENT_CATEGORY } from '../../config.js';
import { getFirebase } from './firebaseApp.js';

let modelPromise = null;

function model() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const { sdk, app } = await getFirebase();
      const ai = sdk.getAI(app, { backend: new sdk.GoogleAIBackend() });
      return sdk.getGenerativeModel(ai, {
        model: CONFIG.GEMINI_MODEL,
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      });
    })();
  }
  return modelPromise;
}

const RULES = `只回傳一個 JSON 物件，不要任何其他文字。欄位：
- category：只能是 ${CATEGORIES.join('、')} 其中之一
- color：物品主要顏色，只能是 ${COLORS.join('、')} 其中之一
- brand：看得出的品牌，看不出來就給空字串
- publicDesc：30 字以內的繁體中文公開描述，只寫類別、顏色、大小等一般特徵；不可寫出姓名、學號、卡號，也不可寫出能證明失主身分的細節
- keywords：最多 6 個繁體中文名詞關鍵字（例如：保溫瓶、貼紙、摺疊傘）
- isDocument：是證件（學生證、身分證、悠遊卡等）就填 true`;

function normalize(raw, withHidden) {
  const category = CATEGORIES.includes(raw.category) ? raw.category : '其他';
  const color = COLORS.includes(String(raw.color || '').replace('色', '')) ? String(raw.color).replace('色', '') : '其他';
  const out = {
    category,
    color,
    brand: String(raw.brand || '').slice(0, 30),
    publicDesc: String(raw.publicDesc || '').slice(0, 40),
    keywords: (Array.isArray(raw.keywords) ? raw.keywords : []).map(String).slice(0, 6),
    isDocument: category === DOCUMENT_CATEGORY || raw.isDocument === true,
  };
  if (withHidden) out.hiddenFeatures = (Array.isArray(raw.hiddenFeatures) ? raw.hiddenFeatures : []).map(String).slice(0, 5);
  return out;
}

async function ask(parts, withHidden) {
  const m = await model();
  const result = await m.generateContent(parts);
  const text = result.response.text().replace(/^```(json)?|```$/g, '').trim();
  return normalize(JSON.parse(text), withHidden);
}

export const firebaseAi = {
  // 照片 → 標籤（含隱藏特徵）
  async analyzePhoto(photoDataUrl) {
    if (!navigator.onLine) throw new Error('目前離線');
    const [meta, data] = photoDataUrl.split(',');
    const mimeType = (meta.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
    const prompt = `你是校園失物招領系統的物品辨識助手。請辨識照片中的失物。
${RULES}
- hiddenFeatures：最多 5 個「只有失主才知道」的細節，例如貼紙圖案、刻字、吊飾、刮痕、內容物；沒有就給空陣列。`;
    return ask([prompt, { inlineData: { mimeType, data } }], true);
  },
  // 協尋文字 → 標籤
  async parseText(text) {
    if (!navigator.onLine) throw new Error('目前離線');
    const prompt = `你是校園失物招領系統的協尋助手。以下是遺失者描述遺失物品的文字，請整理成標籤。
${RULES}
遺失者描述：「${text.slice(0, 300)}」`;
    return ask([prompt], false);
  },
};
