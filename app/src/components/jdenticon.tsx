import { updateCanvas } from "jdenticon";
import { useEffect, useRef } from "react";

export function Jdenticon({
  value,
  className,
  width,
  height,
}: {
  value: string;
  className?: string;
  width?: number;
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (canvasRef.current !== null) updateCanvas(canvasRef.current, value);
  }, [canvasRef, value]);
  return <canvas ref={canvasRef} className={className} width={width} height={height} />;
}
