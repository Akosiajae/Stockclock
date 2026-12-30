import type {
  Batch,
  BatchRecordStatus,
  BootstrapPayload,
  Product,
  ProductCategory,
  RgPolicyEntry,
  RgPolicyMeta,
  StoreSettings,
} from './types.ts';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : `Request failed (${response.status})`
    );
  }
  return data as T;
}

export const api = {
  bootstrap(): Promise<BootstrapPayload> {
    return requestJson<BootstrapPayload>('/api/bootstrap');
  },

  createProduct(payload: {
    name: string;
    barcode?: string;
    sku: string;
    category: ProductCategory;
    brand?: string;
    supplier?: string;
    notes?: string;
    initialBatch?: {
      batchNumber?: string;
      quantity: number;
      expirationDate: string;
      pullOutLeadDays: number;
      locationNote?: string;
    };
  }): Promise<Product> {
    return requestJson<Product>('/api/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateProduct(
    id: string,
    payload: {
      name: string;
      barcode?: string;
      sku: string;
      category: ProductCategory;
      brand?: string;
      supplier?: string;
      notes?: string;
    }
  ): Promise<Product> {
    return requestJson<Product>(`/api/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteProduct(id: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  createBatch(
    productId: string,
    payload: {
      batchNumber?: string;
      quantity: number;
      expirationDate: string;
      pullOutLeadDays: number;
      status?: BatchRecordStatus;
      locationNote?: string;
    }
  ): Promise<Batch> {
    return requestJson<Batch>(`/api/products/${encodeURIComponent(productId)}/batches`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateBatch(
    batchId: string,
    payload: Partial<{
      batchNumber: string;
      quantity: number;
      expirationDate: string;
      pullOutLeadDays: number;
      status: BatchRecordStatus;
      locationNote: string;
    }>
  ): Promise<Batch> {
    return requestJson<Batch>(`/api/batches/${encodeURIComponent(batchId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  pullBatch(batchId: string, note?: string): Promise<Batch> {
    return requestJson<Batch>(`/api/batches/${encodeURIComponent(batchId)}/pull`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },

  deleteBatch(batchId: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/batches/${encodeURIComponent(batchId)}`, {
      method: 'DELETE',
    });
  },

  updateSettings(payload: Partial<StoreSettings>): Promise<StoreSettings> {
    return requestJson<StoreSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  uploadRgPolicy(filename: string, contentBase64: string): Promise<{
    meta: RgPolicyMeta;
    entries: RgPolicyEntry[];
  }> {
    return requestJson('/api/rg-policy/upload', {
      method: 'POST',
      body: JSON.stringify({ filename, contentBase64 }),
    });
  },

  resetRgPolicy(): Promise<{ meta: RgPolicyMeta; entries: RgPolicyEntry[] }> {
    return requestJson('/api/rg-policy/reset', {
      method: 'POST',
    });
  },

  scanReceiptImage(imageBase64: string, mimeType: string): Promise<{
    items: Array<{
      barcode: string;
      description: string;
      quantity: number;
      batchNumber: string;
      expirationDate: string;
    }>;
  }> {
    return requestJson('/api/ai/scan-receipt', {
      method: 'POST',
      body: JSON.stringify({ imageBase64, mimeType }),
    });
  },

  scanPackagingImage(imageBase64: string, mimeType: string): Promise<{
    expirationDate: string;
    batchNumber: string;
  }> {
    return requestJson('/api/ai/scan-packaging', {
      method: 'POST',
      body: JSON.stringify({ imageBase64, mimeType }),
    });
  },
};

declare global {
  interface Window {
    stockclockDesktop?: {
      platform: string;
      sendNativeNotification: (title: string, body: string) => Promise<boolean>;
    };
  }
}

export async function triggerDesktopNotification(title: string, body: string): Promise<void> {
  // 1. Electron Windows native bridge if running inside Electron shell
  if (window.stockclockDesktop?.sendNativeNotification) {
    try {
      await window.stockclockDesktop.sendNativeNotification(title, body);
      return;
    } catch {
      // fall through to Web Notification API
    }
  }

  // 2. Standard browser Notification API (Windows Action Center when granted)
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'granted') {
        new Notification(title, { body });
      } else if (Notification.permission === 'default') {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          new Notification(title, { body });
        }
      }
    } catch {
      // In-app Windows glassmorphic toast stack always displays visibly alongside this
    }
  }
}
