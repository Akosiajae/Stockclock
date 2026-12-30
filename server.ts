import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {
  createBatch,
  createProduct,
  deleteBatch,
  deleteProduct,
  getBootstrapData,
  getDb,
  pullBatchFromShelf,
  resetRgPolicyCatalog,
  saveRgPolicyCatalog,
  updateBatch,
  updateProduct,
  updateStoreSettings,
} from './server/db.ts';
import {
  extractDeliveryReceiptItems,
  extractPackagingBatchInfo,
} from './server/gemini.ts';
import { parseCsvRows, parsePolicyTable } from './src/utils/rgPolicyParser.ts';

const PORT = Number(process.env.PORT) || 3000;

async function parseUploadedRgPolicy(filename: string, base64Content: string, defaultLeadDays: number) {
  const lower = filename.toLowerCase();
  const cleanB64 = String(base64Content || '').replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanB64, 'base64');

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error('RG Policy file exceeds 10MB limit.');
  }

  let matrix: string[][] = [];

  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const csvText = buffer.toString('utf8');
    matrix = parseCsvRows(csvText);
  } else if (lower.endsWith('.xlsx')) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      throw new Error('No worksheet found inside the uploaded Excel file.');
    }
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      const count = row.cellCount;
      for (let c = 1; c <= count; c++) {
        const val = row.getCell(c).text ?? row.getCell(c).value ?? '';
        cells.push(String(val).trim());
      }
      if (cells.some((c) => c.length > 0)) {
        matrix.push(cells);
      }
    });
  } else {
    throw new Error('Unsupported file type. Please upload an .xlsx or .csv file.');
  }

  const entries = parsePolicyTable(matrix, defaultLeadDays);
  if (entries.length === 0) {
    throw new Error(
      'Could not detect any policy rows. Ensure the file has headers like SKU, Description, Barcode, and Return Policy.'
    );
  }
  return entries;
}

async function startServer() {
  // Initialize SQLite database before accepting requests
  getDb();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Bootstrap all persisted local SQLite state
  app.get('/api/bootstrap', (_req, res) => {
    try {
      res.json(getBootstrapData());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load database.' });
    }
  });

  // Products CRUD
  app.post('/api/products', (req, res) => {
    try {
      const created = createProduct(req.body ?? {});
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create product.' });
    }
  });

  app.put('/api/products/:id', (req, res) => {
    try {
      const updated = updateProduct(req.params.id, req.body ?? {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update product.' });
    }
  });

  app.delete('/api/products/:id', (req, res) => {
    try {
      deleteProduct(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Failed to delete product.' });
    }
  });

  // Batches CRUD & Pull from Shelf
  app.post('/api/products/:productId/batches', (req, res) => {
    try {
      const created = createBatch(req.params.productId, req.body ?? {});
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add batch.' });
    }
  });

  app.put('/api/batches/:id', (req, res) => {
    try {
      const updated = updateBatch(req.params.id, req.body ?? {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update batch.' });
    }
  });

  app.post('/api/batches/:id/pull', (req, res) => {
    try {
      const pulled = pullBatchFromShelf(req.params.id, req.body?.note);
      res.json(pulled);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to pull batch from shelf.' });
    }
  });

  app.delete('/api/batches/:id', (req, res) => {
    try {
      deleteBatch(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Failed to delete batch.' });
    }
  });

  // Store Settings
  app.put('/api/settings', (req, res) => {
    try {
      const updated = updateStoreSettings(req.body ?? {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update settings.' });
    }
  });

  // RG Policy Upload & Reset
  app.post('/api/rg-policy/upload', async (req, res) => {
    try {
      const filename = String(req.body?.filename ?? '').trim();
      const contentBase64 = String(req.body?.contentBase64 ?? '');
      if (!filename || !contentBase64) {
        res.status(400).json({ error: 'Filename and file content are required.' });
        return;
      }
      const { settings } = getBootstrapData();
      const entries = await parseUploadedRgPolicy(filename, contentBase64, settings.defaultPullOutLeadDays);
      const saved = saveRgPolicyCatalog(filename, entries, false);
      res.json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse RG Policy file.' });
    }
  });

  app.post('/api/rg-policy/reset', (_req, res) => {
    try {
      const reset = resetRgPolicyCatalog();
      res.json(reset);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset RG Policy.' });
    }
  });

  // Gemini Vision AI: Delivery Receipt Table Extraction
  app.post('/api/ai/scan-receipt', async (req, res) => {
    try {
      const imageBase64 = String(req.body?.imageBase64 ?? '');
      const mimeType = String(req.body?.mimeType ?? 'image/jpeg');
      const items = await extractDeliveryReceiptItems(imageBase64, mimeType);
      res.json({ items });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to scan delivery receipt image.';
      res.status(500).json({ error: message });
    }
  });

  // Gemini Vision AI: Packaging Expiration Date + Optional Batch # Extraction ONLY
  app.post('/api/ai/scan-packaging', async (req, res) => {
    try {
      const imageBase64 = String(req.body?.imageBase64 ?? '');
      const mimeType = String(req.body?.mimeType ?? 'image/jpeg');
      const info = await extractPackagingBatchInfo(imageBase64, mimeType);
      res.json(info);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to scan packaging expiration label.';
      res.status(500).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockClock server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
