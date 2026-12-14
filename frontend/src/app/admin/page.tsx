'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { listAssociadosForAdmin } from '@/lib/associates-admin-api';
import {
  getNewsDashboardStats,
  listCarouselSlides,
  listAgendamentos,
  listCampaigns,
  listBeneficiosParceiros,
  listNews,
  listTopNewsByViews,
  type Agendamento,
  type Associado,
  type Campaign,
  type NewsItemFirestore,
} from '@/lib/firestore';
import { decodeEventDateTime } from '@/lib/event-datetime';
import { parseInscriptionWebCountField } from '@/lib/inscription-limit';

/** Converte Timestamp/Date/ISO/{seconds} em ms (0 se inválido). */
function toMillis(v: unknown): number {
  if (!v) return 0;
  if (typeof v === 'string') return Date.parse(v) || 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object') {
    const o = v as { toMillis?: () => number; seconds?: number };
    if (typeof o.toMillis === 'function') return o.toMillis();
    if (typeof o.seconds === 'number') return o.seconds * 1000;
  }
  return 0;
}

type DashExtras = {
  carouselAtivos: number;
  carouselTotal: number;
  mensagensNaoLidas: number;
  noticiasRecentes: NewsItemFirestore[];
  noticiasMaisVistas: { id: string; title: string; viewCount?: number; published: boolean }[];
  eventos: Campaign[];
  associadosRecentes: Associado[];
};
import { getEffectiveRegistration, isEventInscriptionOpen } from '@/lib/event-registration-fields';
import { formatEventDateForDisplay } from '@/lib/event-datetime';

const EMPTY_EXTRAS: DashExtras = {
  carouselAtivos: 0,
  carouselTotal: 0,
  mensagensNaoLidas: 0,
  noticiasRecentes: [],
  noticiasMaisVistas: [],
  eventos: [],
  associadosRecentes: [],
};

const MONO_CLS = '[font-family:var(--font-geist-mono),ui-monospace,monospace]';

