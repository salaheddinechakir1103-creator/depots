import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface OcrExtractedItem {
  productName: string;
  reference: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  confidence: number;
  warning?: string;
}

export interface OcrExtractionResult {
  documentType: 'Facture' | 'Bon de livraison' | 'Bon de commande' | 'Reçu' | 'Autre';
  supplierName: string;
  customerName: string;
  invoiceNumber: string;
  documentDate: string;
  items: OcrExtractedItem[];
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  overallConfidence: number;
  warnings: string[];
  notes: string;
}

const ocrSchema = {
  type: 'object',
  properties: {
    documentType: {
      type: 'string',
      description: "Type du document: Facture, Bon de livraison, Bon de commande, Reçu, ou Autre",
    },
    supplierName: { type: 'string', description: 'Nom du fournisseur / émetteur si présent' },
    customerName: { type: 'string', description: 'Nom du client / destinataire si présent' },
    invoiceNumber: { type: 'string', description: 'Numéro de facture, BL ou bon de commande' },
    documentDate: { type: 'string', description: 'Date du document au format YYYY-MM-DD si possible' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          productName: { type: 'string' },
          reference: { type: 'string' },
          quantity: { type: 'number' },
          unitPrice: { type: 'number' },
          totalPrice: { type: 'number' },
          confidence: { type: 'number', description: 'Score de confiance entre 0 et 1' },
          warning: { type: 'string' },
        },
        required: ['productName', 'reference', 'quantity', 'unitPrice', 'totalPrice', 'confidence'],
      },
    },
    discountAmount: { type: 'number' },
    taxRate: { type: 'number', description: 'Taux de TVA en pourcentage (ex: 20)' },
    taxAmount: { type: 'number' },
    grandTotal: { type: 'number' },
    overallConfidence: { type: 'number', description: 'Confiance globale entre 0 et 1' },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
    notes: { type: 'string' },
  },
  required: [
    'documentType',
    'supplierName',
    'customerName',
    'invoiceNumber',
    'documentDate',
    'items',
    'discountAmount',
    'taxRate',
    'taxAmount',
    'grandTotal',
    'overallConfidence',
    'warnings',
    'notes',
  ],
};

export async function analyzeDocumentWithGemini(
  fileBuffer: Buffer,
  mimeType: string,
): Promise<OcrExtractionResult> {
  if (!process.env['GEMINI_API_KEY']) {
    throw new Error('Clé API Gemini non configurée sur le serveur (GEMINI_API_KEY).');
  }

  const base64Data = fileBuffer.toString('base64');
  const inputBlockType = mimeType === 'application/pdf' ? 'document' : 'image';

  const promptText = `Analyse attentivement ce document commercial (facture, bon de livraison, bon de commande ou reçu, souvent en français ou arabe/français avec devise MAD / DH).
Extrais toutes les informations structurées demandées avec une grande précision :
- Type de document ('Facture', 'Bon de livraison', 'Bon de commande', 'Reçu', ou 'Autre')
- Nom du fournisseur et nom du client
- Numéro de document et date (convertis la date au format YYYY-MM-DD ; si incertain, ajoute un avertissement dans warnings)
- Toutes les lignes d'articles : désignation (productName), référence/SKU (reference, vide si absente), quantité, prix unitaire HT ou TTC, total ligne, niveau de confiance (0 à 1), et avertissement éventuel si un chiffre est flou ou incohérent
- Remise globale, taux de TVA (par défaut 20 si TVA marocaine standard indiquée), montant TVA et Total TTC (grandTotal).
Signale explicitement toute zone illisible, rature ou incohérence de calcul (ex: somme des lignes != total) dans le tableau warnings.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction:
      'Tu es un expert comptable et OCR spécialisé dans les factures et bons de livraison de grossistes au Maroc (devise MAD). Retourne uniquement un JSON strictement conforme au schéma.',
    input: [
      {
        type: inputBlockType,
        mime_type: mimeType,
        data: base64Data,
      },
      {
        type: 'text',
        text: promptText,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ocrSchema,
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Gemini Vision n'a retourné aucune donnée exploitable.");
  }

  const parsed = JSON.parse(rawText) as OcrExtractionResult;
  return {
    documentType: parsed.documentType || 'Facture',
    supplierName: parsed.supplierName || '',
    customerName: parsed.customerName || '',
    invoiceNumber: parsed.invoiceNumber || '',
    documentDate: parsed.documentDate || new Date().toISOString().slice(0, 10),
    items: Array.isArray(parsed.items) ? parsed.items : [],
    discountAmount: Number(parsed.discountAmount || 0),
    taxRate: Number(parsed.taxRate ?? 20),
    taxAmount: Number(parsed.taxAmount || 0),
    grandTotal: Number(parsed.grandTotal || 0),
    overallConfidence: Number(parsed.overallConfidence ?? 0.8),
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
    notes: parsed.notes || '',
  };
}
