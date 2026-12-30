import { GoogleGenAI } from '@google/genai';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export function validateImageInput(base64Data: string, mimeType: string): {
  cleanBase64: string;
  mimeType: string;
} {
  const normMime = String(mimeType || '').toLowerCase().trim();
  if (!ALLOWED_IMAGE_MIMES.has(normMime)) {
    throw new Error('Unsupported image format. Please use JPG, PNG, or WebP.');
  }
  const cleanBase64 = String(base64Data || '').replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length > 15_000_000) {
    throw new Error('Image payload is empty or exceeds the 10MB limit.');
  }
  return { cleanBase64, mimeType: normMime };
}

export interface ExtractedReceiptItem {
  barcode: string;
  description: string;
  quantity: number;
  batchNumber: string;
  expirationDate: string;
}

export async function extractDeliveryReceiptItems(
  base64Data: string,
  mimeType: string
): Promise<ExtractedReceiptItem[]> {
  const { cleanBase64, mimeType: validMime } = validateImageInput(base64Data, mimeType);
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an accurate pharmacy and retail delivery receipt parser. Extract line items from delivery receipts, invoices, or packing lists strictly as printed. NEVER invent, guess, or auto-fill an expiration date if it is not printed on the document (return empty string ""). NEVER extract monetary prices or totals. Format printed expiration dates as YYYY-MM-DD (if only Month/Year is printed like 06/2027 or JUN 2027, use the last day of that month such as 2027-06-30). Batch/Lot number is optional; return empty string "" if absent.',
    input: [
      {
        type: 'image',
        mime_type: validMime,
        data: cleanBase64,
      },
      {
        type: 'text',
        text: 'Extract every product line item row from this delivery receipt or packing list image into JSON. Return barcode (UPC/EAN/item code if present, else ""), description, quantity (positive integer), batchNumber (optional, "" if not printed), and expirationDate (YYYY-MM-DD strictly if printed on the image, otherwise "").',
      },
    ],
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                barcode: { type: 'string', description: 'UPC, EAN, or barcode printed on the row.' },
                description: { type: 'string', description: 'Item name or product description.' },
                quantity: { type: 'integer', description: 'Received unit quantity.' },
                batchNumber: { type: 'string', description: 'Optional lot or batch number, empty string if absent.' },
                expirationDate: {
                  type: 'string',
                  description: 'Expiration date formatted YYYY-MM-DD ONLY if printed on the receipt, else empty string.',
                },
              },
              required: ['barcode', 'description', 'quantity', 'batchNumber', 'expirationDate'],
            },
          },
        },
        required: ['items'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response while reading the delivery receipt.');
  }

  const parsed = JSON.parse(text) as { items?: ExtractedReceiptItem[] };
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  return items.map((item) => ({
    barcode: String(item.barcode ?? '').trim(),
    description: String(item.description ?? '').trim(),
    quantity: Math.max(0, Math.round(Number(item.quantity) || 0)),
    batchNumber: String(item.batchNumber ?? '').trim(),
    expirationDate: /^\d{4}-\d{2}-\d{2}$/.test(String(item.expirationDate ?? '').trim())
      ? String(item.expirationDate).trim()
      : '',
  }));
}

export interface ExtractedPackagingInfo {
  expirationDate: string;
  batchNumber: string;
}

export async function extractPackagingBatchInfo(
  base64Data: string,
  mimeType: string
): Promise<ExtractedPackagingInfo> {
  const { cleanBase64, mimeType: validMime } = validateImageInput(base64Data, mimeType);
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You read ONLY the Expiration Date (EXP / Expiry / Best Before) and optional Lot/Batch Number (LOT / BATCH / BN) from pharmacy or retail product packaging. Ignore manufacturing dates (MFG / MFD) completely. NEVER guess an expiration date if it is not visible; return empty string "". Format valid expiration dates as YYYY-MM-DD (for Month/Year only, use the last day of that month).',
    input: [
      {
        type: 'image',
        mime_type: validMime,
        data: cleanBase64,
      },
      {
        type: 'text',
        text: 'Read ONLY the Expiration Date (YYYY-MM-DD, or "" if unreadable) and optional Lot/Batch Number ("" if absent) printed on this product packaging. Do not read manufacturing dates.',
      },
    ],
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          expirationDate: {
            type: 'string',
            description: 'Expiration date formatted YYYY-MM-DD, or empty string if not visible.',
          },
          batchNumber: {
            type: 'string',
            description: 'Lot or batch number if printed, otherwise empty string.',
          },
        },
        required: ['expirationDate', 'batchNumber'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response while reading the packaging photo.');
  }

  const parsed = JSON.parse(text) as Partial<ExtractedPackagingInfo>;
  const exp = String(parsed.expirationDate ?? '').trim();
  return {
    expirationDate: /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : '',
    batchNumber: String(parsed.batchNumber ?? '').trim(),
  };
}
