import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

interface VietQrCanvasProps {
  payload: string;
  size?: number;
  className?: string;
}

export function VietQrCanvas({ payload, size = 260, className = '' }: VietQrCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current || !payload) {
      return;
    }

    QRCode.toCanvas(canvasRef.current, payload, {
      width: size,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    }).catch((err) => {
      console.error('Failed to render VietQR canvas:', err);
    });
  }, [payload, size]);

  return (
    <div className={`p-3 bg-white rounded-xl shadow-lg flex items-center justify-center ${className}`}>
      <canvas ref={canvasRef} />
    </div>
  );
}