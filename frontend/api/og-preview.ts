/**
 * Vercel Edge Function — porta de `netlify/edge-functions/news-social-preview.ts`.
 *
 * `output: 'export'` no Next.js não roda `middleware.ts` (o Next ignora/erra o build com
 * middleware sob export estático) — por isso isso vive como uma Function independente do Next,
 * roteada via `vercel.json` (`rewrites` com `has` no header `user-agent`), do mesmo jeito que o
 * Netlify roteava para o Edge Function original: só crawlers de rede social batem aqui, o resto
 * do tráfego vai direto pro HTML estático.
 */
export const config = { runtime: 'edge' };

const SITE_ORIGIN = 'https://www.cdlpauloafonso.com';
const SITE_NAME = 'CDL Paulo Afonso';
const PROJECT_ID = 'sitecdl';
// Mesma chave pública já hardcoded em src/lib/firebase.ts — não é segredo (chave de cliente
// Firebase, restrita por regras do Firestore), mantida igual ao Netlify por consistência.
const API_KEY = 'AIzaSyD9NjTI1Z_QvvL0pqTtL7xdoP6uEb5HiE0';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function plainExcerpt(htmlOrText: string, maxLen: number): string {
  const t = htmlOrText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length <= maxLen) return t;
  return `${t.slice(0, Math.max(0, maxLen - 1)).trim()}…`;
}

function fieldString(fields: Record<string, { stringValue?: string; nullValue?: null }>, key: string): string {
  const f = fields[key];
  if (!f || f.nullValue != null) return '';
  return f.stringValue ?? '';
}

async function fetchNewsBySlug(slug: string): Promise<{
  title: string;
  excerpt: string;
  image: string | null;
} | null> {
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'news' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'slug' },
                    op: 'EQUAL',
                    value: { stringValue: slug },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'published' },
                    op: 'EQUAL',
                    value: { booleanValue: true },
                  },
                },
              ],
            },
          },
          limit: 1,
        },
      }),
    },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, { stringValue?: string; nullValue?: null }> } }>;
  const fields = rows[0]?.document?.fields;
  if (!fields) return null;
  const image = fieldString(fields, 'image');
  return {
    title: fieldString(fields, 'title'),
    excerpt: fieldString(fields, 'excerpt'),
    image: image || null,
  };
}

function buildPreviewHtml(slug: string, news: { title: string; excerpt: string; image: string | null }): string {
  const pageUrl = `${SITE_ORIGIN}/noticias/${encodeURIComponent(slug)}`;
  const description = plainExcerpt(news.excerpt || news.title, 160);
  const ogImage =
    news.image && (news.image.startsWith('http://') || news.image.startsWith('https://'))
      ? news.image
      : news.image
        ? `${SITE_ORIGIN}${news.image.startsWith('/') ? news.image : `/${news.image}`}`
        : `${SITE_ORIGIN}/logo-site.png`;
  const documentTitle = `${news.title} | ${SITE_NAME}`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(documentTitle)}</title>
<meta name="description" content="${escapeHtml(description)}"/>
<link rel="canonical" href="${escapeHtml(pageUrl)}"/>
<meta property="og:type" content="article"/>
<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}"/>
<meta property="og:locale" content="pt_BR"/>
<meta property="og:url" content="${escapeHtml(pageUrl)}"/>
<meta property="og:title" content="${escapeHtml(news.title)}"/>
<meta property="og:description" content="${escapeHtml(description)}"/>
<meta property="og:image" content="${escapeHtml(ogImage)}"/>
<meta property="og:image:secure_url" content="${escapeHtml(ogImage)}"/>
<meta property="og:image:alt" content="${escapeHtml(news.title)}"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${escapeHtml(news.title)}"/>
<meta name="twitter:description" content="${escapeHtml(description)}"/>
<meta name="twitter:image" content="${escapeHtml(ogImage)}"/>
</head>
<body>
<p><a href="${escapeHtml(pageUrl)}">${escapeHtml(news.title)}</a></p>
</body>
</html>`;
}

/** Fallback simples caso a notícia não seja encontrada — evita servir 500 pro crawler. */
function notFoundHtml(): string {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${escapeHtml(SITE_NAME)}</title></head><body></body></html>`;
}

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const slug = decodeURIComponent(url.searchParams.get('slug') ?? '').trim();

  if (!slug || slug === 'ver') {
    return new Response(notFoundHtml(), { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }

  try {
    const news = await fetchNewsBySlug(slug);
    if (!news?.title) {
      return new Response(notFoundHtml(), { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }

    return new Response(buildPreviewHtml(slug, news), {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300, s-maxage=600',
      },
    });
  } catch {
    return new Response(notFoundHtml(), { status: 502, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
}
