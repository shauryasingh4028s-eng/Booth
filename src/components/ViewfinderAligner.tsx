import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';

interface ViewfinderAlignerProps {
  active: boolean;
}

export function ViewfinderAligner({ active }: ViewfinderAlignerProps) {
  const [hasSensor, setHasSensor] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const barRef = useRef<HTMLSpanElement | null>(null);

  const smoothedRef = useRef(0);
  const wasLockedRef = useRef(false);
  const hasInitRef = useRef(false);
  const sensorActiveRef = useRef(false);

  useEffect(() => {
    if (!active || typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      sensorActiveRef.current = false;
      setHasSensor(false);
      wasLockedRef.current = false;
      hasInitRef.current = false;
      return;
    }

    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      if (!sensorActiveRef.current) {
        sensorActiveRef.current = true;
        setHasSensor(true);
      }

      const angle = window.screen?.orientation?.angle ?? 0;
      let rawRoll = e.gamma;
      if (angle === 90) rawRoll = e.beta;
      else if (angle === -90 || angle === 270) rawRoll = -e.beta;
      else if (angle === 180) rawRoll = -e.gamma;

      rawRoll = Math.max(-90, Math.min(90, rawRoll));

      if (!hasInitRef.current) {
        smoothedRef.current = rawRoll;
        hasInitRef.current = true;
      } else {
        smoothedRef.current = smoothedRef.current + (rawRoll - smoothedRef.current) * 0.18;
      }

      const deg = smoothedRef.current;
      const isFlatOnTable = Math.abs(e.beta) < 12;
      const isSteep = Math.abs(deg) > 35 || isFlatOnTable;
      const isLocked = !isSteep && Math.abs(deg) <= 1.2;

      if (isLocked && !wasLockedRef.current) {
        soundEngine.playTick();
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(8);
          } catch {
            // ignore vibration errors
          }
        }
      }
      wasLockedRef.current = isLocked;

      // Direct DOM updates for 60fps zero-rerender horizon leveling
      if (containerRef.current) {
        containerRef.current.style.opacity = isSteep ? '0.2' : '1';
      }
      if (labelRef.current) {
        labelRef.current.textContent = `${isLocked ? 0 : Math.round(deg)}°`;
        labelRef.current.style.color = isLocked ? '#FF4D00' : 'rgba(244, 243, 239, 0.85)';
      }
      if (barRef.current) {
        const lineDeg = isLocked ? 0 : deg;
        barRef.current.style.transform = `rotate(${(-lineDeg).toFixed(2)}deg)`;
        barRef.current.style.backgroundColor = isLocked ? '#FF4D00' : '#F4F3EF';
        barRef.current.style.boxShadow = isLocked ? '0 0 8px rgba(255, 77, 0, 0.65)' : 'none';
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      sensorActiveRef.current = false;
    };
  }, [active]);

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {/* Subtle 1px Rule-of-Thirds Grid */}
      <div
        className="absolute inset-y-0 left-1/3 w-px"
        style={{ backgroundColor: 'rgba(244, 243, 239, 0.14)' }}
      />
      <div
        className="absolute inset-y-0 left-2/3 w-px"
        style={{ backgroundColor: 'rgba(244, 243, 239, 0.14)' }}
      />
      <div
        className="absolute inset-x-0 top-1/3 h-px"
        style={{ backgroundColor: 'rgba(244, 243, 239, 0.14)' }}
      />
      <div
        className="absolute inset-x-0 top-2/3 h-px"
        style={{ backgroundColor: 'rgba(244, 243, 239, 0.14)' }}
      />

      {/* Center Crosshair when orientation sensor is unavailable (e.g. desktop) */}
      {!hasSensor && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
          <div className="relative w-6 h-6">
            <span
              className="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2"
              style={{ backgroundColor: 'rgba(244, 243, 239, 0.35)' }}
            />
            <span
              className="absolute top-1/2 left-0 right-0 h-px -translate-y-1/2"
              style={{ backgroundColor: 'rgba(244, 243, 239, 0.35)' }}
            />
          </div>
        </div>
      )}

      {/* Real-Time Gyroscope Horizon Leveler (60fps zero-rerender DOM updates) */}
      {hasSensor && (
        <div
          ref={containerRef}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center transition-opacity duration-200"
        >
          <span
            ref={labelRef}
            className="mb-2.5 font-mono text-[10px] font-semibold tracking-[0.12em] tabular-nums"
            style={{ color: '#F4F3EF' }}
          >
            0°
          </span>

          <div className="relative w-[132px] h-4 flex items-center justify-center">
            <span
              className="absolute left-0 w-3 h-[1px]"
              style={{ backgroundColor: 'rgba(244, 243, 239, 0.45)' }}
            />
            <span
              className="absolute right-0 w-3 h-[1px]"
              style={{ backgroundColor: 'rgba(244, 243, 239, 0.45)' }}
            />
            <span
              ref={barRef}
              className="w-[96px] h-[1.5px] rounded-full will-change-transform"
              style={{ backgroundColor: '#F4F3EF' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
