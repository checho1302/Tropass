import React from 'react';
import type { VehicleServiceType } from '../types/tropass';

interface ColombianPlateProps {
  plate: string;
  serviceType?: VehicleServiceType;
  size?: 'sm' | 'md' | 'lg';
}

export function ColombianPlate({
  plate,
  serviceType = 'PARTICULAR',
  size = 'md',
}: ColombianPlateProps) {
  const clean = plate.toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(6, '·').slice(0, 6);
  const formatted = `${clean.slice(0, 3)} ${clean.slice(3, 6)}`;
  const isPublic = serviceType === 'PUBLICO';

  const sizeClasses =
    size === 'sm'
      ? 'px-2.5 py-1.5 text-[11px] rounded-[7px] min-w-[82px]'
      : size === 'lg'
        ? 'px-5 py-2.5 text-2xl rounded-xl min-w-[164px]'
        : 'px-3.5 py-1.5 text-sm rounded-[9px] min-w-[106px]';

  return (
    <div
      className={`inline-flex flex-col items-center justify-center border-[1.5px] select-none shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_1px_2px_rgba(0,0,0,0.18)] ${sizeClasses} ${
        isPublic
          ? 'bg-[#F8FAFC] border-[#1D1D1F] text-[#111315]'
          : 'bg-[#F5C518] border-[#1D1D1F] text-[#111315]'
      }`}
      aria-label={`Placa colombiana ${plate}`}
    >
      <span className="font-mono font-bold tracking-[0.14em] leading-none whitespace-nowrap">
        {formatted}
      </span>
      {size !== 'sm' && (
        <span className="text-[7px] font-bold tracking-[0.26em] text-[#111315]/75 mt-1 leading-none">
          COLOMBIA
        </span>
      )}
    </div>
  );
}
