import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({ value, height = 44, width = 1.6 }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: 'CODE128',
        lineColor: '#0f172a',
        width,
        height,
        displayValue: true,
        fontSize: 11,
        margin: 4,
        background: '#ffffff',
      });
    } catch {
      // ignore invalid barcode render
    }
  }, [value, height, width]);

  if (!value) {
    return <span className="text-xs text-slate-400">Aucun code-barres</span>;
  }

  return <svg ref={svgRef} className="max-w-full rounded bg-white p-1" />;
};
