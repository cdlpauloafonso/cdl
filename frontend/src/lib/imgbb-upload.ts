import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import { getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';

const MAX_DIM = 1600;
const JPEG_QUALITY = 0.75;

/** Comprime imagem no navegador antes do upload (hero/carrossel costuma ser grande). */
export async function compressAdminImage(
  input: File,
  maxDim = MAX_DIM,
  quality = JPEG_QUALITY,
): Promise<Blob | File> {
  try {
    const bitmap = await createImageBitmap(input);
    const { width, height } = bitmap;
    let w = width;
    let h = height;
    if (width > maxDim || height > maxDim) {
      const r = Math.min(maxDim / width, maxDim / height);
      w = Math.round(width * r);
      h = Math.round(height * r);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return input;
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
    });
    return blob && blob.size > 0 ? blob : input;
  } catch {
    return new Promise<Blob | File>((resolve) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const r = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * r);
          h = Math.round(h * r);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(input);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => resolve(blob && blob.size > 0 ? blob : input),
          'image/jpeg',
          quality,
        );
      };
      img.onerror = () => resolve(input);
      img.src = URL.createObjectURL(input);
    });
  }
}

function getImgbbApiKey(): string {
  const key = process.env.NEXT_PUBLIC_IMGBB_KEY?.trim() ?? '';
  if (!key || key.includes('NEXT_PUBLIC_IMGBB_KEY')) return '';
  return key;
}

async function uploadViaImgbb(file: File, apiKey: string): Promise<string> {
  const compressed = await compressAdminImage(file);
  const form = new FormData();
  if (compressed instanceof Blob && !(compressed instanceof File)) {
    form.append(
      'image',
      compressed,
      `${(file.name.replace(/\.[^/.]+$/, '') || 'image')}.jpg`,
    );
  } else {
    form.append('image', compressed as File);
  }

  const res = await fetch(
    `https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`,
    { method: 'POST', body: form },
  );
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: { url?: string; display_url?: string };
    error?: { message?: string };
  };

  const url = data.data?.display_url || data.data?.url;
  if (!res.ok || !data.success || !url) {
    throw new Error(data.error?.message || 'Falha ao enviar imagem para o ImgBB.');
  }
  return url;
}

/** Fallback: upload local na API Express (`/api/upload`) quando ImgBB não está configurado. */
async function uploadViaApi(file: File): Promise<string> {
  if (!isApiConfiguredForClient()) {
    throw new Error(
      'Chave ImgBB ausente e API não configurada. Defina NEXT_PUBLIC_IMGBB_KEY no ambiente de build (Vercel/Netlify/.env.local) e faça um novo deploy.',
    );
  }

  const user = await waitForFirebaseAuthUser();
  if (!user) {
    throw new Error('Sessão administrativa expirada. Faça login novamente.');
  }

  const compressed = await compressAdminImage(file);
  const form = new FormData();
  if (compressed instanceof Blob && !(compressed instanceof File)) {
    form.append(
      'file',
      compressed,
      `${(file.name.replace(/\.[^/.]+$/, '') || 'image')}.jpg`,
    );
  } else {
    form.append('file', compressed as File);
  }

  const idToken = await user.getIdToken();
  const res = await fetch(`${getApiBaseUrl()}/api/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
    body: form,
    cache: 'no-store',
  });

  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Falha ao enviar imagem pela API.');
  }

  if (data.url.startsWith('http')) return data.url;
  return `${getApiBaseUrl()}${data.url.startsWith('/') ? '' : '/'}${data.url}`;
}

/**
 * Envia imagem do admin: ImgBB (se `NEXT_PUBLIC_IMGBB_KEY`) ou API `/api/upload`.
 * Retorna URL pública absoluta para gravar no Firestore.
 */
export async function uploadAdminImage(file: File): Promise<string> {
  const apiKey = getImgbbApiKey();
  if (apiKey) {
    return uploadViaImgbb(file, apiKey);
  }
  return uploadViaApi(file);
}
