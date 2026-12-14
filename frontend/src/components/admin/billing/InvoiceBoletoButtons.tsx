'use client';

import { useState } from 'react';
import { fetchInvoiceBoletoPdf, sendInvoiceWhatsAppViaAdminApi } from '@/lib/billing-admin-api';
import { openPdf } from '@/lib/open-pdf';

export function InvoiceBoletoButtons({ invoiceId, canSend }: { invoiceId: string; canSend: boolean }) {
  const [busy, setBusy] = useState<'pdf' | 'wa' | null>(null);

  async function openBoleto() {
    setBusy('pdf');
    try {
      const result = await fetchInvoiceBoletoPdf(invoiceId);
      openPdf(result.pdf, `boleto-${result.nossoNumero}.pdf`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Falha ao abrir o PDF.');
    } finally {
      setBusy(null);
    }
  }

  async function sendWhatsApp() {
    setBusy('wa');
    try {
      await sendInvoiceWhatsAppViaAdminApi(invoiceId);
      alert('Mensagem enviada no WhatsApp.');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Falha ao enviar WhatsApp.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void openBoleto()}
        className="text-sm font-medium text-cdl-blue hover:underline disabled:opacity-50"
      >
        {busy === 'pdf' ? 'Abrindo…' : 'PDF'}
      </button>
      {canSend && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void sendWhatsApp()}
          className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50"
        >
          {busy === 'wa' ? 'Enviando…' : 'WhatsApp'}
        </button>
      )}
    </>
  );
}
