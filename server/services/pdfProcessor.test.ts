import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { inspectPdfPageCountFromBytes, splitPdfIntoPageBatches } from './pdfProcessor';

async function createSyntheticPdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Pit Wall Synthetic Page ${i + 1} of ${pageCount}`, { x: 40, y: 520, size: 14 });
  }
  return doc.save();
}

test('processes 25-page PDF completely in ordered batches with zero silent truncation', async () => {
  const pdfBytes = await createSyntheticPdf(25);
  const count = await inspectPdfPageCountFromBytes(pdfBytes);
  assert.equal(count, 25);

  const batches = await splitPdfIntoPageBatches({
    rawBytes: pdfBytes,
    role: 'answer_sheet',
    fileName: 'synthetic-25p.pdf',
    pagesPerBatch: 8,
  });

  assert.equal(batches.length, 4);
  assert.deepEqual(
    batches.map((b) => [b.startPage, b.endPage]),
    [
      [1, 8],
      [9, 16],
      [17, 24],
      [25, 25],
    ]
  );

  let reconstructedTotal = 0;
  for (const batch of batches) {
    const batchDoc = await PDFDocument.load(batch.bytes);
    const expected = batch.endPage - batch.startPage + 1;
    assert.equal(batchDoc.getPageCount(), expected);
    reconstructedTotal += batchDoc.getPageCount();
  }
  assert.equal(reconstructedTotal, 25);
});

test('processes 45-page PDF completely without hitting any arbitrary 20-page limit', async () => {
  const pdfBytes = await createSyntheticPdf(45);
  const batches = await splitPdfIntoPageBatches({
    rawBytes: pdfBytes,
    role: 'answer_sheet',
    fileName: 'synthetic-45p.pdf',
    pagesPerBatch: 10,
  });

  assert.equal(batches.length, 5);
  assert.equal(batches[0].startPage, 1);
  assert.equal(batches[4].endPage, 45);
  assert.equal(batches[4].totalDocumentPages, 45);
});

test('rejects invalid/corrupt PDF bytes honestly with CORRUPT_PDF error', async () => {
  const fakeBytes = new TextEncoder().encode('not actually a pdf file');
  await assert.rejects(
    () => inspectPdfPageCountFromBytes(fakeBytes),
    (err: unknown) => (err as { code?: string })?.code === 'CORRUPT_PDF'
  );
});
