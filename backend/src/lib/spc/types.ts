export type SpcPaymentStatus = 'pendente' | 'pago' | 'cortesia' | 'cancelada';

export type SpcPaymentMethod = 'pix' | 'dinheiro' | 'cartao_maquina';

export type SpcConsumerType = 'F' | 'J';

export type ConsultationSummary = {
  protocol: string;
  protocolFormatted: string;
  consumerName: string | null;
};