/** Barras horizontais simples (valores reais; largura relativa ao maior). */
function BarList({ items, tone }: { items: { key: string; label: string; value: number; href: string }[]; tone: 'cobalto' | 'menta' }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.map((i, idx) => (
        <li key={i.key}>
          <Link href={i.href} className="group block">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate text-neutral-700 group-hover:text-cobalto">
                <span className={`${MONO_CLS} mr-2 text-[11px] text-neutral-400`}>{String(idx + 1).padStart(2, '0')}</span>
                {i.label}
              </span>
              <span className={`${MONO_CLS} shrink-0 text-neutral-950`}>{i.value.toLocaleString('pt-BR')}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gelo">
              <div
                className={`h-full rounded-full ${tone === 'cobalto' ? 'bg-cobalto' : 'bg-menta'}`}
                style={{ width: `${Math.max(4, Math.round((i.value / max) * 100))}%` }}
              />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<{
    pages: number;
    directors: number;
    parceiros: number;
    news: number;
    newsViews: number;
    messages: number;
    associates: number;
    emNegociacao: number;
  } | null>(null);
  const [proximosAgendamentos, setProximosAgendamentos] = useState<Agendamento[]>([]);
  const [proximosAniversarios, setProximosAniversarios] = useState<{ nome: string; empresa: string; data: string; foto?: string }[]>([]);
  const [associadosBusca, setAssociadosBusca] = useState<Associado[]>([]);
  const [buscaAssociado, setBuscaAssociado] = useState('');
  const [selectedAssociado, setSelectedAssociado] = useState<Associado | null>(null);
  const [eventosInscricaoAberta, setEventosInscricaoAberta] = useState<Campaign[]>([]);
  const [abaLista, setAbaLista] = useState<'eventos' | 'auditorio'>('eventos');
  const [extras, setExtras] = useState<DashExtras | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('cdl_admin_token');
    if (!token) return;

    // Páginas (carrossel) e notícias usam Firestore
    const carouselPromise = listCarouselSlides()
      .then((items) => ({ total: items.length, ativos: items.filter((i) => i.enabled !== false).length }))
      .catch(() => ({ total: 0, ativos: 0 }));
    const pagesPromise = carouselPromise.then((c) => c.total);
    // Recentes: orderBy(publishedAt) + limit(5). Mais vistas: orderBy(viewCount) + limit(5).
    const noticiasRecentesPromise = listNews(false, 5).catch(() => [] as NewsItemFirestore[]);
    const maisVistasPromise = listTopNewsByViews(5).catch(() => [] as DashExtras['noticiasMaisVistas']);
    // Agregação (~1 leitura) em vez de baixar até 500 docs de notícias.
    const newsPromise = getNewsDashboardStats().catch(() => ({ count: 0, totalViews: 0 }));

    // Próximos agendamentos do auditório
    const agendamentosPromise = listAgendamentos()
      .then((agendamentos) => {
        // Filtrar apenas agendamentos futuros e ordenar por data
        const agora = new Date();
        const futuros = agendamentos
          .filter(agg => new Date(agg.start) > agora)
          .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
          .slice(0, 5); // Pegar os 5 próximos
        return futuros;
      })
      .catch(() => []);

    // Mesma regra da lista de associados (statusResumo): sem campo status conta como ativo
    const associadosPromise = listAssociadosForAdmin()
      .then((associados) => {
        setAssociadosBusca(associados);
        // Já carregados para a busca: ordenação no cliente, sem leitura extra.
        const recentes = [...associados].sort((a, b) => toMillis(b.created_at) - toMillis(a.created_at)).slice(0, 5);
        setExtras((prev) => ({ ...(prev ?? EMPTY_EXTRAS), associadosRecentes: recentes }));
        let ativos = 0;
        let emNegociacao = 0;
        let desativados = 0;
        associados.forEach((a) => {
          const status = a.status ?? 'ativo';
          if (status === 'desativado') desativados += 1;
          else if (status === 'em_negociacao') emNegociacao += 1;
          else ativos += 1;
        });
        const hoje = new Date();
        const proximos: { nome: string; empresa: string; data: string; diasAte: number; foto?: string }[] = [];

        associados.forEach((associado) => {
          (associado.aniversariantes ?? []).forEach((aniversariante) => {
            const dataStr = aniversariante.data?.trim();
            if (!dataStr) return;

            let dataAniversario: Date;
            if (dataStr.includes('/')) {
              const partes = dataStr.split('/');
              const dia = parseInt(partes[0], 10);
              const mes = parseInt(partes[1], 10) - 1;
              const ano = partes[2] ? parseInt(partes[2], 10) : hoje.getFullYear();
              dataAniversario = new Date(ano, mes, dia);
            } else if (dataStr.includes('-')) {
              dataAniversario = new Date(dataStr);
            } else {
              dataAniversario = new Date(dataStr);
            }
            if (Number.isNaN(dataAniversario.getTime())) return;

            if (dataStr.split('/').length === 2) {
              dataAniversario.setFullYear(hoje.getFullYear());
            }
            if (dataAniversario < hoje) {
              dataAniversario.setFullYear(hoje.getFullYear() + 1);
            }

            const diasAte = Math.ceil((dataAniversario.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));
            if (diasAte < 0 || diasAte > 90) return;

            proximos.push({
              nome: aniversariante.nome || '—',
              empresa: associado.razao_social || associado.nome_fantasia || associado.empresa || 'Empresa',
              data: dataAniversario.toLocaleDateString('pt-BR'),
              diasAte,
              foto: aniversariante.foto,
            });
          });
        });

        proximos.sort((a, b) => a.diasAte - b.diasAte);
        return {
          ativos,
          emNegociacao,
          desativados,
          total: associados.length,
          proximosAniversarios: proximos.slice(0, 6).map(({ diasAte, ...rest }) => rest),
        };
      })
      .catch(() => ({ ativos: 0, emNegociacao: 0, desativados: 0, total: 0, proximosAniversarios: [] as { nome: string; empresa: string; data: string; foto?: string }[] }));

    // API para diretoria, serviços, mensagens
    const eventosPromise = listCampaigns()
      .then((list) => {
        setExtras((prev) => ({ ...(prev ?? EMPTY_EXTRAS), eventos: list }));
        const abertos = list.filter(isEventInscriptionOpen);
        abertos.sort((a, b) => {
          const da = (a.date ?? '').localeCompare(b.date ?? '', 'pt-BR');
          if (da !== 0) return da;
          return (a.title ?? '').localeCompare(b.title ?? '', 'pt-BR');
        });
        return abertos;
      })
      .catch(() => [] as Campaign[]);

    const parceirosPromise = listBeneficiosParceiros()
      .then((items) => items.length)
      .catch(() => 0);

    const apiPromise = Promise.all([
      apiGet<unknown[]>('/directors', token).catch(() => []),
      apiGet<unknown[]>('/contact', token).catch(() => []),
    ]).then(([directors, messages]) => {
      const lista = messages as { read?: boolean }[];
      const naoLidas = lista.filter((m) => m && m.read !== true).length;
      return {
        directors: (directors as unknown[]).length,
        messages: lista.length,
        naoLidas,
      };
    });
    Promise.all([carouselPromise, noticiasRecentesPromise, maisVistasPromise, apiPromise]).then(([car, recentes, vistas, api]) => {
      setExtras((prev) => ({
        ...(prev ?? EMPTY_EXTRAS),
        carouselAtivos: car.ativos,
        carouselTotal: car.total,
        noticiasRecentes: recentes.slice(0, 5),
        noticiasMaisVistas: vistas.filter((n) => (n.viewCount ?? 0) > 0),
        mensagensNaoLidas: api.naoLidas,
      }));
    });

    Promise.all([
      apiPromise,
      pagesPromise,
      newsPromise,
      agendamentosPromise,
      associadosPromise,
      eventosPromise,
      parceirosPromise,
    ])
      .then(([apiStats, pagesCount, newsStats, agendamentos, associadosCount, eventosAbertos, parceirosCount]) => {
        setStats({
          directors: apiStats.directors,
          messages: apiStats.messages,
          pages: pagesCount,
          parceiros: parceirosCount,
          news: newsStats.count,
          newsViews: newsStats.totalViews,
          associates: associadosCount.ativos,
          emNegociacao: associadosCount.emNegociacao,
        });
        setProximosAgendamentos(agendamentos);
        setProximosAniversarios(associadosCount.proximosAniversarios);
        setEventosInscricaoAberta(eventosAbertos);
      })
      .catch(() => {
        setStats({
          pages: 0,
          directors: 0,
          parceiros: 0,
          news: 0,
          newsViews: 0,
          messages: 0,
          associates: 0,
          emNegociacao: 0,
        });
        setProximosAgendamentos([]);
        setProximosAniversarios([]);
        setEventosInscricaoAberta([]);
      });
  }, []);

  const cards = [
    { label: 'Páginas', value: stats?.pages ?? '—', href: '/admin/paginas' },
    { label: 'Diretoria', value: stats?.directors ?? '—', href: '/admin/diretoria' },
    { label: 'Parceiros', value: stats?.parceiros ?? '—', href: '/admin/beneficios-associados' },
    {
      label: 'Visualizações',
      value: stats?.newsViews != null ? stats.newsViews.toLocaleString('pt-BR') : '—',
      href: '/admin/noticias',
    },
    { label: 'Notícias', value: stats?.news ?? '—', href: '/admin/noticias' },
    { label: 'Mensagens', value: stats?.messages ?? '—', href: '/admin/contato' },
  ];

  const resultadosBuscaAssociado = useMemo(() => {
    const termo = buscaAssociado.trim().toLocaleLowerCase('pt-BR');
    if (!termo) return [];

    const soDigitos = termo.replace(/\D/g, '');
    return associadosBusca
      .filter((assoc) => {
        const nome = (assoc.nome || '').toLocaleLowerCase('pt-BR');
        const empresa = (assoc.empresa || '').toLocaleLowerCase('pt-BR');
        const cnpj = (assoc.cnpj || '').replace(/\D/g, '');
        return (
          nome.includes(termo) ||
          empresa.includes(termo) ||
          (soDigitos.length > 0 && cnpj.includes(soDigitos))
        );
      })
      .slice(0, 8);
  }, [associadosBusca, buscaAssociado]);

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'confirmado': return 'Confirmado';
      case 'cancelado': return 'Cancelado';
      case 'pendente': return 'Pendente';
      default: return status;
    }
  };

  const labelStatusAssociado = (status?: Associado['status']) => {
    if (status === 'desativado') return 'Desativado';
    if (status === 'em_negociacao') return 'Em negociação';
    return 'Ativo';
  };

  async function compartilharAniversariante(item: { nome: string; empresa: string; data: string }) {
    const texto = `🎉 Parabéns a ${item.nome} da ${item.empresa} por mais um ano de vida! (${item.data})`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `Aniversariante CDL - ${item.nome}`,
          text: texto,
        });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
        alert('Texto de aniversário copiado para a área de transferência.');
        return;
      }
      window.prompt('Copie o texto:', texto);
    } catch {
      alert('Não foi possível compartilhar agora.');
    }
  }

  const MONO = '[font-family:var(--font-geist-mono),ui-monospace,monospace]';
  const LABEL = `${MONO} text-[10.5px] font-medium uppercase tracking-[0.14em] text-neutral-500`;
  const CARD = 'rounded-[24px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.08)]';
  const HATCH =
    'bg-[repeating-linear-gradient(135deg,rgba(0,0,0,0.035)_0px,rgba(0,0,0,0.035)_1px,transparent_1px,transparent_9px)]';
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const ex = extras ?? EMPTY_EXTRAS;
  const hojeYmd = new Date().toLocaleDateString('sv-SE');
  const em7Ymd = new Date(Date.now() + 7 * 86400000).toLocaleDateString('sv-SE');
  const eventosSemana = ex.eventos
    .map((c) => ({ c, ymd: decodeEventDateTime(c.date).date }))
    .filter(({ ymd }) => ymd && ymd >= hojeYmd && ymd <= em7Ymd)
    .sort((a, b) => a.ymd.localeCompare(b.ymd));
  const rankingInscritos = ex.eventos
    .map((c) => ({ c, n: parseInscriptionWebCountField(c.inscriptionWebCount) }))
    .filter(({ n }) => n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);
  const eventosRecentes = [...ex.eventos].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)).slice(0, 5);
  const fmtDia = (v: unknown) => {
    const ms = toMillis(v);
    return ms ? new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '—';
  };
  const pendentes = proximosAgendamentos.filter((a) => a.extendedProps.status === 'pendente');
  const iniciais = (nome: string) =>
    nome
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '—';
  const statusPill = (status: string) =>
    status === 'confirmado'
      ? 'bg-[#E9FBF5] text-neutral-900'
      : status === 'pendente'
        ? 'bg-[#2ED1A2] text-neutral-900'
        : 'bg-neutral-100 text-neutral-600';

  return (
    <div className="w-full max-w-full overflow-x-hidden pb-6">
      {/* Cabeçalho */}
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className={LABEL}>Converge / Visão geral</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight text-neutral-950 sm:text-5xl">Visão geral</h1>
          <p className={`${MONO} mt-2 text-xs capitalize text-neutral-500`}>{hoje}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/contato"
            className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-black/[0.08] bg-white text-neutral-700 shadow-sm hover:bg-neutral-50"
            aria-label="Mensagens"
            title="Mensagens"
          >
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0a3 3 0 11-6 0" />
            </svg>
            {(stats?.messages ?? 0) > 0 && (
              <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
            )}
          </Link>
          <Link
            href="/admin/informativos/adicionar"
            className="inline-flex h-11 items-center gap-2 rounded-full border border-black/[0.08] bg-white px-4 text-sm font-medium text-neutral-900 shadow-sm hover:bg-gelo"
          >
            <span className="text-base leading-none text-cobalto">+</span> Informativo
          </Link>
          <Link
            href="/admin/eventos/novo"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-cobalto px-5 text-sm font-medium text-white shadow-[0_8px_20px_-10px_rgba(29,63,214,0.7)] hover:bg-cobalto-dark"
          >
            <span className="text-base leading-none">+</span> Novo evento
          </Link>
        </div>
      </header>

      {/* Busca rápida */}
      <section className={`${CARD} p-5 sm:p-6`}>
        <div className="flex items-center justify-between gap-3">
          <p className={LABEL}>Busca rápida de associado</p>
          <Link href="/admin/associados" className={`${MONO} text-[11px] uppercase tracking-wider text-neutral-500 hover:text-neutral-900`}>
            Ver todos →
          </Link>
        </div>
        <input
          type="search"
          value={buscaAssociado}
          onChange={(e) => setBuscaAssociado(e.target.value)}
          placeholder="Buscar por nome, empresa ou CNPJ..."
          className="mt-3 w-full rounded-full border border-black/[0.08] bg-neutral-50 px-4 py-2.5 text-sm outline-none focus:border-neutral-400 focus:bg-white"
        />
        {buscaAssociado.trim() && (
          <ul className="mt-3 divide-y divide-black/[0.06] overflow-hidden rounded-2xl border border-black/[0.06]">
            {resultadosBuscaAssociado.length === 0 ? (
              <li className="p-3 text-sm text-neutral-500">Nenhum associado encontrado.</li>
            ) : (
              resultadosBuscaAssociado.map((assoc) => (
                <li key={assoc.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-950">{assoc.nome || '—'}</p>
                    <p className={`${MONO} truncate text-[11px] text-neutral-500`}>
                      {assoc.empresa || '—'} · {assoc.cnpj || 'CNPJ não informado'}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedAssociado(assoc)}
                      className="rounded-full border border-black/[0.1] px-3 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
                    >
                      Ver dados
                    </button>
                    <Link
                      href={`/admin/associados/editar?id=${encodeURIComponent(assoc.id)}`}
                      className="rounded-full bg-neutral-950 px-3 py-1 text-xs text-white hover:bg-neutral-800"
                    >
                      Editar
                    </Link>
                  </div>
                </li>
              ))
            )}
          </ul>
        )}
      </section>

      {/* Hero */}
      <section className={`${CARD} mt-5 p-5 sm:p-7`}>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#2ED1A2]" />
              <p className={LABEL}>Associados ativos</p>
            </div>
            <Link href="/admin/associados?status=ativo" className="mt-3 flex items-end gap-3">
              <span className="text-7xl font-extralight leading-none tracking-tight text-neutral-950 sm:text-8xl">
                {stats?.associates ?? '—'}
              </span>
            </Link>
            <Link
              href="/admin/associados?status=em_negociacao"
              className={`${MONO} mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#2ED1A2] px-3 py-1 text-xs font-medium text-neutral-900`}
            >
              +{stats?.emNegociacao ?? 0} em negociação
            </Link>
            <dl className="mt-6 divide-y divide-black/[0.06] border-y border-black/[0.06]">
              {cards.map((c) => (
                <Link key={c.label} href={c.href} className="flex items-center justify-between py-2.5 text-sm hover:bg-neutral-50">
                  <dt className="text-neutral-600">{c.label}</dt>
                  <dd className={`${MONO} text-neutral-950`}>{c.value}</dd>
                </Link>
              ))}
            </dl>
          </div>

          <div className="flex min-w-0 flex-col">
            <p className={LABEL}>Audiência das notícias</p>
            <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
              <span className="text-5xl font-extralight leading-none tracking-tight text-neutral-950 sm:text-6xl">
                {stats ? stats.newsViews.toLocaleString('pt-BR') : '—'}
              </span>
              <span className={`${MONO} pb-1 text-[11px] text-neutral-500`}>visualizações acumuladas · {stats?.news ?? 0} notícias</span>
            </div>
            <p className={`${MONO} mt-2 text-[10.5px] text-neutral-400`}>Sem histórico diário — tendência indisponível.</p>
            <div className="mt-5 flex items-center justify-between">
              <p className={LABEL}>Notícias mais vistas</p>
              <Link href="/admin/noticias" className={`${MONO} text-[11px] uppercase tracking-wider text-neutral-500 hover:text-cobalto`}>Ver todas →</Link>
            </div>
            <div className="mt-3">
              {ex.noticiasMaisVistas.length === 0 ? (
                <p className="rounded-2xl bg-gelo p-4 text-sm text-neutral-500">Ainda não há visualizações registradas nas notícias.</p>
              ) : (
                <BarList
                  tone="cobalto"
                  items={ex.noticiasMaisVistas.map((n) => ({
                    key: n.id,
                    label: n.title || 'Sem título',
                    value: n.viewCount ?? 0,
                    href: `/admin/noticias/editar?id=${encodeURIComponent(n.id)}`,
                  }))}
                />
              )}
            </div>
          </div>
        </div>

        {(stats?.emNegociacao ?? 0) > 0 && (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-black/[0.06] bg-neutral-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2 text-sm text-neutral-700">
              <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" />
              {stats?.emNegociacao} associado(s) em negociação aguardando acompanhamento.
            </p>
            <Link
              href="/admin/associados?status=em_negociacao"
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-full bg-neutral-950 px-4 text-xs font-medium text-white hover:bg-neutral-800"
            >
              Ver associados
            </Link>
          </div>
        )}
      </section>

      {/* Pendências do dia */}
      <section className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {(
          [
            ['Mensagens não lidas', ex.mensagensNaoLidas, '/admin/contato', 'Abrir caixa', ex.mensagensNaoLidas > 0],
            ['Eventos nos próximos 7 dias', eventosSemana.length, '/admin/eventos', 'Ver eventos', false],
            ['Agendamentos pendentes', pendentes.length, '/admin/agendamentos', 'Revisar', pendentes.length > 0],
            ['Carrossel ativo', `${ex.carouselAtivos}/${ex.carouselTotal}`, '/admin/carousel', 'Gerenciar', false],
          ] as const
        ).map(([label, value, href, cta, alerta]) => (
          <Link key={label} href={href} className="flex flex-col justify-between rounded-[20px] border border-black/[0.06] bg-white p-4 shadow-[0_1px_2px_rgba(11,18,32,0.04),0_8px_24px_-14px_rgba(11,18,32,0.12)] hover:border-cobalto/30">
            <div className="flex items-start justify-between gap-2">
              <p className={LABEL}>{label}</p>
              {alerta && <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-red-500" />}
            </div>
            <p className="mt-3 text-3xl font-light tracking-tight text-neutral-950">{extras || stats ? value : '—'}</p>
            <p className={`${MONO} mt-2 text-[11px] text-cobalto`}>{cta} →</p>
          </Link>
        ))}
      </section>

      {/* Ranking + aniversariantes */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className={`${CARD} p-5 sm:p-6`}>
          <div className="flex items-center justify-between">
            <p className={LABEL}>Ranking · eventos com mais inscritos</p>
            <Link href="/admin/eventos/inscritos" className={`${MONO} text-[11px] uppercase tracking-wider text-neutral-500 hover:text-cobalto`}>Inscritos →</Link>
          </div>
          <div className="mt-4">
            {rankingInscritos.length === 0 ? (
              <p className="rounded-2xl bg-gelo p-4 text-sm text-neutral-500">Nenhum evento com inscrições pelo site ainda.</p>
            ) : (
              <BarList
                tone="menta"
                items={rankingInscritos.map(({ c, n }) => ({
                  key: c.id ?? c.title,
                  label: c.title || 'Sem título',
                  value: n,
                  href: `/admin/eventos/inscritos?eventId=${encodeURIComponent(c.id ?? '')}`,
                }))}
              />
            )}
          </div>
        </section>

        <section className={`${CARD} p-5 sm:p-6`}>
          <div className="flex items-center justify-between">
            <p className={LABEL}>Próximos aniversariantes</p>
            <Link href="/admin/aniversarios" className={`${MONO} text-[11px] uppercase tracking-wider text-neutral-500 hover:text-cobalto`}>Ver todos →</Link>
          </div>
          <ul className="mt-3 divide-y divide-black/[0.06]">
            {proximosAniversarios.length === 0 ? (
              <li className="py-6 text-center text-sm text-neutral-500">Nenhum aniversário nos próximos 90 dias.</li>
            ) : (
              proximosAniversarios.map((a, i) => (
                <li key={`${a.nome}-${i}`} className="flex items-center gap-3 py-2.5">
                  {a.foto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.foto} alt={a.nome} className="h-9 w-9 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className={`${MONO} flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gelo text-[11px] text-neutral-700`}>
                      {iniciais(a.nome)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-neutral-950">{a.nome}</p>
                    <p className="truncate text-xs text-neutral-500">{a.empresa}</p>
                  </div>
                  <span className={`${MONO} hidden shrink-0 rounded-full bg-menta-soft px-2 py-0.5 text-[11px] text-menta-dark sm:inline`}>{a.data.slice(0, 5)}</span>
                  <button
                    type="button"
                    onClick={() => void compartilharAniversariante(a)}
                    className="shrink-0 rounded-full bg-neutral-950 px-3 py-1 text-xs text-white hover:bg-neutral-800"
                  >
                    Parabenizar
                  </button>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>

      {/* Recentes */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        {(
          [
            {
              titulo: 'Notícias recentes',
              href: '/admin/noticias',
              vazio: 'Nenhuma notícia ainda.',
              itens: ex.noticiasRecentes.map((n) => ({
                key: n.id,
                titulo: n.title || 'Sem título',
                sub: fmtDia(n.publishedAt || n.createdAt),
                pill: n.published ? 'Publicada' : 'Rascunho',
                ok: n.published,
                href: `/admin/noticias/editar?id=${encodeURIComponent(n.id ?? "")}`,
              })),
            },
            {
              titulo: 'Eventos recentes',
              href: '/admin/eventos',
              vazio: 'Nenhum evento ainda.',
              itens: eventosRecentes.map((c) => ({
                key: c.id ?? c.title,
                titulo: c.title || 'Sem título',
                sub: c.date ? formatEventDateForDisplay(c.date) : 'Sem data',
                pill: c.published === false ? 'Rascunho' : 'Publicado',
                ok: c.published !== false,
                href: `/admin/eventos/${c.id}`,
              })),
            },
            {
              titulo: 'Associados recentes',
              href: '/admin/associados',
              vazio: 'Nenhum associado ainda.',
              itens: ex.associadosRecentes.map((a) => ({
                key: a.id,
                titulo: a.nome || a.empresa || '—',
                sub: `${a.empresa || '—'} · ${fmtDia(a.created_at)}`,
                pill: labelStatusAssociado(a.status),
                ok: (a.status ?? 'ativo') === 'ativo',
                href: `/admin/associados/editar?id=${encodeURIComponent(a.id)}`,
              })),
            },
          ] as const
        ).map((bloco) => (
          <section key={bloco.titulo} className={`${CARD} p-5 sm:p-6`}>
            <div className="flex items-center justify-between">
              <p className={LABEL}>{bloco.titulo}</p>
              <Link href={bloco.href} className={`${MONO} text-[11px] uppercase tracking-wider text-neutral-500 hover:text-cobalto`}>Ver →</Link>
            </div>
            <ul className="mt-3 divide-y divide-black/[0.06]">
              {bloco.itens.length === 0 ? (
                <li className="py-6 text-center text-sm text-neutral-500">{bloco.vazio}</li>
              ) : (
                bloco.itens.map((it) => (
                  <li key={it.key}>
                    <Link href={it.href} className="flex items-center gap-3 py-2.5 hover:text-cobalto">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-neutral-950">{it.titulo}</p>
                        <p className={`${MONO} truncate text-[11px] text-neutral-500`}>{it.sub}</p>
                      </div>
                      <span className={`${MONO} shrink-0 rounded-full px-2 py-0.5 text-[10.5px] ${it.ok ? 'bg-menta-soft text-menta-dark' : 'bg-gelo text-neutral-600'}`}>
                        {it.pill}
                      </span>
                    </Link>
                  </li>
                ))
              )}
            </ul>
          </section>
        ))}
      </div>


      {/* Linha inferior */}
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className={`${CARD} p-5 sm:p-6`}>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['eventos', 'Inscrição aberta', eventosInscricaoAberta.length],
                ['auditorio', 'Auditório', proximosAgendamentos.length],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAbaLista(key)}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                  abaLista === key ? 'bg-cobalto text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                }`}
              >
                {label}
                <span className={`${MONO} text-[11px] ${abaLista === key ? 'text-white/70' : 'text-neutral-400'}`}>{count}</span>
              </button>
            ))}
            <Link
              href={abaLista === 'eventos' ? '/admin/eventos' : '/admin/agendamentos'}
              className={`${MONO} ml-auto text-[11px] uppercase tracking-wider text-neutral-500 hover:text-neutral-900`}
            >
              Ver todos →
            </Link>
          </div>

          <ul className="mt-4 divide-y divide-black/[0.06]">
            {abaLista === 'eventos' ? (
              eventosInscricaoAberta.length === 0 ? (
                <li className="py-8 text-center text-sm text-neutral-500">Nenhum evento com inscrição aberta no momento.</li>
              ) : (
                eventosInscricaoAberta.map((ev) => {
                  const reg = getEffectiveRegistration(ev);
                  const tipoInscricao =
                    reg.kind === 'form' ? 'Formulário no site' : reg.kind === 'external' ? 'Link externo' : '—';
                  return (
                    <li key={ev.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-black/[0.06] bg-neutral-50 text-neutral-600">
                          <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3M4 11h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z" />
                          </svg>
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-neutral-950">{ev.title}</p>
                          <p className={`${MONO} truncate text-[11px] text-neutral-500`}>
                            {ev.date ? formatEventDateForDisplay(ev.date) : 'Sem data'}
                            {ev.category ? ` · ${ev.category}` : ''} · {tipoInscricao}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded-full bg-[#E9FBF5] px-2.5 py-1 text-[11px] font-medium text-neutral-900">Inscrição aberta</span>
                        {ev.id && (
                          <>
                            <Link href={`/admin/eventos/${ev.id}`} className="rounded-full border border-black/[0.1] px-3 py-1 text-xs text-neutral-700 hover:bg-neutral-50">
                              Detalhes
                            </Link>
                            {reg.kind === 'form' && (
                              <Link
                                href={`/admin/eventos/inscritos?eventId=${encodeURIComponent(ev.id)}`}
                                className="rounded-full bg-neutral-950 px-3 py-1 text-xs text-white hover:bg-neutral-800"
                              >
                                Inscritos
                              </Link>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })
              )
            ) : proximosAgendamentos.length === 0 ? (
              <li className="py-8 text-center text-sm text-neutral-500">Nenhum agendamento futuro.</li>
            ) : (
              proximosAgendamentos.map((ag) => (
                <li key={ag.id} className="flex items-center gap-3 py-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-black/[0.06] bg-neutral-50 text-neutral-600">
                    <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-neutral-950">{ag.title}</p>
                    <p className={`${MONO} truncate text-[11px] text-neutral-500`}>
                      {formatDate(ag.start)}
                      {ag.extendedProps.solicitante ? ` · ${ag.extendedProps.solicitante}` : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${statusPill(ag.extendedProps.status)}`}>
                    {ag.extendedProps.status === 'cancelado' && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-red-500 align-middle" />}
                    {getStatusLabel(ag.extendedProps.status)}
                  </span>
                  <Link href={`/admin/agendamentos?id=${ag.id}`} className="shrink-0 rounded-full border border-black/[0.1] px-3 py-1 text-xs text-neutral-700 hover:bg-neutral-50">
                    Ver
                  </Link>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className={`${CARD} ${HATCH} p-5 sm:p-6`}>
          <div className="flex items-center justify-between">
            <p className={LABEL}>Precisa de você</p>
            <span className={`${MONO} rounded-full bg-neutral-950 px-2 py-0.5 text-[11px] text-white`}>
              {pendentes.length}
            </span>
          </div>
          <div className="mt-4 space-y-3">
            {pendentes.map((ag) => (
              <div key={`p-${ag.id}`} className="rounded-2xl border border-black/[0.06] bg-white p-4 shadow-sm">
                <p className={LABEL}>Agendamento pendente</p>
                <p className="mt-1.5 truncate text-sm font-medium text-neutral-950">{ag.title}</p>
                <p className={`${MONO} text-[11px] text-neutral-500`}>{formatDate(ag.start)}</p>
                <Link
                  href={`/admin/agendamentos?id=${ag.id}`}
                  className="mt-3 inline-flex h-8 items-center rounded-full bg-neutral-950 px-4 text-xs font-medium text-white hover:bg-neutral-800"
                >
                  Revisar
                </Link>
              </div>
            ))}
            {pendentes.length === 0 && (
              <p className="rounded-2xl border border-black/[0.06] bg-white p-4 text-sm text-neutral-500">Nada pendente por aqui.</p>
            )}
          </div>
        </section>
      </div>
      {selectedAssociado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
          <div className="w-full max-w-4xl max-h-[calc(100vh-1.5rem)] overflow-y-auto rounded-xl bg-white shadow-xl sm:max-h-[calc(100vh-2rem)]">
            <div className="flex items-center justify-between border-b border-gray-200 p-3 sm:p-6">
              <div>
                <h3 className="text-base sm:text-xl font-bold text-gray-900">Dados do Associado</h3>
                <p className="mt-0.5 text-xs text-cdl-gray-text sm:mt-1 sm:text-sm">
                  {selectedAssociado.nome || '—'} · {selectedAssociado.empresa || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssociado(null)}
                className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 sm:px-3 sm:py-1.5 sm:text-sm"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 p-4 text-sm sm:gap-4 sm:p-6 md:grid-cols-2">
              {[
                ['Nome', selectedAssociado.nome],
                ['Empresa', selectedAssociado.empresa],
                ['Razão social', selectedAssociado.razao_social || '—'],
                ['CNPJ', selectedAssociado.cnpj || '—'],
                ['Telefone Empresa', selectedAssociado.telefone || '—'],
                ['Telefone do responsável', selectedAssociado.telefone_responsavel || '—'],
                ['Email', selectedAssociado.email || '—'],
                ['Status', labelStatusAssociado(selectedAssociado.status)],
                ['Plano', selectedAssociado.plano || '—'],
                ['Código SPC', selectedAssociado.codigo_spc || '—'],
                ['CEP', selectedAssociado.cep || '—'],
                ['Endereço', selectedAssociado.endereco || '—'],
                ['Cidade', selectedAssociado.cidade || '—'],
                ['Estado', selectedAssociado.estado || '—'],
              ].map(([label, value]) => (
                <div key={label as string} className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs uppercase tracking-wide text-gray-500">{label}</p>
                  <p className="mt-1 break-words text-gray-900">{value as string}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
