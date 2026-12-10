import {
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  Menu,
  Phone,
  Scissors,
  ShieldCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { addDaysToDateKey, formatDateBR, getNowSaoPauloParts } from '../../shared/datetime.ts';
import { formatBRL, formatPhoneBR } from '../../shared/format.ts';
import type { BusinessHour, ServiceItem } from '../../shared/types.ts';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { AlertBanner, SafeImage, StatusLabel } from '../components/ui.tsx';
import { apiPublic } from '../lib/api.ts';

interface PublicProduct {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string;
  inStock: boolean;
}

interface PublicSettings {
  businessName: string;
  tagline: string;
  phone: string;
  address: string;
  publicInfo: string;
  logoUrl: string;
  accentColor: string;
  minLeadTimeMinutes: number;
  maxAdvanceDays: number;
  slotStepMinutes: number;
  approvalExpirationMinutes: number | null;
  cancellationMinHours: number | null;
  isConfigured: boolean;
}

interface BootstrapResponse {
  settings: PublicSettings;
  businessHours: BusinessHour[];
  services: ServiceItem[];
  products: PublicProduct[];
}

interface BookingReceipt {
  appointment: {
    id: string;
    serviceName: string;
    servicePriceCents: number;
    serviceDurationMinutes: number;
    dateKey: string;
    startTime: string;
    endTime: string;
    status: 'pending_approval';
    expiresAtIso: string | null;
    customerName: string;
  };
  cancelToken: string;
  cancelUrl: string;
}

export const PublicStorefront: React.FC = () => {
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [serviceFilter, setServiceFilter] = useState<'all' | 'services' | 'combos'>('all');

  // Booking Wizard State
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedDateKey, setSelectedDateKey] = useState(() => getNowSaoPauloParts().dateKey);
  const [slots, setSlots] = useState<Array<{ startTime: string; endTime: string }>>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiPublic<BootstrapResponse>('/bootstrap')
      .then((res) => {
        if (!active) return;
        setData(res);
        if (res.services.length > 0) {
          setSelectedServiceId(res.services[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar dados.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedService = useMemo(
    () => data?.services.find((s) => s.id === selectedServiceId) || null,
    [data, selectedServiceId]
  );

  // Fetch available slots whenever date or service changes
  useEffect(() => {
    if (!selectedServiceId || !selectedDateKey) {
      setSlots([]);
      return;
    }
    let active = true;
    setSlotsLoading(true);
    setSelectedSlot('');
    apiPublic<{ slots: Array<{ startTime: string; endTime: string }> }>(
      `/availability?date=${encodeURIComponent(selectedDateKey)}&serviceId=${encodeURIComponent(selectedServiceId)}`
    )
      .then((res) => {
        if (!active) return;
        setSlots(res.slots);
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedServiceId, selectedDateKey]);

  const filteredServices = useMemo(() => {
    if (!data) return [];
    if (serviceFilter === 'services') return data.services.filter((s) => !s.isCombo);
    if (serviceFilter === 'combos') return data.services.filter((s) => s.isCombo);
    return data.services;
  }, [data, serviceFilter]);

  const dateBounds = useMemo(() => {
    const today = getNowSaoPauloParts().dateKey;
    const maxDays = data?.settings.maxAdvanceDays ?? 30;
    return {
      min: today,
      max: addDaysToDateKey(today, maxDays),
    };
  }, [data]);

  const handleSelectServiceForBooking = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    setReceipt(null);
    setBookingError('');
    const el = document.getElementById('agendar');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError('');
    if (!selectedServiceId || !selectedDateKey || !selectedSlot) {
      setBookingError('Escolha o serviço, a data e o horário desejado.');
      return;
    }
    if (customerName.trim().length < 2) {
      setBookingError('Informe seu nome completo.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 10) {
      setBookingError('Informe um telefone válido com DDD.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiPublic<BookingReceipt>('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          serviceId: selectedServiceId,
          dateKey: selectedDateKey,
          startTime: selectedSlot,
          customerName: customerName.trim(),
          customerPhone,
          notes: notes.trim(),
        }),
      });
      setReceipt(res);
      setSelectedSlot('');
      setNotes('');
    } catch (err) {
      setBookingError(
        err instanceof Error ? err.message : 'Não foi possível enviar sua solicitação.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const fullCancelUrl = receipt
    ? `${window.location.origin}${receipt.cancelUrl}`
    : '';

  const copyCancelLink = async () => {
    if (!fullCancelUrl) return;
    try {
      await navigator.clipboard.writeText(fullCancelUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore
    }
  };

  const settings = data?.settings;
  const businessName = settings?.businessName || 'Barbearia Studio';
  const hasOpenDays = Boolean(data?.businessHours.some((h) => h.isOpen));

  return (
    <div className="min-h-screen bg-[#F8F8F7] text-[#141416]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-[#F8F8F7]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <a
            href="#topo"
            className="font-display text-lg font-semibold tracking-tight text-[#141416] whitespace-nowrap shrink-0"
          >
            {businessName}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
            <a
              href="#servicos"
              className="hover:text-[#141416] transition-colors whitespace-nowrap shrink-0"
            >
              Serviços
            </a>
            <a
              href="#agendar"
              className="hover:text-[#141416] transition-colors whitespace-nowrap shrink-0"
            >
              Agendar
            </a>
            <a
              href="#horarios"
              className="hover:text-[#141416] transition-colors whitespace-nowrap shrink-0"
            >
              Horários
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="#agendar"
              className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              Solicitar Horário
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex md:hidden items-center justify-center rounded-lg border border-zinc-300 bg-white p-2 text-zinc-800 cursor-pointer"
              aria-label="Abrir menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-zinc-200 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              <a
                href="#servicos"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2 hover:bg-zinc-100"
              >
                Serviços
              </a>
              <a
                href="#agendar"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2 hover:bg-zinc-100"
              >
                Solicitar Agendamento
              </a>
              <a
                href="#horarios"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2 hover:bg-zinc-100"
              >
                Horários e Contato
              </a>
            </div>
          </div>
        )}
      </header>

      <main id="topo">
        {error && (
          <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
            <AlertBanner type="error" message={error} />
          </div>
        )}

        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-16">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-stretch">
            <div className="flex flex-col justify-between lg:col-span-6 lg:py-4">
              <div>
                <p className="text-xs font-medium tracking-wide text-[#855A22]">
                  Atendimento com hora marcada · Pagamento presencial
                </p>
                <h1
                  className="mt-3 font-display font-semibold tracking-tight text-[#141416] text-balance"
                  style={{ fontSize: 'clamp(2.15rem, 4vw, 3.35rem)', lineHeight: 1.08 }}
                >
                  {businessName}
                </h1>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-zinc-600">
                  {settings?.publicInfo ||
                    settings?.tagline ||
                    'Escolha o serviço, consulte a disponibilidade real e envie sua solicitação de agendamento diretamente pelo site, sem precisar criar conta.'}
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <a
                    href="#agendar"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#141416] px-5 py-3 text-sm font-medium text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Calendar className="h-4 w-4" />
                    Solicitar Horário
                  </a>
                  <a
                    href="#servicos"
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-5 py-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    Consultar Serviços
                  </a>
                  <PWAInstallButton />
                </div>
              </div>

              <div className="mt-8 grid grid-cols-3 gap-4 border-t border-zinc-200 pt-6 text-sm">
                <div>
                  <div className="text-xs text-zinc-500">Agendamento</div>
                  <div className="mt-1 font-medium text-zinc-900">Sem conta</div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Confirmação</div>
                  <div className="mt-1 font-medium text-zinc-900">Manual pelo barbeiro</div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Pagamento</div>
                  <div className="mt-1 font-medium text-zinc-900">No estabelecimento</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-72 w-full overflow-hidden rounded-xl border border-zinc-200 sm:h-96 lg:h-full">
                <SafeImage
                  src="/src/assets/images/hero_barber_studio_1794520683320.jpg"
                  alt={`Ambiente interno da ${businessName}`}
                  className="h-full w-full object-cover"
                  fallbackTitle={businessName}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Services & Combos Section */}
        <section id="servicos" className="border-t border-zinc-200 bg-white py-12 lg:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#141416] sm:text-3xl">
                  Serviços e Combos
                </h2>
                <p className="mt-1.5 text-sm text-zinc-600">
                  Valores e durações estimadas para cálculo automático de disponibilidade.
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 p-1 self-start sm:self-auto">
                {[
                  { key: 'all', label: 'Todos' },
                  { key: 'services', label: 'Serviços' },
                  { key: 'combos', label: 'Combos' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setServiceFilter(tab.key as any)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      serviceFilter === tab.key
                        ? 'bg-white text-[#141416] shadow-sm'
                        : 'text-zinc-600 hover:text-[#141416]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-8 grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-8">
                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-20 animate-pulse rounded-xl border border-zinc-200 bg-zinc-50"
                      />
                    ))}
                  </div>
                ) : filteredServices.length === 0 ? (
                  <div className="rounded-xl border border-zinc-200 bg-[#F8F8F7] p-8 text-center">
                    <Scissors className="mx-auto h-7 w-7 text-zinc-400" />
                    <h3 className="mt-3 text-base font-medium text-zinc-900">
                      Catálogo de serviços em configuração
                    </h3>
                    <p className="mt-1 text-sm text-zinc-600">
                      Os serviços, preços e durações serão exibidos aqui assim que o estabelecimento concluir a configuração inicial.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
                    {filteredServices.map((srv, idx) => (
                      <div
                        key={srv.id}
                        className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2.5">
                            <span className="font-mono text-xs text-zinc-400 tabular-nums">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            <h3 className="text-base font-semibold text-zinc-900">
                              {srv.name}
                            </h3>
                          </div>
                          {srv.description && (
                            <p className="mt-1 text-sm text-zinc-600">
                              {srv.description}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500 tabular-nums">
                            <span>{srv.isCombo ? 'Combo' : 'Serviço individual'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{srv.durationMinutes} min</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-medium text-zinc-900">
                              {formatBRL(srv.priceCents)}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSelectServiceForBooking(srv.id)}
                          className="inline-flex items-center justify-center rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:border-[#141416] hover:bg-[#141416] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Selecionar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-6 lg:col-span-4">
                <div className="overflow-hidden rounded-xl border border-zinc-200 bg-[#F8F8F7]">
                  <div className="aspect-[4/3] w-full overflow-hidden">
                    <SafeImage
                      src="/src/assets/images/service_precision_cut_1794520683440.jpg"
                      alt="Ferramentas de precisão para corte e barba"
                      className="h-full w-full object-cover"
                      fallbackTitle="Precisão no atendimento"
                    />
                  </div>
                  <div className="p-4">
                    <div className="text-sm font-semibold text-zinc-900">
                      Agenda calculada por duração
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                      Cada horário disponível considera a duração exata do serviço ou combo escolhido, intervalos e reservas já confirmadas.
                    </p>
                  </div>
                </div>

                {data && data.products.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-zinc-200 bg-[#F8F8F7]">
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <SafeImage
                        src="/src/assets/images/product_grooming_kit_1794520683846.jpg"
                        alt="Produtos disponíveis presencialmente na barbearia"
                        className="h-full w-full object-cover"
                        fallbackTitle="Produtos na barbearia"
                      />
                    </div>
                    <div className="p-4">
                      <div className="text-sm font-semibold text-zinc-900">
                        Produtos para venda presencial
                      </div>
                      <p className="mt-1 text-xs text-zinc-600">
                        Disponíveis diretamente no balcão durante seu atendimento.
                      </p>
                      <ul className="mt-3 divide-y divide-zinc-200 text-xs">
                        {data.products.slice(0, 4).map((p) => (
                          <li key={p.id} className="flex items-center justify-between py-2">
                            <span className="font-medium text-zinc-800">{p.name}</span>
                            <span className="font-mono tabular-nums text-zinc-700">
                              {formatBRL(p.priceCents)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Booking Request Section */}
        <section id="agendar" className="border-t border-zinc-200 bg-[#F8F8F7] py-12 lg:py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <div className="mb-8">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#141416] sm:text-3xl">
                Solicitar Agendamento
              </h2>
              <p className="mt-1.5 text-sm text-zinc-600">
                Sua solicitação bloqueia temporariamente o horário e aguarda aprovação manual do barbeiro.
              </p>
            </div>

            {receipt ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-6 sm:p-8">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" />
                  <div>
                    <h3 className="text-lg font-semibold text-zinc-900">
                      Solicitação enviada — Aguardando aprovação
                    </h3>
                    <p className="mt-1 text-sm text-zinc-600">
                      O barbeiro analisará seu pedido e confirmará o horário. O pagamento é realizado presencialmente no estabelecimento.
                    </p>
                  </div>
                </div>

                <div className="mt-6 grid gap-4 rounded-lg border border-zinc-200 bg-[#F8F8F7] p-4 sm:grid-cols-2 text-sm">
                  <div>
                    <div className="text-xs text-zinc-500">Serviço</div>
                    <div className="mt-0.5 font-medium text-zinc-900">
                      {receipt.appointment.serviceName}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">Data e Horário</div>
                    <div className="mt-0.5 font-mono font-medium text-zinc-900 tabular-nums">
                      {formatDateBR(receipt.appointment.dateKey)} às{' '}
                      {receipt.appointment.startTime} ({receipt.appointment.serviceDurationMinutes} min)
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">Valor no local</div>
                    <div className="mt-0.5 font-mono font-medium text-zinc-900 tabular-nums">
                      {formatBRL(receipt.appointment.servicePriceCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">Status atual</div>
                    <div className="mt-0.5">
                      <StatusLabel status={receipt.appointment.status} />
                    </div>
                  </div>
                </div>

                <div className="mt-6 rounded-lg border border-zinc-200 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-900">
                    <ShieldCheck className="h-4 w-4 text-[#855A22]" />
                    <span>Link individual de cancelamento</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                    Guarde este link caso precise cancelar seu agendamento dentro das regras do estabelecimento. Caso precise reagendar após cancelar, entre em contato diretamente com o barbeiro.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      readOnly
                      value={fullCancelUrl}
                      className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-700"
                    />
                    <button
                      type="button"
                      onClick={copyCancelLink}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedLink ? 'Copiado' : 'Copiar link'}
                    </button>
                    <a
                      href={receipt.cancelUrl}
                      className="inline-flex items-center justify-center rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
                    >
                      Abrir link
                    </a>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  className="mt-6 inline-flex items-center rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                >
                  Fazer outra solicitação
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmitBooking}
                className="rounded-xl border border-zinc-200 bg-white p-6 sm:p-8 space-y-6"
              >
                {bookingError && (
                  <AlertBanner
                    type="error"
                    message={bookingError}
                    onDismiss={() => setBookingError('')}
                  />
                )}

                {!hasOpenDays || (data && data.services.length === 0) ? (
                  <AlertBanner
                    type="warning"
                    message="O agendamento público estará disponível assim que o estabelecimento definir os serviços e horários de funcionamento no painel administrativo."
                  />
                ) : null}

                {/* Step 1: Service */}
                <div>
                  <label
                    htmlFor="booking-service"
                    className="block text-xs font-semibold tracking-wide text-zinc-700"
                  >
                    1. Escolha o serviço ou combo
                  </label>
                  <select
                    id="booking-service"
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value)}
                    disabled={!data || data.services.length === 0}
                    className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-[#141416] focus:outline-none"
                  >
                    {!data || data.services.length === 0 ? (
                      <option value="">Nenhum serviço cadastrado</option>
                    ) : (
                      data.services.map((srv) => (
                        <option key={srv.id} value={srv.id}>
                          {srv.name} — {srv.durationMinutes} min · {formatBRL(srv.priceCents)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Step 2: Date & Time */}
                <div className="grid gap-6 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="booking-date"
                      className="block text-xs font-semibold tracking-wide text-zinc-700"
                    >
                      2. Escolha a data
                    </label>
                    <input
                      id="booking-date"
                      type="date"
                      min={dateBounds.min}
                      max={dateBounds.max}
                      value={selectedDateKey}
                      onChange={(e) => setSelectedDateKey(e.target.value)}
                      className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 font-mono text-sm text-zinc-900 focus:border-[#141416] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-semibold tracking-wide text-zinc-700">
                      3. Horários disponíveis
                    </div>
                    <div className="mt-2">
                      {slotsLoading ? (
                        <div className="grid grid-cols-3 gap-2">
                          {[1, 2, 3, 4, 5, 6].map((i) => (
                            <div
                              key={i}
                              className="h-9 animate-pulse rounded-lg bg-zinc-100"
                            />
                          ))}
                        </div>
                      ) : slots.length === 0 ? (
                        <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-xs text-zinc-600">
                          Sem horários disponíveis para esta data. Tente outro dia ou verifique o expediente abaixo.
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                          {slots.map((slot) => (
                            <button
                              key={slot.startTime}
                              type="button"
                              onClick={() => setSelectedSlot(slot.startTime)}
                              className={`rounded-lg border px-2.5 py-2 font-mono text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                                selectedSlot === slot.startTime
                                  ? 'border-[#141416] bg-[#141416] text-white'
                                  : 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-500'
                              }`}
                            >
                              {slot.startTime}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Step 3: Client Name & Phone */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="client-name"
                      className="block text-xs font-semibold tracking-wide text-zinc-700"
                    >
                      4. Seu nome completo
                    </label>
                    <input
                      id="client-name"
                      type="text"
                      required
                      placeholder="Ex.: Lucas Almeida"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-[#141416] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="client-phone"
                      className="block text-xs font-semibold tracking-wide text-zinc-700"
                    >
                      Telefone / WhatsApp com DDD
                    </label>
                    <input
                      id="client-phone"
                      type="tel"
                      required
                      placeholder="(11) 99999-8888"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(formatPhoneBR(e.target.value))}
                      className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 font-mono text-sm text-zinc-900 focus:border-[#141416] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="client-notes"
                    className="block text-xs font-semibold tracking-wide text-zinc-700"
                  >
                    Observações (opcional)
                  </label>
                  <textarea
                    id="client-notes"
                    rows={2}
                    placeholder="Preferências de corte ou informações importantes..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-[#141416] focus:outline-none"
                  />
                </div>

                {/* Transparent Review Summary */}
                {selectedService && (
                  <div className="rounded-lg border border-zinc-200 bg-[#F8F8F7] p-4 text-xs text-zinc-700 space-y-1.5">
                    <div className="font-semibold text-zinc-900">
                      Resumo da solicitação
                    </div>
                    <div>
                      Serviço: <strong>{selectedService.name}</strong> ({selectedService.durationMinutes} min ·{' '}
                      <span className="font-mono tabular-nums">{formatBRL(selectedService.priceCents)}</span>)
                    </div>
                    <div>
                      Data e hora:{' '}
                      <strong className="font-mono tabular-nums">
                        {formatDateBR(selectedDateKey)} {selectedSlot ? `às ${selectedSlot}` : '(selecione um horário)'}
                      </strong>
                    </div>
                    <div className="text-zinc-500">
                      {settings?.approvalExpirationMinutes
                        ? `Prazo de aprovação configurado: ${settings.approvalExpirationMinutes} minutos.`
                        : 'Prazo de expiração da solicitação: pendente de definição pelo barbeiro.'}{' '}
                      {settings?.cancellationMinHours !== null && settings?.cancellationMinHours !== undefined
                        ? `Cancelamento pelo link até ${settings.cancellationMinHours}h antes.`
                        : 'Política de cancelamento: pendente de definição pelo estabelecimento.'}
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !selectedServiceId || !selectedSlot}
                  className="w-full rounded-lg bg-[#141416] px-6 py-3 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {submitting ? 'Enviando solicitação...' : 'Enviar Solicitação de Agendamento'}
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Business Hours & Contact */}
        <section id="horarios" className="border-t border-zinc-200 bg-white py-12 lg:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid gap-10 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#141416]">
                  Horários de Funcionamento
                </h2>
                <p className="mt-1.5 text-sm text-zinc-600">
                  Fuso horário oficial: Brasília (America/Sao_Paulo).
                </p>

                <div className="mt-6 divide-y divide-zinc-200 rounded-xl border border-zinc-200">
                  {(data?.businessHours || []).map((h) => (
                    <div
                      key={h.dayOfWeek}
                      className="flex items-center justify-between px-4 py-3 text-sm"
                    >
                      <span className="font-medium text-zinc-800">{h.dayLabel}</span>
                      {h.isOpen ? (
                        <span className="font-mono text-xs text-zinc-700 tabular-nums">
                          {h.openTime} às {h.closeTime}
                          {h.breakStart && h.breakEnd
                            ? ` (intervalo ${h.breakStart}–${h.breakEnd})`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-500">
                          {hasOpenDays ? 'Fechado' : 'A configurar'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5">
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#141416]">
                  Contato e Localização
                </h2>
                <div className="mt-6 space-y-4 rounded-xl border border-zinc-200 bg-[#F8F8F7] p-6 text-sm">
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#855A22]" />
                    <div>
                      <div className="text-xs font-medium text-zinc-500">Endereço</div>
                      <div className="mt-0.5 text-zinc-900">
                        {settings?.address || 'Endereço em configuração pelo estabelecimento'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[#855A22]" />
                    <div>
                      <div className="text-xs font-medium text-zinc-500">Telefone / WhatsApp</div>
                      <div className="mt-0.5 font-mono text-zinc-900 tabular-nums">
                        {settings?.phone ? formatPhoneBR(settings.phone) : 'Contato em configuração'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#855A22]" />
                    <div>
                      <div className="text-xs font-medium text-zinc-500">Reagendamento</div>
                      <div className="mt-0.5 text-zinc-600">
                        Em caso de cancelamento, entre em contato diretamente com o barbeiro para escolher um novo horário.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-[#F8F8F7] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-zinc-500 sm:flex-row sm:px-6">
          <div>
            © {new Date().getFullYear()} {businessName}. Todos os direitos reservados.
          </div>
          <div>Agendamento online e atendimento presencial</div>
        </div>
      </footer>
    </div>
  );
};
