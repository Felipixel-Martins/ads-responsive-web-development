import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatDateBR } from '../../shared/datetime.ts';
import type { AppointmentStatus } from '../../shared/types.ts';
import { AlertBanner, StatusLabel } from '../components/ui.tsx';
import { apiPublic } from '../lib/api.ts';

interface CancelInfoResponse {
  appointment: {
    serviceName: string;
    dateKey: string;
    startTime: string;
    endTime: string;
    status: AppointmentStatus;
  };
  cancellationMinHours: number | null;
  canCancel: boolean;
  reason: string;
}

export const CancelBookingView: React.FC<{
  token: string;
  onBackHome: () => void;
}> = ({ token, onBackHome }) => {
  const [info, setInfo] = useState<CancelInfoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneMessage, setDoneMessage] = useState('');

  useEffect(() => {
    setLoading(true);
    apiPublic<CancelInfoResponse>(`/cancel-info?token=${encodeURIComponent(token)}`)
      .then((res) => setInfo(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Link inválido.'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleConfirmCancel = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await apiPublic<{ message: string }>('/cancel', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      setDoneMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível cancelar.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F7] px-4 py-12">
      <div className="mx-auto max-w-lg rounded-xl border border-zinc-200 bg-white p-6 sm:p-8">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para a página inicial
        </button>

        <h1 className="mt-4 font-display text-2xl font-semibold text-[#141416]">
          Cancelamento de Agendamento
        </h1>

        {loading && (
          <div className="mt-6 h-32 animate-pulse rounded-lg bg-zinc-100" />
        )}

        {error && (
          <div className="mt-4">
            <AlertBanner type="error" message={error} />
          </div>
        )}

        {doneMessage ? (
          <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <div className="font-semibold">Cancelamento confirmado</div>
                <p className="mt-1">{doneMessage}</p>
              </div>
            </div>
          </div>
        ) : (
          info && (
            <div className="mt-6 space-y-5">
              <div className="rounded-lg border border-zinc-200 bg-[#F8F8F7] p-4 text-sm space-y-2">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Serviço</span>
                  <span className="font-medium text-zinc-900">
                    {info.appointment.serviceName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Data</span>
                  <span className="font-mono text-zinc-900 tabular-nums">
                    {formatDateBR(info.appointment.dateKey)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Horário</span>
                  <span className="font-mono text-zinc-900 tabular-nums">
                    {info.appointment.startTime} às {info.appointment.endTime}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500">Status</span>
                  <StatusLabel status={info.appointment.status} />
                </div>
              </div>

              {info.canCancel ? (
                <div className="space-y-3">
                  <p className="text-xs leading-relaxed text-zinc-600">
                    Ao confirmar, este horário será liberado imediatamente na agenda. Caso queira remarcar para outro dia ou horário, entre em contato diretamente com o barbeiro.
                  </p>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmCancel}
                    className="w-full rounded-lg bg-red-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Processando...' : 'Confirmar Cancelamento'}
                  </button>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{info.reason || 'Cancelamento indisponível.'}</span>
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
};
