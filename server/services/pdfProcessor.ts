import fs from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { PITWALL_CONFIG } from '../config/gemini';
import type { DocumentRole } from '../../shared/types';

export interface DocumentPageBatch {
  batchIndex: number;
  totalBatches: number;
  role: DocumentRole;
  fileName: string;
  mimeType: string;
  startPage: number; // 1-based inclusive original page number
  endPage: number; // 1-based inclusive original page number
  totalDocumentPages: number;
  bytes: Uint8Array;
}

export interface PdfBatchPlanItem {
  batchIndex: number;
  totalBatches: number;
  startPage: number; // 1-based inclusive within this PDF
  endPage: number; // 1-based inclusive within this PDF
  totalDocumentPages: number;
}

/**
 * Inspects a PDF file on disk and returns its exact page count.
 * Rejects corrupt, empty, or password-protected PDFs with a clear actionable error.
 */
export async function inspectPdfPageCount(filePath: string): Promise<number> {
  const rawBytes = await fs.readFile(filePath);
  return inspectPdfPageCountFromBytes(rawBytes);
}

export async function inspectPdfPageCountFromBytes(rawBytes: Uint8Array): Promise<number> {
  try {
    const pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: false });
    const count = pdfDoc.getPageCount();
    if (count < 1) {
      throw Object.assign(new Error('PDF document contains 0 pages.'), {
        statusCode: 400,
        code: 'EMPTY_PDF',
      });
    }
    return count;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypted') || msg.toLowerCase().includes('password')) {
      throw Object.assign(
        new Error('This PDF is password-protected or encrypted. Remove the password and upload again.'),
        { statusCode: 400, code: 'ENCRYPTED_PDF' }
      );
    }
    if ((err as { code?: string })?.code === 'EMPTY_PDF') throw err;
    throw Object.assign(new Error(`Unable to read PDF structure: ${msg}`), {
      statusCode: 400,
      code: 'CORRUPT_PDF',
    });
  }
}

/**
 * Computes ordered 1-based page batch ranges without materialising PDF sub-documents in RAM.
 */
export function planPdfPageBatches(totalPages: number, pagesPerBatch = PITWALL_CONFIG.pdfBatchPages): PdfBatchPlanItem[] {
  const batchSize = Math.max(1, pagesPerBatch);
  const totalBatches = Math.ceil(totalPages / batchSize);
  const plan: PdfBatchPlanItem[] = [];
  for (let b = 0; b < totalBatches; b += 1) {
    const startPage = b * batchSize + 1;
    const endPage = Math.min(totalPages, startPage + batchSize - 1);
    plan.push({
      batchIndex: b,
      totalBatches,
      startPage,
      endPage,
      totalDocumentPages: totalPages,
    });
  }
  return plan;
}

/**
 * Extracts ONLY a single 1-based page range [startPage..endPage] from a PDF on disk.
 * Used during long-document analysis so large PDFs are never held as simultaneous base64 copies in memory.
 */
export async function extractPdfPageRangeFromFile(params: {
  filePath: string;
  startPage: number; // 1-based inclusive
  endPage: number; // 1-based inclusive
}): Promise<Uint8Array> {
  const rawBytes = await fs.readFile(params.filePath);
  const srcDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: false });
  const totalPages = srcDoc.getPageCount();
  const startZero = Math.max(0, params.startPage - 1);
  const endZero = Math.min(totalPages - 1, params.endPage - 1);

  const indices: number[] = [];
  for (let p = startZero; p <= endZero; p += 1) {
    indices.push(p);
  }
  const batchDoc = await PDFDocument.create();
  const copied = await batchDoc.copyPages(srcDoc, indices);
  for (const page of copied) {
    batchDoc.addPage(page);
  }
  return batchDoc.save();
}

/**
 * Splits a multi-page PDF of any length (e.g. 25, 45, 80+ pages — no arbitrary 20-page cap)
 * into ordered page-batch PDF buffers while preserving exact 1-based original page references.
 */
export async function splitPdfIntoPageBatches(params: {
  rawBytes: Uint8Array;
  role: DocumentRole;
  fileName: string;
  pagesPerBatch?: number;
}): Promise<DocumentPageBatch[]> {
  const pagesPerBatch = Math.max(1, params.pagesPerBatch ?? PITWALL_CONFIG.pdfBatchPages);
  const srcDoc = await PDFDocument.load(params.rawBytes, { ignoreEncryption: false });
  const totalPages = srcDoc.getPageCount();
  if (totalPages < 1) {
    throw Object.assign(new Error('PDF document contains 0 pages.'), {
      statusCode: 400,
      code: 'EMPTY_PDF',
    });
  }

  const totalBatches = Math.ceil(totalPages / pagesPerBatch);
  const batches: DocumentPageBatch[] = [];

  for (let b = 0; b < totalBatches; b += 1) {
    const startZero = b * pagesPerBatch;
    const endZero = Math.min(totalPages - 1, startZero + pagesPerBatch - 1);
    const indices: number[] = [];
    for (let p = startZero; p <= endZero; p += 1) {
      indices.push(p);
    }

    const batchDoc = await PDFDocument.create();
    const copied = await batchDoc.copyPages(srcDoc, indices);
    for (const page of copied) {
      batchDoc.addPage(page);
    }
    const batchBytes = await batchDoc.save();

    batches.push({
      batchIndex: b,
      totalBatches,
      role: params.role,
      fileName: params.fileName,
      mimeType: 'application/pdf',
      startPage: startZero + 1,
      endPage: endZero + 1,
      totalDocumentPages: totalPages,
      bytes: batchBytes,
    });
  }

  return batches;
}

/**
 * Splits a PDF file on disk into ordered PDF page batches.
 */
export async function splitPdfFileIntoPageBatches(params: {
  filePath: string;
  role: DocumentRole;
  fileName: string;
  pagesPerBatch?: number;
}): Promise<DocumentPageBatch[]> {
  const rawBytes = await fs.readFile(params.filePath);
  return splitPdfIntoPageBatches({
    rawBytes,
    role: params.role,
    fileName: params.fileName,
    pagesPerBatch: params.pagesPerBatch,
  });
}
