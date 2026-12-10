import { Download, Smartphone, X } from 'lucide-react';
import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC<{ variant?: 'light' | 'dark' }> = ({
  variant = 'light',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const btnClasses =
    variant === 'dark'
      ? 'inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={btnClasses}>
        <Download className="h-3.5 w-3.5" />
        Instalar Aplicativo Web
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={btnClasses}
      >
        <Smartphone className="h-3.5 w-3.5" />
        {isIOS ? 'Instalar no iPhone/iPad' : 'Atalho na Tela Inicial'}
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-base font-semibold text-zinc-900">
                Instalar como Aplicativo Web (PWA)
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">
              {isIOS
                ? 'No Safari, toque no botão Compartilhar (ícone de seta para cima) e selecione "Adicionar à Tela de Início".'
                : 'No navegador (Chrome ou Edge), abra o menu do navegador e selecione "Instalar aplicativo" ou "Adicionar à tela inicial".'}
            </p>
            <p className="mt-3 text-xs text-zinc-500">
              O aplicativo web instalado abre em janela dedicada, mantendo os dados sincronizados com o servidor.
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-[#141416] px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};
