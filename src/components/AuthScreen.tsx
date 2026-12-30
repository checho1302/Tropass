import React, { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';

const HERO_IMAGE = '/src/assets/images/tropass_highway_hero_1797990439951.jpg';

export function AuthScreen() {
  const { signInWithGoogle, authError } = useTroPass();
  const [signingIn, setSigningIn] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111214] text-white flex flex-col lg:flex-row">
      {/* Editorial Carbon Photography Stage */}
      <div className="relative lg:w-[55%] min-h-[300px] lg:min-h-screen bg-[#111214] overflow-hidden flex flex-col justify-between p-7 sm:p-12 lg:p-16 border-b lg:border-b-0 lg:border-r border-white/[0.07]">
        {!imgFailed ? (
          <img
            src={HERO_IMAGE}
            alt="Peaje electrónico moderno en carretera andina de Colombia"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-[#16181C]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#111214] via-[#111214]/55 to-[#111214]/35" />

        <div className="relative z-10 flex items-center">
          <span className="font-display text-2xl font-bold tracking-[-0.03em] leading-none">
            <span className="text-white">Tro</span>
            <span className="text-[#B8F22C]">Pass</span>
          </span>
        </div>

        <div className="relative z-10 max-w-lg mt-20 lg:mt-0">
          <p className="text-xs font-semibold text-[#B8F22C] mb-3">
            Movilidad electrónica en Colombia
          </p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[46px] font-bold text-white leading-[1.08] tracking-[-0.03em] text-balance">
            Viaja sin detenerte en cada peaje.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-[#C4C8D0] leading-relaxed">
            Tu TAG virtual por placa, vinculación RFID autorizada y billetera de movilidad en
            tiempo real para las vías de Colombia.
          </p>

          <div className="mt-9 grid grid-cols-3 gap-6 border-t border-white/[0.12] pt-6">
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-[#B8F22C]">
                Cat. I–VII
              </p>
              <p className="text-xs text-[#A0A4AD] mt-1">INVIAS / ANI</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-white">
                TAG + QR
              </p>
              <p className="text-xs text-[#A0A4AD] mt-1">Credencial por placa</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-white">
                COP
              </p>
              <p className="text-xs text-[#A0A4AD] mt-1">Recarga automática</p>
            </div>
          </div>
        </div>
      </div>

      {/* Graphite Sign-In Panel */}
      <div className="flex-1 flex items-center justify-center p-7 sm:p-12 lg:p-16 bg-[#111214]">
        <div className="w-full max-w-sm animate-tropass-enter rounded-[28px] bg-[#1A1C20] border border-white/[0.07] p-7 sm:p-8">
          <div className="mb-8">
            <p className="text-xs font-semibold text-[#B8F22C] mb-2">Acceso unificado</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Bienvenido a TroPass
            </h2>
            <p className="text-sm text-[#A0A4AD] mt-2 leading-relaxed">
              Inicia sesión o crea tu cuenta al instante. Tus vehículos, saldo y comprobantes
              permanecen sincronizados de forma privada.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="mb-5 p-4 rounded-2xl bg-[#2A181A] border border-[#F05252]/35 text-xs text-[#FCA5A5]"
            >
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleLogin}
            className="w-full min-h-[54px] px-5 py-3.5 rounded-2xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] active:scale-[0.99] transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#111214"
                d="M12.24 10.285V14.4h6.806c-.275 1.765-2.056 5.174-6.806 5.174-4.095 0-7.439-3.389-7.439-7.574s3.345-7.574 7.439-7.574c2.33 0 3.891.989 4.785 1.849l3.254-3.138C18.189 1.186 15.479 0 12.24 0c-6.635 0-12 5.365-12 12s5.365 12 12 12c6.926 0 11.52-4.869 11.52-11.726 0-.788-.085-1.39-.189-1.989H12.24z"
              />
            </svg>
            <span className="whitespace-nowrap">
              {signingIn ? 'Conectando...' : 'Continuar con Google'}
            </span>
            <ArrowRight className="w-4 h-4 ml-auto" />
          </button>

          <div className="mt-8 pt-6 border-t border-white/[0.08] space-y-3 text-xs text-[#8E939E]">
            <p className="leading-relaxed">
              TAG virtual con fotografía y placa del vehículo · Vinculación de TAG autorizado · Mapa
              de peajes en Colombia · Historial verificable.
            </p>
            <div className="flex items-center gap-2 pt-1 text-white/90">
              <ShieldCheck className="w-4 h-4 text-[#B8F22C] shrink-0" />
              <span>Cifrado y control exclusivo por titular verificado.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
